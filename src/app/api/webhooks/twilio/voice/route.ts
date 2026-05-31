import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { TwilioService } from '@/services/twilio.service'

/**
 * Helper to return an XML response (TwiML).
 */
function twimlResponse(xmlString: string) {
  return new Response(xmlString, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml',
    },
  })
}

// ─── POST HANDLER: TWILIO VOICE WEBHOOKS ────────────────────────────────────
export async function POST(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const action = searchParams.get('action')
    const leadId = searchParams.get('lead_id')

    if (!leadId) {
      return twimlResponse(TwilioService.generateRejectTwiML())
    }

    const admin = createAdminClient()

    // 1. Fetch Lead properties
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
      console.error(`TwiML Webhook Error: Lead ${leadId} not found.`)
      return twimlResponse(TwilioService.generateRejectTwiML())
    }

    // ─── A. Action: Agent Prompt ──────────────────────────────────────────────
    if (action === 'agent_prompt') {
      const xml = TwilioService.generateAgentPromptTwiML(lead.full_name, lead.id)
      return twimlResponse(xml)
    }

    // ─── B. Action: Confirm (Gather Output) ───────────────────────────────────
    if (action === 'confirm') {
      // Twilio passes payload as application/x-www-form-urlencoded
      const formData = await request.formData()
      const digits = formData.get('Digits')

      console.log(`📞 Twilio Confirm: Agent pressed key '${digits}' for Lead ${lead.full_name}`)

      if (digits === '1') {
        // Record acceptance on timeline
        await admin.from('lead_activities').insert({
          lead_id: lead.id,
          organization_id: lead.organization_id,
          performed_by: null,
          type: 'call',
          title: 'Call Bridge Accepted',
          body: 'Agent accepted the prompt. Twilio is bridging the call to the prospect.',
        } as never)

        const xml = TwilioService.generateDialLeadTwiML(lead.phone)
        return twimlResponse(xml)
      } else {
        // Declined
        await admin.from('lead_activities').insert({
          lead_id: lead.id,
          organization_id: lead.organization_id,
          performed_by: null,
          type: 'call',
          title: 'Call Bridge Declined',
          body: `Agent pressed '${digits || 'N/A'}' to decline the call bridge.`,
        } as never)

        const xml = TwilioService.generateRejectTwiML()
        return twimlResponse(xml)
      }
    }

    // Default reject fallback
    return twimlResponse(TwilioService.generateRejectTwiML())
  } catch (error) {
    console.error('Fatal Twilio Voice Webhook error:', error)
    return twimlResponse(TwilioService.generateRejectTwiML())
  }
}

// Support GET requests as fallback
export async function GET(request: NextRequest) {
  return POST(request)
}
