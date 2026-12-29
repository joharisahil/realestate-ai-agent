import { createAdminClient } from '@/lib/supabase/admin'
import { initiateAinvoxCall } from '@/services/ainvox.service'
import { getLeadRoutingPropertyId, getNextAutoCallAgent, type RoutableAgent } from '@/services/auto-call-routing.service'
import type { EnqueueCallOptions } from '@/services/queue.service'
import {
  checkLifecycleTriggerForLead,
  ensureInitialLifecycle,
  startNewLifecycleForLead,
} from '@/services/lead-lifecycle.service'

interface CallLead {
  id: string
  full_name: string
  phone: string | null
  organization_id: string
  branch_id: string | null
  assigned_to: string | null
  interested_in: string | null
  metadata: unknown
  status: string
  lifecycle_id: string | null
}

/** Starts an immediate automated call, used by the receptionist's explicit bypass action. */
export class CallService {
  static async triggerAgentCall(leadId: string): Promise<boolean> {
    const admin = createAdminClient()
    const { data: lead } = await admin.from('leads')
      .select('id, full_name, phone, organization_id, branch_id, assigned_to, interested_in, metadata, status, lifecycle_id')
      .eq('id', leadId).maybeSingle() as { data: CallLead | null }
    if (!lead) {
      console.error(`Ainvox call skipped: lead ${leadId} was not found.`)
      return false
    }

    const propertyId = await getLeadRoutingPropertyId(lead.organization_id, lead.interested_in, lead.metadata, lead.branch_id)
    const agent = await getNextAutoCallAgent(lead.organization_id, propertyId, [], lead.branch_id)
    if (!agent) {
      console.log(`Ainvox call skipped: no available priority agent for lead ${leadId}.`)
      return false
    }
    return this.startCall(lead, agent)
  }

  /** Starts the agent selected by the queue dispatcher after it has checked availability. */
  static async triggerAgentCallForAgent(leadId: string, agentId: string, callOptions: EnqueueCallOptions = {}): Promise<boolean> {
    const admin = createAdminClient()
    const { data: lead } = await admin.from('leads')
      .select('id, full_name, phone, organization_id, branch_id, assigned_to, interested_in, metadata, status, lifecycle_id')
      .eq('id', leadId).maybeSingle() as { data: CallLead | null }
    if (!lead) return false

    let agentQuery = admin.from('profiles')
      .select('id, full_name, phone, routing_priority')
      .eq('id', agentId).eq('organization_id', lead.organization_id)
      .eq('is_active', true).eq('is_available', true)
    if (lead.branch_id) agentQuery = agentQuery.eq('branch_id', lead.branch_id)
    const { data: agent } = await agentQuery.maybeSingle() as {
        data: { id: string; full_name: string; phone: string | null; routing_priority: number } | null
      }
    if (!agent?.phone) return false
    return this.startCall(lead, { ...agent, phone: agent.phone }, callOptions)
  }

  private static async startCall(lead: CallLead, agent: RoutableAgent, callOptions: EnqueueCallOptions = {}): Promise<boolean> {
    if (!agent.phone) return false
    const admin = createAdminClient()
    let lifecycleId = lead.lifecycle_id
    try {
      const trigger = await checkLifecycleTriggerForLead(lead.id)
      lifecycleId = trigger.shouldStartNew
        ? await startNewLifecycleForLead(lead.id, trigger.reason, agent.id)
        : lifecycleId || await ensureInitialLifecycle(lead.id, lead.organization_id, agent.id)
    } catch (lifecycleError) {
      console.error('Could not prepare lead lifecycle before call; continuing call flow:', lifecycleError)
    }
    const { data: callLog, error: callError } = await admin.from('calls').insert({
      organization_id: lead.organization_id,
      branch_id: lead.branch_id,
      lead_id: lead.id,
      agent_id: agent.id,
      lifecycle_id: lifecycleId,
      direction: 'outbound',
      status: 'initiated',
      agent_attempts: callOptions.assignedAgentId ? 0 : callOptions.callAttempt || 0,
      client_attempts: callOptions.assignedAgentId ? callOptions.callAttempt || 0 : 0,
      notes: callOptions.retryChainId ? `Automatic agent retry; routing chain ${callOptions.retryChainId}.` : null,
    } as never).select('id').single() as { data: { id: string } | null; error: unknown }
    if (callError || !callLog) {
      console.error('Failed to create Ainvox call log:', callError)
      return false
    }

    const routingChainId = callOptions.retryChainId || callLog.id
    const { error: notesError } = await admin.from('calls').update({
      notes: `${callOptions.retryChainId ? 'Automatic agent retry; ' : ''}routing chain ${routingChainId}; queue priority ${callOptions.isPriority ? 1 : 0}.`,
    } as never).eq('id', callLog.id)
    if (notesError) {
      await admin.from('calls').update({ status: 'failed' } as never).eq('id', callLog.id)
      console.error('Failed to initialize Ainvox call routing metadata:', notesError)
      return false
    }

    try {
      const { uuid } = await initiateAinvoxCall(agent.phone, 'agent', lead.id, agent.id)
      const { error: uuidError } = await admin.from('calls')
        .update({ ainvox_uuid: uuid } as never).eq('id', callLog.id)
      if (uuidError) throw uuidError
      await admin.from('lead_activities').insert({
        lead_id: lead.id,
        organization_id: lead.organization_id,
        lifecycle_id: lifecycleId,
        performed_by: null,
        type: 'call',
        title: 'Call Response Initiated',
        body: `Outbound bridge call placed to agent ${agent.full_name} (${agent.phone}) to connect with prospect ${lead.full_name}.`,
        metadata: { call_id: callLog.id, ainvox_uuid: uuid },
      } as never)
      console.log(`Ainvox bridge call initiated for lead ${lead.id} (call ${uuid}).`)
      return true
    } catch (error) {
      console.error('Ainvox call initiation failed:', error)
      await admin.from('calls').update({ status: 'failed' } as never).eq('id', callLog.id)
      return false
    }
  }
}
