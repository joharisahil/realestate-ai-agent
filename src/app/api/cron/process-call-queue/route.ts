import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getLeadRoutingPropertyId, getNextAutoCallAgent, type RoutableAgent } from '@/services/auto-call-routing.service'
import { CallService } from '@/services/call.service'
import { getNextCallWindow, getOrganizationCallSettings, isWithinBusinessHours } from '@/services/queue.service'

export const maxDuration = 60

const MAX_DISPATCH_ATTEMPTS = 10
const RETRY_DELAY_MS = 60_000
const ACTIVE_CALL_STATUSES = ['initiated', 'ringing', 'answered', 'in-progress']

type QueueItem = {
  id: string
  organization_id: string
  lead_id: string
  priority: number
  status: string
  scheduled_at: string
  attempts: number
  dispatch_attempts: number
  assigned_agent_id: string | null
  retry_chain_id: string | null
  excluded_agent_ids: string[] | null
  related_followup_id: string | null
  created_at: string
}

type QueueLead = {
  id: string
  organization_id: string
  assigned_to: string | null
  interested_in: string | null
  metadata: unknown
  branch_id: string | null
}

async function fetchBusyAgentIds(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  branchId: string
) {
  const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString()
  const { data, error } = await admin.from('calls').select('agent_id')
    .eq('organization_id', organizationId).eq('branch_id', branchId)
    .in('status', ACTIVE_CALL_STATUSES).gte('created_at', cutoff)
    .not('agent_id', 'is', null) as {
      data: Array<{ agent_id: string | null }> | null
      error: { message: string } | null
    }
  if (error) throw error
  return new Set((data || []).map(call => call.agent_id).filter((id): id is string => Boolean(id)))
}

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
      const staleCallIds = (staleCalls ?? []).map(call => call.id)
      if (!staleCallIds.length) continue
      const { data: failedStaleCalls, error: staleUpdateError } = await admin.from('calls')
        .update({ status: 'failed' } as never)
        .in('id', staleCallIds).in('status', group.statuses).lt('created_at', group.before)
        .select('id') as { data: Array<{ id: string }> | null; error: { message: string } | null }
      if (staleUpdateError) throw staleUpdateError
      staleFailedCount += failedStaleCalls?.length ?? 0
    }
    console.log(`[stale-cleanup] Marked ${staleFailedCount} stale calls as failed`, staleFailedCount)

    const nowIso = new Date().toISOString()
    const { data: dueItems, error: queueError } = await admin.from('call_queue')
      .select('organization_id')
      .eq('status', 'pending').lte('scheduled_at', nowIso)
      .order('scheduled_at', { ascending: true })
      .order('priority', { ascending: false })
      .order('created_at', { ascending: true }).limit(500) as {
        data: Array<{ organization_id: string }> | null
        error: { message: string } | null
      }
    if (queueError) throw queueError

    const organizationIds = Array.from(new Set((dueItems || []).map(item => item.organization_id)))
    console.log('[process-call-queue] Organizations with due pending items:', organizationIds)
    let started = 0
    let deferred = 0
    let failed = 0
    let skipped = 0

    for (const organizationId of organizationIds) {
      const visitedQueueIds = new Set<string>()
      const reservedAgentIds = new Set<string>()
      // A safety limit avoids a malformed/very large queue monopolizing one cron invocation.
      for (let iteration = 0; iteration < 100; iteration++) {
        const dueAt = new Date().toISOString()
        const { data: batch, error: batchError } = await admin.from('call_queue')
          .select('id, organization_id, lead_id, priority, status, scheduled_at, attempts, dispatch_attempts, assigned_agent_id, retry_chain_id, excluded_agent_ids, related_followup_id, created_at')
          .eq('organization_id', organizationId).eq('status', 'pending').lte('scheduled_at', dueAt)
          .order('scheduled_at', { ascending: true })
          .order('priority', { ascending: false })
          .order('created_at', { ascending: true }).limit(20) as {
            data: QueueItem[] | null
            error: { message: string } | null
          }
        if (batchError) throw batchError
        const candidates = (batch || []).filter(item => !visitedQueueIds.has(item.id))
        if (!candidates.length) break

        for (const item of candidates) {
          visitedQueueIds.add(item.id)
          const { data: rawLead, error: leadError } = await admin.from('leads')
            .select('id, organization_id, assigned_to, interested_in, metadata, branch_id')
            .eq('id', item.lead_id).eq('organization_id', organizationId).maybeSingle() as {
              data: QueueLead | null
              error: { message: string } | null
            }
          if (leadError) throw leadError
          if (!rawLead) {
            console.error('[process-call-queue] Queue item references a missing lead; leaving it pending for repair.', { queueId: item.id, leadId: item.lead_id })
            const nextDispatchAttempt = (item.dispatch_attempts || 0) + 1
            const { error: deferError } = await admin.from('call_queue').update({
              dispatch_attempts: nextDispatchAttempt,
              last_dispatch_at: new Date().toISOString(),
              scheduled_at: new Date(Date.now() + RETRY_DELAY_MS).toISOString(),
            } as never).eq('id', item.id).eq('status', 'pending')
            if (deferError) throw deferError
            deferred++
            continue
          }

          let branchId = rawLead.branch_id
          if (!branchId) {
            const { data: defaultBranch, error: defaultBranchError } = await admin.from('branches')
              .select('id').eq('organization_id', organizationId).eq('is_default', true).eq('is_active', true).maybeSingle() as {
                data: { id: string } | null
                error: { message: string } | null
              }
            if (defaultBranchError) throw defaultBranchError
            branchId = defaultBranch?.id ?? null
            if (branchId) {
              const { error: leadBranchError } = await admin.from('leads').update({ branch_id: branchId } as never)
                .eq('id', rawLead.id).eq('organization_id', organizationId)
              if (leadBranchError) throw leadBranchError
            }
          }
          if (!branchId) {
            console.warn('[process-call-queue] Lead has no branch and no active default branch; leaving item pending.', { queueId: item.id, leadId: rawLead.id })
            const { error: deferError } = await admin.from('call_queue').update({
              dispatch_attempts: (item.dispatch_attempts || 0) + 1,
              last_dispatch_at: new Date().toISOString(),
              scheduled_at: new Date(Date.now() + RETRY_DELAY_MS).toISOString(),
            } as never).eq('id', item.id).eq('status', 'pending')
            if (deferError) throw deferError
            deferred++
            continue
          }

          const settings = await getOrganizationCallSettings(organizationId, branchId)
          if (!isWithinBusinessHours(new Date(), settings)) {
            const nextWindow = getNextCallWindow(new Date(), settings)
            const { error: hoursDeferError } = await admin.from('call_queue').update({ scheduled_at: nextWindow.scheduledAt.toISOString() } as never)
              .eq('id', item.id).eq('status', 'pending')
            if (hoursDeferError) throw hoursDeferError
            deferred++
            continue
          }

          const busyAgentIds = await fetchBusyAgentIds(admin, organizationId, branchId)
          // Locally reserved agents account for calls this same cron invocation just started.
          // They are added below so subsequent queue items cannot double-book them.
          for (const id of reservedAgentIds) busyAgentIds.add(id)

          let agent: RoutableAgent | null = null
          if (item.assigned_agent_id) {
            const { data: assignedAgent, error: assignedAgentError } = await admin.from('profiles')
              .select('id, full_name, phone, routing_priority, is_active, is_available, branch_id')
              .eq('id', item.assigned_agent_id).eq('organization_id', organizationId).maybeSingle() as {
                data: { id: string; full_name: string; phone: string | null; routing_priority: number; is_active: boolean; is_available: boolean; branch_id: string | null } | null
                error: { message: string } | null
              }
            if (assignedAgentError) throw assignedAgentError
            if (assignedAgent && assignedAgent.branch_id === branchId && assignedAgent.is_active && assignedAgent.is_available && assignedAgent.phone && !busyAgentIds.has(assignedAgent.id)) {
              agent = { id: assignedAgent.id, full_name: assignedAgent.full_name, phone: assignedAgent.phone, routing_priority: assignedAgent.routing_priority }
            }
          } else {
            // Priority intake items without an explicit agent can route to any
            // free agent in the branch. Normal items retain property routing,
            // with a branch-wide fallback if its configured agents are busy.
            const propertyId = item.priority === 1
              ? null
              : await getLeadRoutingPropertyId(organizationId, rawLead.interested_in, rawLead.metadata, branchId)
            agent = await getNextAutoCallAgent(organizationId, propertyId, [...busyAgentIds], branchId)
            if (!agent && propertyId) {
              agent = await getNextAutoCallAgent(organizationId, null, [...busyAgentIds], branchId)
            }
          }

          const dispatchAttempt = (item.dispatch_attempts || 0) + 1
          const dispatchTime = new Date().toISOString()
          const deferQueueItem = async (reason: string) => {
            if (dispatchAttempt > MAX_DISPATCH_ATTEMPTS) {
              const { error: failError } = await admin.from('call_queue').update({
                status: 'failed', dispatch_attempts: dispatchAttempt, last_dispatch_at: dispatchTime,
              } as never).eq('id', item.id).eq('status', 'pending')
              if (failError) throw failError
              const { error: activityError } = await admin.from('lead_activities').insert({
                lead_id: rawLead.id,
                organization_id: organizationId,
                performed_by: item.assigned_agent_id || rawLead.assigned_to,
                type: 'call',
                title: `Call Failed: No available agent after ${MAX_DISPATCH_ATTEMPTS} attempts`,
                body: reason,
                metadata: { queue_id: item.id, assigned_agent_id: item.assigned_agent_id, dispatch_attempts: dispatchAttempt },
              } as never)
              if (activityError) console.error('[process-call-queue] Could not log unavailable-agent failure:', activityError)
              failed++
            } else {
              const { error: deferError } = await admin.from('call_queue').update({
                status: 'pending',
                dispatch_attempts: dispatchAttempt,
                last_dispatch_at: dispatchTime,
                scheduled_at: new Date(Date.now() + RETRY_DELAY_MS).toISOString(),
              } as never).eq('id', item.id).eq('status', 'pending')
              if (deferError) throw deferError
              deferred++
            }
          }

          if (!agent) {
            await deferQueueItem(item.assigned_agent_id
              ? `Assigned agent ${item.assigned_agent_id} is unavailable, inactive, has no phone, is busy, or is outside the lead's branch. This agent-specific item was not reassigned.`
              : `No free active agent with a phone is available in branch ${branchId}.`)
            continue
          }

          // Atomically claim only after the target agent is known to be eligible.
          const { data: claimed, error: claimError } = await admin.from('call_queue')
            .update({
              status: 'processing',
              attempts: (item.attempts || 0) + 1,
              dispatch_attempts: dispatchAttempt,
              last_dispatch_at: dispatchTime,
            } as never)
            .eq('id', item.id).eq('status', 'pending').lte('scheduled_at', dispatchTime)
            .select('id').maybeSingle() as { data: { id: string } | null; error: { message: string } | null }
          if (claimError) throw claimError
          if (!claimed) {
            skipped++
            continue
          }

          // Preserve the inbound-call cancellation guard: an inbound callback may
          // have completed this queue row while it was being selected.
          const { data: stillQueued, error: queueCheckError } = await admin.from('call_queue')
            .select('id').eq('id', item.id).eq('organization_id', organizationId)
            .eq('lead_id', rawLead.id).eq('status', 'processing').maybeSingle() as {
              data: { id: string } | null
              error: { message: string } | null
            }
          if (queueCheckError) throw queueCheckError
          if (!stillQueued) {
            console.log('[process-call-queue] Skipping item removed before dispatch:', { queueId: item.id, leadId: rawLead.id })
            skipped++
            continue
          }

          try {
            const callStarted = await CallService.triggerAgentCallForAgent(rawLead.id, agent.id, {
              isPriority: item.priority === 1,
              callAttempt: item.attempts || 0,
              retryChainId: item.retry_chain_id,
              excludedAgentIds: item.excluded_agent_ids || [],
            })
            if (callStarted) {
              const { error: completeError } = await admin.from('call_queue').update({ status: 'completed' } as never)
                .eq('id', item.id).eq('status', 'processing')
              if (completeError) throw completeError
              busyAgentIds.add(agent.id)
              reservedAgentIds.add(agent.id)
              started++
            } else {
              const { error: retryError } = await admin.from('call_queue').update({
                status: 'pending', scheduled_at: new Date(Date.now() + RETRY_DELAY_MS).toISOString(),
              } as never).eq('id', item.id).eq('status', 'processing')
              if (retryError) throw retryError
              deferred++
            }
          } catch (dispatchError) {
            console.error('[process-call-queue] Call start failed; preserving queue item for retry.', { queueId: item.id, leadId: rawLead.id, dispatchError })
            const { error: restoreError } = await admin.from('call_queue').update({
              status: 'pending', scheduled_at: new Date(Date.now() + RETRY_DELAY_MS).toISOString(),
            } as never).eq('id', item.id).eq('status', 'processing')
            if (restoreError) throw restoreError
            deferred++
          }
        }
        // If there were no due rows left after the pass, the next query exits. If every
        // candidate was deferred, their scheduled_at was moved forward, so the next
        // query can safely continue with other due rows without selecting them again.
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
