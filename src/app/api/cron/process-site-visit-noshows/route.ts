import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { enqueueLead } from '@/services/queue.service'

export const maxDuration = 60

type DueSiteVisit = {
  id: string
  lead_id: string
  organization_id: string
  assigned_to: string | null
  due_at: string
  notes: string | null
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
    const cutoff = new Date(now.getTime() - 60 * 60 * 1000).toISOString()
    const { data: dueVisits, error: lookupError } = await (admin as any).from('followups')
      .select('id, lead_id, organization_id, assigned_to, due_at, notes')
      .eq('type', 'site_visit')
      .eq('status', 'pending')
      .lte('due_at', cutoff)
      .order('due_at', { ascending: true })
      .limit(100) as { data: DueSiteVisit[] | null; error: unknown }
    if (lookupError) throw lookupError
    console.log('[Site Visit No-Show] Follow-up IDs eligible for processing:', (dueVisits ?? []).map(item => item.id))

    let processed = 0
    let visited = 0
    let skipped = 0
    const errors: Array<{ followupId: string; reason: string }> = []

    for (const followup of dueVisits ?? []) {
      try {
        const { data: visitLog, error: visitorError } = await (admin as any).from('visitor_logs')
          .select('id')
          .eq('organization_id', followup.organization_id)
          .eq('lead_id', followup.lead_id)
          .eq('status', 'visited')
          .limit(1)
          .maybeSingle() as { data: { id: string } | null; error: unknown }
        if (visitorError) throw visitorError
        if (visitLog) { visited++; continue }

        const { data: lead, error: leadError } = await admin.from('leads')
          .select('assigned_to')
          .eq('id', followup.lead_id)
          .eq('organization_id', followup.organization_id)
          .maybeSingle() as { data: { assigned_to: string | null } | null; error: unknown }
        if (leadError) throw leadError

        const visitDueAt = new Date(followup.due_at)
        if (Number.isNaN(visitDueAt.getTime())) throw new Error(`Follow-up ${followup.id} has an invalid due_at.`)
        const callbackAt = new Date(Math.max(now.getTime(), visitDueAt.getTime() + 60 * 60 * 1000))

        // Enqueue first: enqueueLead is idempotent for an already pending lead and
        // promotes an existing pending entry when isPriority is true.
        await enqueueLead(followup.lead_id, true, followup.organization_id, {
          assignedAgentId: followup.assigned_to || lead?.assigned_to || null,
          scheduledAt: callbackAt,
          notifyAfterHours: false,
        })

        // Conditional update makes overlapping cron invocations safe. Only the run
        // that changes pending -> missed records the activity.
        const missedAt = new Date().toISOString()
        const { data: updated, error: updateError } = await (admin as any).from('followups')
          .update({
            status: 'missed',
            missed_at: missedAt,
            missed_reason: 'site_visit_no_show',
          })
          .eq('id', followup.id)
          .eq('organization_id', followup.organization_id)
          .eq('status', 'pending')
          .lte('due_at', cutoff)
          .select('id')
          .maybeSingle() as { data: { id: string } | null; error: unknown }
        if (updateError) {
          const supabaseError = updateError as { code?: string; details?: string; hint?: string; message?: string }
          console.error('[Site Visit No-Show] Follow-up update failed:', {
            followupId: followup.id,
            code: supabaseError.code,
            details: supabaseError.details,
            hint: supabaseError.hint,
            message: supabaseError.message,
            error: updateError,
          })
          throw updateError
        }
        if (!updated) { skipped++; continue }

        const { error: activityError } = await admin.from('lead_activities').insert({
          lead_id: followup.lead_id,
          organization_id: followup.organization_id,
          performed_by: followup.assigned_to,
          type: 'note',
          title: 'Site Visit Missed: Added to Priority Call Queue',
          body: 'Client did not show up for the scheduled site visit. Auto-call queued to follow up.',
          metadata: { followup_id: followup.id, missed_at: missedAt, missed_reason: 'site_visit_no_show', priority: 1 },
        } as never)
        if (activityError) console.error(`No-show processed but activity logging failed for ${followup.id}:`, activityError)
        processed++
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Could not process site visit no-show.'
        console.error('[Site Visit No-Show] Failed for follow-up', followup.id, error)
        errors.push({ followupId: followup.id, reason })
      }
    }

    console.log(`[Site Visit No-Show] Marked ${processed} visits as missed and queued for priority call.`)
    return NextResponse.json({ success: true, matched: dueVisits?.length ?? 0, processed, visited, skipped, errors })
  } catch (error) {
    console.error('Site visit no-show cron failed:', error)
    return NextResponse.json({ error: 'Could not process site visit no-shows.' }, { status: 500 })
  }
}
