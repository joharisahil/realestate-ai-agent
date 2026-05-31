import { createAdminClient } from '@/lib/supabase/admin'
import { getTwilioClient } from '@/lib/twilio'

/**
 * Call Bridge Orchestration Service for EstateFlow CRM.
 * Handles triggering the agent phone dial, logging calls, and simulating standard callback lifecycles.
 */
export class CallService {
  /**
   * Triggers an outbound call bridge to the assigned agent.
   * If dry-run mode is enabled, it simulates the call, agent confirming, and bridging automatically.
   */
  static async triggerAgentCall(leadId: string): Promise<boolean> {
    const admin = createAdminClient()

    // 1. Fetch Lead details
    const { data: lead } = await admin
      .from('leads')
      .select('id, full_name, phone, organization_id, assigned_to')
      .eq('id', leadId)
      .single() as {
        data: {
          id: string
          full_name: string
          phone: string
          organization_id: string
          assigned_to: string | null
        } | null
      }

    if (!lead) {
      console.error(`❌ Call bridge failed: Lead ${leadId} not found.`)
      return false
    }

    if (!lead.assigned_to) {
      console.log(`⚠️ Call bridge skipped: No agent assigned to lead ${lead.full_name} (${leadId}).`)
      return false
    }

    // 2. Fetch Agent details
    const { data: agent } = await admin
      .from('profiles')
      .select('id, full_name, phone')
      .eq('id', lead.assigned_to)
      .single() as { data: { id: string; full_name: string; phone: string | null } | null }

    if (!agent || !agent.phone) {
      console.log(`⚠️ Call bridge skipped: Agent ${agent?.full_name || lead.assigned_to} has no phone number configured.`)
      return false
    }

    console.log(`📞 Call Bridge Triggered: Dialing agent ${agent.full_name} to connect to lead ${lead.full_name}`)

    const twilio = getTwilioClient()
    const twilioPhone = process.env.TWILIO_PHONE_NUMBER || '+1234567890'
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001'

    // 3. Insert Call Log Record (RLS Bypass)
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
      .single() as { data: { id: string } | null; error: any }

    if (callErr || !callLog) {
      console.error('❌ Failed to record call log in database:', callErr)
      return false
    }

    let twilioSid = ''
    try {
      // 4. Trigger Outbound Call to Agent
      const call = await twilio.calls.create({
        to: agent.phone,
        from: twilioPhone,
        url: `${appUrl}/api/webhooks/twilio/voice?action=agent_prompt&lead_id=${lead.id}`,
        statusCallback: `${appUrl}/api/webhooks/twilio/status?call_id=${callLog.id}`,
        statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
        statusCallbackMethod: 'POST',
      })

      twilioSid = call.sid

      // Update calls record with twilio_sid
      await admin
        .from('calls')
        .update({ twilio_sid: call.sid } as never)
        .eq('id', callLog.id)

      console.log(`✅ Outbound call created successfully. Twilio SID: ${call.sid}`)
    } catch (err) {
      console.error('❌ Twilio Voice execution failed:', err)
      
      // Update log to failed
      await admin
        .from('calls')
        .update({ status: 'failed' } as never)
        .eq('id', callLog.id)
      
      return false
    }

    // 5. Audit Timeline Log
    await admin.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: lead.organization_id,
      performed_by: null,
      type: 'call',
      title: 'Call Response Initiated',
      body: `Outbound bridge call placed to agent ${agent.full_name} (${agent.phone}) to connect with prospect ${lead.full_name}.`,
      metadata: { call_id: callLog.id, twilio_sid: twilioSid },
    } as never)

    // 6. Dry-run automation callback trigger
    const isDryRun = process.env.TWILIO_DRY_RUN === 'true'
    if (isDryRun) {
      console.log(`⏱️ Dry-run mode: Triggering mock call lifecycle simulation in background...`)
      
      // Trigger async simulation so call triggers return immediately
      setTimeout(async () => {
        try {
          const mockAdmin = createAdminClient()
          
          console.log(`⏱️ [Call Sim] 2s: Call ringing and answered by ${agent.full_name}.`)
          await mockAdmin
            .from('calls')
            .update({ status: 'answered' } as never)
            .eq('id', callLog.id)

          // Simulate dialing the lead (Agent pressed 1)
          console.log(`⏱️ [Call Sim] 4s: Agent pressed 1. Connecting to lead ${lead.full_name} (${lead.phone}).`)
          await mockAdmin.from('lead_activities').insert({
            lead_id: lead.id,
            organization_id: lead.organization_id,
            type: 'call',
            title: 'Call Bridged',
            body: `Agent ${agent.full_name} accepted call. Call bridged with prospect.`,
            metadata: { call_id: callLog.id, status: 'bridged' },
          } as never)

          // Complete call after 5 seconds of bridged conversation
          setTimeout(async () => {
            console.log(`⏱️ [Call Sim] 10s: Call completed. Duration: 35s. Recording logged.`)
            await mockAdmin
              .from('calls')
              .update({
                status: 'completed',
                duration: 35,
                recording_url: 'https://api.twilio.com/2010-04-01/Accounts/ACmock/Recordings/REmockurl.mp3',
              } as never)
              .eq('id', callLog.id)
            
            // Log final call outcome
            await mockAdmin.from('lead_activities').insert({
              lead_id: lead.id,
              organization_id: lead.organization_id,
              type: 'call',
              title: 'Call Bridge Completed',
              body: `Duration: 35s.\nRecording: https://api.twilio.com/2010-04-01/Accounts/ACmock/Recordings/REmockurl.mp3`,
              metadata: { call_id: callLog.id, duration: 35 },
            } as never)
          }, 5000)
        } catch (simErr) {
          console.error('Error during dry-run call simulation:', simErr)
        }
      }, 2000)
    }

    return true
  }
}
