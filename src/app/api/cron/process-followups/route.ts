import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { initiateAinvoxFollowupCall } from '@/services/ainvox.service'

export const maxDuration = 60

type DueFollowup = {
  id: string
  lead_id: string
  organization_id: string
  assigned_to: string | null
  notes: string | null
  due_at: string
  attempts: number
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'Cron processing is not configured.' }, { status: 503 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  try {
    const admin = createAdminClient()
    const now = new Date()
    const nowIso = now.toISOString()
    const { data: due, error: lookupError } = await admin.from('followups')
      .select('id, lead_id, organization_id, assigned_to, notes, due_at, attempts')
      .eq('status', 'pending').eq('type', 'call').lte('due_at', nowIso)
      .order('due_at', { ascending: true }).limit(100) as { data: DueFollowup[] | null; error: unknown }
    if (lookupError) throw lookupError

    let triggered = 0
    let failed = 0
    let skipped = 0

    for (const followup of due ?? []) {
      if (followup.attempts >= 3) {
        const { data: failedRow, error: failError } = await admin.from('followups')
          .update({ status: 'failed' } as never).eq('id', followup.id).eq('status', 'pending')
          .eq('attempts', followup.attempts).select('id').maybeSingle() as { data: { id: string } | null; error: unknown }
        if (failError) throw failError
        if (!failedRow) { skipped++; continue }

        await admin.from('lead_activities').insert({
          lead_id: followup.lead_id,
          organization_id: followup.organization_id,
          performed_by: followup.assigned_to,
          type: 'call',
          title: 'Follow-up call failed. Agent did not connect after 3 attempts.',
          body: followup.notes,
          metadata: { followup_id: followup.id, attempts: followup.attempts, status: 'failed' },
        } as never)
        failed++
        continue
      }

      const nextAttemptAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString()
      // Claim the due item before calling the provider. Conditional update prevents
      // overlapping cron invocations from starting duplicate calls.
      const { data: claimed, error: claimError } = await admin.from('followups')
        .update({ attempts: followup.attempts + 1, last_attempt_at: nowIso, due_at: nextAttemptAt } as never)
        .eq('id', followup.id).eq('status', 'pending').eq('attempts', followup.attempts)
        .lte('due_at', nowIso).select('id').maybeSingle() as { data: { id: string } | null; error: unknown }
      if (claimError) throw claimError
      if (!claimed) { skipped++; continue }

      try {
        if (!followup.assigned_to) throw new Error('No agent is assigned to this follow-up.')
        const { data: agent, error: agentError } = await admin.from('profiles')
          .select('phone').eq('id', followup.assigned_to).eq('organization_id', followup.organization_id)
          .maybeSingle() as { data: { phone: string | null } | null; error: unknown }
        if (agentError) throw agentError
        if (!agent?.phone) throw new Error('Assigned agent has no phone number.')

        const { uuid } = await initiateAinvoxFollowupCall(agent.phone, followup.id)
        const { error: callInsertError } = await admin.from('calls').insert({
          organization_id: followup.organization_id,
          lead_id: followup.lead_id,
          agent_id: followup.assigned_to,
          followup_id: followup.id,
          direction: 'outbound',
          status: 'initiated',
          ainvox_uuid: uuid,
          notes: followup.notes,
        } as never)
        if (callInsertError) throw callInsertError
        triggered++
      } catch (error) {
        console.error(`Failed to trigger Ainvox follow-up ${followup.id}:`, error)
        // The due time was already moved forward, so provider failures also retry
        // after the configured 15-minute gap.
      }
    }

    return NextResponse.json({ success: true, checked: due?.length ?? 0, triggered, failed, skipped })
  } catch (error) {
    console.error('Follow-up cron failed:', error)
    return NextResponse.json({ error: 'Could not process follow-ups.' }, { status: 500 })
  }
}
