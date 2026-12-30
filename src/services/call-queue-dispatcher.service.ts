import { createAdminClient } from '@/lib/supabase/admin'
import { getLeadRoutingPropertyId, getNextAutoCallAgent, type RoutableAgent } from '@/services/auto-call-routing.service'
import { CallService } from '@/services/call.service'
import { getNextCallWindow, getOrganizationCallSettings, isWithinBusinessHours } from '@/services/queue.service'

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

type AssignedQueueAgent = {
  id: string
  full_name: string
  phone: string | null
  routing_priority: number
  is_active: boolean
  is_available: boolean
  branch_id: string | null
}

async function fetchBusyAgentIds(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  branchId?: string | null
) {
  const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString()
  let query = admin.from('calls').select('agent_id, direction, status, client_status, client_answered_at, answered_at, created_at, ai_insights')
    .eq('organization_id', organizationId).in('status', ACTIVE_CALL_STATUSES).gte('created_at', cutoff)
  if (branchId) query = query.eq('branch_id', branchId)
  const { data, error } = await query
    .not('agent_id', 'is', null) as {
      data: Array<{
        agent_id: string | null
        direction: string
        status: string
        client_status: string | null
        client_answered_at: string | null
        answered_at: string | null
        created_at: string
        ai_insights: Record<string, unknown> | null
      }> | null
      error: { message: string } | null
    }
  if (error) throw error
  const now = Date.now()
  return new Set((data || []).filter(call => {
    const outcome = String(call.ai_insights?.outcome || '')
    if (['invalid_number', 'client_unreachable'].includes(outcome) || call.client_status === 'failed') return false
    const clientAnswered = ['answered', 'completed', 'in-progress', 'in_progress'].includes(String(call.client_status || '').toLowerCase()) || Boolean(call.client_answered_at)
      const answeredTime = call.answered_at ? new Date(call.answered_at).getTime() : new Date(call.created_at).getTime()
      const staleOutboundBridge = call.direction === 'outbound' && ['answered', 'in-progress'].includes(call.status) &&
      !clientAnswered && call.client_status !== 'failed' && now - answeredTime > 90_000
    return !staleOutboundBridge
  }).map(call => call.agent_id).filter((id): id is string => Boolean(id)))
}


export async function processCallQueue(options: { organizationId?: string } = {}) {
  const admin = createAdminClient()
  try {
    let staleFailedCount = 0
    const staleGroups = [
      { statuses: ['initiated', 'ringing'], before: new Date(Date.now() - 5 * 60 * 1000).toISOString() },
      { statuses: ['answered', 'in-progress'], before: new Date(Date.now() - 30 * 60 * 1000).toISOString() },
    ]
    for (const group of staleGroups) {
      let staleLookup = admin.from('calls').select('id').in('status', group.statuses).lt('created_at', group.before)
      if (options.organizationId) staleLookup = staleLookup.eq('organization_id', options.organizationId)
      const { data: staleCalls, error: staleLookupError } = await staleLookup as {
          data: Array<{ id: string }> | null; error: { message: string } | null
        }
      if (staleLookupError) throw staleLookupError
      const staleCallIds = (staleCalls ?? []).map(call => call.id)
      if (!staleCallIds.length) continue
      let staleUpdate = admin.from('calls')
        .update({ status: 'failed' } as never)
        .in('id', staleCallIds).in('status', group.statuses).lt('created_at', group.before)
      if (options.organizationId) staleUpdate = staleUpdate.eq('organization_id', options.organizationId)
      const { data: failedStaleCalls, error: staleUpdateError } = await staleUpdate.select('id') as { data: Array<{ id: string }> | null; error: { message: string } | null }
      if (staleUpdateError) throw staleUpdateError
      staleFailedCount += failedStaleCalls?.length ?? 0
    }
    console.log(`[stale-cleanup] Marked ${staleFailedCount} stale calls as failed`, staleFailedCount)

    let staleOutboundQuery = admin.from('calls')
      .select('id, lead_id, organization_id, agent_id, status, client_status, client_answered_at, answered_at, created_at, ai_insights, notes, client_attempts')
      .eq('direction', 'outbound').in('status', ['answered', 'in-progress']).is('client_answered_at', null)
    if (options.organizationId) staleOutboundQuery = staleOutboundQuery.eq('organization_id', options.organizationId)
    const { data: staleOutboundCalls, error: staleOutboundError } = await staleOutboundQuery as {
        data: Array<{
          id: string; lead_id: string; organization_id: string; agent_id: string | null; status: string
          client_status: string | null; client_answered_at: string | null; answered_at: string | null; created_at: string
          ai_insights: Record<string, unknown> | null; notes: string | null; client_attempts: number
        }> | null
        error: { message: string } | null
      }
    if (staleOutboundError) throw staleOutboundError
    let staleBridgeFailedCount = 0
    for (const call of staleOutboundCalls || []) {
      const outcome = String(call.ai_insights?.outcome || '')
      const clientStatus = String(call.client_status || '').toLowerCase()
      if (['invalid_number', 'client_unreachable'].includes(outcome) || ['answered', 'completed', 'in-progress', 'in_progress'].includes(clientStatus)) continue
      const answeredTime = call.answered_at ? new Date(call.answered_at).getTime() : new Date(call.created_at).getTime()
      if (Date.now() - answeredTime <= 90_000) continue
      const reason = 'Outbound client leg did not connect within 90 seconds after the agent answered.'
      const { data: failedCall, error: failCallError } = await admin.from('calls').update({
        status: 'failed',
        client_status: 'failed',
        client_attempts: (call.client_attempts || 0) + 1,
        ai_insights: { ...(call.ai_insights || {}), outcome: 'client_unreachable', ainvox_reason: reason },
        notes: `${call.notes || ''} | outcome=client_unreachable; ainvox_reason=${reason}`,
        wrap_up_status: 'pending',
        ...(call.agent_id ? { wrap_up_agent_id: call.agent_id } : {}),
      } as never).eq('id', call.id).eq('organization_id', call.organization_id)
        .in('status', ['answered', 'in-progress']).is('client_answered_at', null).select('id').maybeSingle() as {
          data: { id: string } | null
          error: { message: string } | null
        }
      if (failCallError) throw failCallError
      if (!failedCall) continue
      staleBridgeFailedCount++
      const { data: lead } = await admin.from('leads').select('full_name, phone')
        .eq('id', call.lead_id).eq('organization_id', call.organization_id).maybeSingle() as {
          data: { full_name: string; phone: string | null } | null
        }
      const { data: agent } = call.agent_id ? await admin.from('profiles').select('full_name')
        .eq('id', call.agent_id).eq('organization_id', call.organization_id).maybeSingle() as { data: { full_name: string } | null } : { data: null }
      const title = 'Call Not Connected — Client Unreachable'
      const { error: activityError } = await admin.from('lead_activities').insert({
        lead_id: call.lead_id,
        organization_id: call.organization_id,
        performed_by: call.agent_id,
        type: 'call',
        title,
        body: `Outbound bridge answered by agent ${agent?.full_name || 'Agent'}, but client ${lead?.phone || 'number unavailable'} was not connected within 90 seconds. Action: client-unreachable outcome recorded for follow-up.`,
        metadata: { call_id: call.id, outcome: 'client_unreachable', ainvox_reason: reason, agent_id: call.agent_id, client_phone: lead?.phone || null },
      } as never)
      if (activityError) console.error('[process-call-queue] Could not write stale outbound bridge activity:', { callId: call.id, activityError })
    }
    console.log('[process-call-queue] Marked stale outbound client bridges failed:', staleBridgeFailedCount)

    const nowIso = new Date().toISOString()
    let dueQuery = admin.from('call_queue')
      .select('organization_id')
      .eq('status', 'pending').lte('scheduled_at', nowIso)
      .order('scheduled_at', { ascending: true })
      .order('priority', { ascending: false })
      .order('created_at', { ascending: true }).limit(500)
    if (options.organizationId) dueQuery = dueQuery.eq('organization_id', options.organizationId)
    const { data: dueItems, error: queueError } = await dueQuery as {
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
            const preferredAgentId = item.assigned_agent_id || rawLead.assigned_to
            if (preferredAgentId) {
              const { data: preferredAgent, error: preferredAgentError } = await admin.from('profiles')
                .select('branch_id').eq('id', preferredAgentId).eq('organization_id', organizationId).maybeSingle() as {
                  data: { branch_id: string | null } | null
                  error: { message: string } | null
                }
              if (preferredAgentError) throw preferredAgentError
              if (preferredAgent?.branch_id) {
                const { data: assignedBranch, error: assignedBranchError } = await admin.from('branches').select('id')
                  .eq('id', preferredAgent.branch_id).eq('organization_id', organizationId).eq('is_active', true).maybeSingle() as {
                    data: { id: string } | null
                    error: { message: string } | null
                  }
                if (assignedBranchError) throw assignedBranchError
                branchId = assignedBranch?.id ?? null
              }
            }
            if (!branchId) {
              const { data: defaultBranch, error: defaultBranchError } = await admin.from('branches')
                .select('id').eq('organization_id', organizationId).eq('is_default', true).eq('is_active', true).maybeSingle() as {
                data: { id: string } | null
                error: { message: string } | null
                }
              if (defaultBranchError) throw defaultBranchError
              branchId = defaultBranch?.id ?? null
            }
            if (branchId) {
              const { data: persistedLead, error: leadBranchError } = await admin.from('leads').update({ branch_id: branchId } as never)
                .eq('id', rawLead.id).eq('organization_id', organizationId).select('branch_id').maybeSingle() as {
                  data: { branch_id: string | null } | null
                  error: { message: string } | null
                }
              if (leadBranchError) throw leadBranchError
              if (persistedLead?.branch_id) branchId = persistedLead.branch_id
              else {
                const { data: refreshedLead, error: refreshError } = await admin.from('leads').select('branch_id')
                  .eq('id', rawLead.id).eq('organization_id', organizationId).maybeSingle() as {
                    data: { branch_id: string | null } | null
                    error: { message: string } | null
                  }
                if (refreshError) throw refreshError
                branchId = refreshedLead?.branch_id ?? null
              }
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
          const assignedAgentId = item.assigned_agent_id || rawLead.assigned_to
          let assignedAgent: AssignedQueueAgent | null = null
          let assignedAgentUnavailableReason = 'is unavailable'
          if (assignedAgentId) {
            const { data: loadedAssignedAgent, error: assignedAgentError } = await admin.from('profiles')
              .select('id, full_name, phone, routing_priority, is_active, is_available, branch_id')
              .eq('id', assignedAgentId).eq('organization_id', organizationId).maybeSingle() as {
                data: AssignedQueueAgent | null
                error: { message: string } | null
              }
            if (assignedAgentError) throw assignedAgentError
            assignedAgent = loadedAssignedAgent
            if (!assignedAgent) assignedAgentUnavailableReason = 'could not be found in this organization'
            else if (!assignedAgent.is_active) assignedAgentUnavailableReason = 'is inactive'
            else if (!assignedAgent.is_available) assignedAgentUnavailableReason = 'is marked unavailable'
            else if (!assignedAgent.phone) assignedAgentUnavailableReason = 'has no phone number'
            else {
              const branchMismatch = assignedAgent.branch_id !== branchId
              let assignedBusy = busyAgentIds.has(assignedAgent.id)
              if (branchMismatch) {
                let allBusyAgentIds = await fetchBusyAgentIds(admin, organizationId)
                for (const id of reservedAgentIds) allBusyAgentIds.add(id)
                assignedBusy = allBusyAgentIds.has(assignedAgent.id)
                const { data: names } = await admin.from('branches').select('id, name').eq('organization_id', organizationId)
                  .in('id', [branchId, assignedAgent.branch_id].filter((id): id is string => Boolean(id))) as {
                    data: Array<{ id: string; name: string }> | null
                  }
                const branchNames = new Map((names || []).map(branch => [branch.id, branch.name]))
                console.warn('[process-call-queue] Keeping explicit same-organization assignment across a branch mismatch.', {
                  queueId: item.id,
                  leadId: rawLead.id,
                  agentName: assignedAgent.full_name,
                  leadBranchName: branchId ? branchNames.get(branchId) || 'Unknown branch' : 'Unknown branch',
                  agentBranchName: assignedAgent.branch_id ? branchNames.get(assignedAgent.branch_id) || 'Unknown branch' : 'No branch',
                })
              }
              if (assignedBusy) assignedAgentUnavailableReason = 'is currently on another active call'
              else agent = { id: assignedAgent.id, full_name: assignedAgent.full_name, phone: assignedAgent.phone, routing_priority: assignedAgent.routing_priority }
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
                performed_by: assignedAgentId,
                type: 'call',
                title: `Call Failed: No available agent after ${MAX_DISPATCH_ATTEMPTS} attempts`,
                body: reason,
                metadata: { queue_id: item.id, assigned_agent_id: assignedAgentId, dispatch_attempts: dispatchAttempt },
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
            const { data: failureBranch } = branchId
              ? await admin.from('branches').select('name').eq('id', branchId)
                .eq('organization_id', organizationId).maybeSingle() as { data: { name: string } | null }
              : { data: null }
            const branchName = failureBranch?.name?.trim() || 'Unknown branch'
            if (assignedAgentId) console.warn('[process-call-queue] Deferring explicit assigned-agent item:', {
              queueId: item.id,
              leadId: rawLead.id,
              assignedAgentName: assignedAgent?.full_name || 'Agent',
              reason: assignedAgentUnavailableReason,
            })
            await deferQueueItem(assignedAgentId
              ? `Assigned agent ${assignedAgent?.full_name || 'Agent'} ${assignedAgentUnavailableReason}. This agent-specific item was not reassigned.`
              : `No free active agent with a phone is available in branch ${branchName}.`)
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

    return { success: true, checkedOrganizations: organizationIds.length, started, deferred, failed, skipped }

  } catch (error) {
    console.error('Call queue dispatcher failed:', error)
    throw error
  }
}
