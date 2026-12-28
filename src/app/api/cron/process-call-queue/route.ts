import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getLeadRoutingPropertyId, getNextAutoCallAgent } from '@/services/auto-call-routing.service'
import { CallService } from '@/services/call.service'
import { dequeueNext, getNextCallWindow, getOrganizationCallSettings, isWithinBusinessHours } from '@/services/queue.service'

export const maxDuration = 60

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'Cron processing is not configured.' }, { status: 503 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  const admin = createAdminClient()
  try {
    let staleFailedCount = 0
    const staleGroups = [
      { statuses: ['initiated', 'ringing'], before: new Date(Date.now() - 5 * 60 * 1000).toISOString() },
      { statuses: ['answered', 'in-progress'], before: new Date(Date.now() - 30 * 60 * 1000).toISOString() },
    ]
    for (const group of staleGroups) {
      const { data: staleCalls, error: staleLookupError } = await admin.from('calls')
        .select('id').in('status', group.statuses).lt('created_at', group.before) as {
          data: Array<{ id: string }> | null; error: { message: string } | null
        }
      if (staleLookupError) throw staleLookupError
      const staleCallIds = (staleCalls ?? []).map((call) => call.id)
      if (!staleCallIds.length) continue
      const { data: failedStaleCalls, error: staleUpdateError } = await admin.from('calls')
        .update({ status: 'failed' } as never)
        .in('id', staleCallIds)
        .in('status', group.statuses)
        .lt('created_at', group.before)
        .select('id') as { data: Array<{ id: string }> | null; error: { message: string } | null }
      if (staleUpdateError) throw staleUpdateError
      staleFailedCount += failedStaleCalls?.length ?? 0
    }
    console.log(`[stale-cleanup] Marked ${staleFailedCount} stale calls as failed`, staleFailedCount)

    const now = new Date()
    const { data: dueItems, error: queueError } = await admin.from('call_queue')
      .select('organization_id')
      .eq('status', 'pending').lte('scheduled_at', now.toISOString())
      .order('priority', { ascending: false }).order('created_at', { ascending: true }).limit(200) as {
        data: Array<{ organization_id: string }> | null; error: { message: string } | null
      }
    if (queueError) throw queueError

    const organizationIds = Array.from(new Set((dueItems || []).map((item) => item.organization_id)))
    console.log('[process-call-queue] Organizations with due pending items:', organizationIds)
    let started = 0
    let deferred = 0
    let failed = 0
    let skipped = 0

    for (const organizationId of organizationIds) {
      const { data: activeCalls, error: activeCallError } = await admin.from('calls')
        .select('agent_id').eq('organization_id', organizationId)
        .in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
        .not('agent_id', 'is', null) as {
          data: Array<{ agent_id: string | null }> | null; error: { message: string } | null
        }
      if (activeCallError) throw activeCallError
      const busyAgentIds = Array.from(new Set((activeCalls || []).map((call) => call.agent_id).filter((id): id is string => Boolean(id))))
      console.log('[process-call-queue] Busy agent IDs before initial availability check:', {
        organizationId,
        busyAgentIds,
      })
      const availableAgent = await getNextAutoCallAgent(organizationId, null, busyAgentIds)
      console.log('[process-call-queue] Initial available agent:', availableAgent || 'No agent found')
      if (!availableAgent) continue

      const item = await dequeueNext(organizationId) as {
        id: string
        lead_id: string
        priority: number
        attempts: number
        retry_chain_id: string | null
        excluded_agent_ids: string[]
      } | null
      console.log('[process-call-queue] Dequeued item:', item || 'No item found')
      if (!item) continue
      console.log('[process-call-queue] Dequeued lead_id and priority:', {
        lead_id: item.lead_id,
        priority: item.priority,
        queue_id: item.id,
        organization_id: organizationId,
      })
      const { data: lead, error: leadError } = await admin.from('leads')
        .select('id, organization_id, interested_in, metadata, branch_id')
        .eq('id', item.lead_id).eq('organization_id', organizationId).maybeSingle() as {
          data: { id: string; organization_id: string; interested_in: string | null; metadata: unknown; branch_id: string | null } | null
          error: { message: string } | null
        }
      if (leadError || !lead) {
        await admin.from('call_queue').update({ status: 'failed' } as never).eq('id', item.id)
        failed++
        continue
      }

      let leadBranchId = lead.branch_id
      if (!leadBranchId) {
        const { data: defaultBranch, error: defaultBranchError } = await admin.from('branches')
          .select('id').eq('organization_id', organizationId).eq('is_default', true).eq('is_active', true).maybeSingle() as {
            data: { id: string } | null
            error: { message: string } | null
          }
        if (defaultBranchError) throw defaultBranchError
        leadBranchId = defaultBranch?.id ?? null
        if (leadBranchId) {
          await admin.from('leads').update({ branch_id: leadBranchId } as never)
            .eq('id', lead.id).eq('organization_id', organizationId)
        }
      }
      if (!leadBranchId) {
        console.warn('[process-call-queue] Lead has no branch and no active default branch; deferring:', lead.id)
        await admin.from('call_queue').update({
          status: 'pending',
          attempts: Math.max(0, item.attempts - 1),
          scheduled_at: new Date(Date.now() + 60_000).toISOString(),
        } as never).eq('id', item.id).eq('status', 'processing')
        deferred++
        continue
      }

      const settings = await getOrganizationCallSettings(organizationId, leadBranchId)
      const withinBusinessHours = isWithinBusinessHours(new Date(), settings)
      console.log('[process-call-queue] Branch business-hours check:', { organizationId, branchId: leadBranchId, isWithinBusinessHours: withinBusinessHours, settings })
      if (!withinBusinessHours) {
        const nextWindow = getNextCallWindow(new Date(), settings)
        await admin.from('call_queue').update({
          status: 'pending',
          attempts: Math.max(0, item.attempts - 1),
          scheduled_at: nextWindow.scheduledAt.toISOString(),
        } as never).eq('id', item.id).eq('status', 'processing')
        deferred++
        continue
      }

      const propertyId = await getLeadRoutingPropertyId(organizationId, lead.interested_in, lead.metadata, leadBranchId)
      const excludedAgentIds = Array.from(new Set([...busyAgentIds, ...(item.excluded_agent_ids || [])]))
      const agent = await getNextAutoCallAgent(organizationId, propertyId, excludedAgentIds, leadBranchId)
      if (!agent) {
        const untriedGlobalAgent = await getNextAutoCallAgent(organizationId, null, excludedAgentIds, leadBranchId)
        if (item.attempts > 1 && !untriedGlobalAgent) {
          await admin.from('call_queue').update({ status: 'failed' } as never).eq('id', item.id).eq('status', 'processing')
          await admin.from('lead_activities').insert({
            lead_id: lead.id,
            organization_id: organizationId,
            performed_by: null,
            type: 'call',
            title: 'Call Failed: No untried available agent remains in the routing order.',
            body: 'The call queue exhausted the available agents for this retry chain.',
            metadata: { queue_id: item.id, retry_chain_id: item.retry_chain_id, excluded_agent_ids: item.excluded_agent_ids },
          } as never)
          failed++
          continue
        }
        await admin.from('call_queue').update({
          status: 'pending',
          attempts: Math.max(0, item.attempts - 1),
          scheduled_at: new Date(Date.now() + 60_000).toISOString(),
        } as never).eq('id', item.id).eq('status', 'processing')
        deferred++
        continue
      }

      // An inbound call may have completed this queue row after it was dequeued.
      // Check immediately before dialing so that inbound activity wins the race.
      const { data: stillQueued, error: queueCheckError } = await admin.from('call_queue')
        .select('id')
        .eq('id', item.id)
        .eq('organization_id', organizationId)
        .eq('lead_id', lead.id)
        .eq('status', 'processing')
        .maybeSingle() as { data: { id: string } | null; error: { message: string } | null }
      if (queueCheckError) throw queueCheckError
      if (!stillQueued) {
        console.log('[process-call-queue] Skipping item removed before dispatch:', { queueId: item.id, leadId: lead.id })
        skipped++
        continue
      }

      const callStarted = await CallService.triggerAgentCallForAgent(lead.id, agent.id, {
        isPriority: item.priority === 1,
        callAttempt: Math.max(0, item.attempts - 1),
        retryChainId: item.retry_chain_id,
        excludedAgentIds: item.excluded_agent_ids || [],
      })
      if (callStarted) {
        await admin.from('call_queue').update({ status: 'completed' } as never).eq('id', item.id).eq('status', 'processing')
        started++
      } else {
        await admin.from('call_queue').update({ status: 'failed' } as never).eq('id', item.id).eq('status', 'processing')
        failed++
      }
    }

    return NextResponse.json({ success: true, checkedOrganizations: organizationIds.length, started, deferred, failed, skipped })
  } catch (error) {
    console.error('Call queue dispatcher failed:', error)
    return NextResponse.json({ error: 'Could not process call queue.' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  return GET(request)
}
