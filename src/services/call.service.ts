import { createAdminClient } from '@/lib/supabase/admin'
import { initiateAinvoxCall } from '@/services/ainvox.service'

/** Starts an Ainvox call to the assigned agent and records the bridge lifecycle. */
export class CallService {
  static async triggerAgentCall(leadId: string): Promise<boolean> {
    const admin = createAdminClient()
    const { data: lead } = await admin
      .from('leads')
      .select('id, full_name, phone, organization_id, assigned_to')
      .eq('id', leadId)
      .single() as {
        data: { id: string; full_name: string; phone: string; organization_id: string; assigned_to: string | null } | null
      }

    if (!lead) {
      console.error(`Ainvox call skipped: lead ${leadId} was not found.`)
      return false
    }
    if (!lead.assigned_to) {
      console.log(`Ainvox call skipped: no agent is assigned to lead ${leadId}.`)
      return false
    }

    const { data: agent } = await admin
      .from('profiles')
      .select('id, full_name, phone')
      .eq('id', lead.assigned_to)
      .single() as { data: { id: string; full_name: string; phone: string | null } | null }

    if (!agent?.phone) {
      console.log(`Ainvox call skipped: assigned agent ${lead.assigned_to} has no phone number.`)
      return false
    }

    const { data: callLog, error: callErr } = await admin
      .from('calls')
      .insert({
        organization_id: lead.organization_id,
        lead_id: lead.id,
        agent_id: agent.id,
        direction: 'outbound',
        status: 'initiated',
      } as never)
      .select('id')
      .single() as { data: { id: string } | null; error: unknown }

    if (callErr || !callLog) {
      console.error('Failed to create Ainvox call log:', callErr)
      return false
    }

    try {
      const { uuid } = await initiateAinvoxCall(agent.phone, 'agent', lead.id)
      const { error: uuidError } = await admin
        .from('calls')
        .update({ ainvox_uuid: uuid } as never)
        .eq('id', callLog.id)
      if (uuidError) throw uuidError
      await admin.from('lead_activities').insert({
        lead_id: lead.id,
        organization_id: lead.organization_id,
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
