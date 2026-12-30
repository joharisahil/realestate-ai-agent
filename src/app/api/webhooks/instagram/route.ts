import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autoAssignAgent } from '@/modules/leads/actions'
import { PhoneParserService } from '@/services/phone-parser.service'
import { enqueueLead } from '@/services/queue.service'
import { NotificationService } from '@/services/notification.service'
import { LeadAssignmentService } from '@/services/lead-assignment.service'
import { normalizeIndiaPhone } from '@/lib/phone'

// ─── GET HANDLER: INSTAGRAM WEBHOOK VERIFICATION ────────────────────────────
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')

  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN || 'dev-verify-token'

  if (mode && token) {
    if (mode === 'subscribe' && token === verifyToken) {
      console.log('Instagram Webhook verified successfully!')
      return new Response(challenge, { status: 200 })
    }
    return new Response('Forbidden', { status: 403 })
  }

  return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
}

// Helper to send a Direct Message back to Instagram User via Graph API
async function sendInstagramDM(recipientId: string, text: string, accessToken: string) {
  const isMock = !accessToken || accessToken.startsWith('your-') || process.env.META_PAGE_ACCESS_TOKEN === 'your-page-access-token'
  
  if (isMock) {
    console.log(`✉️ [Instagram Mock DM] Sent to User ${recipientId}: "${text}"`)
    return true
  }

  try {
    const res = await fetch(`https://graph.facebook.com/v19.0/me/messages?access_token=${accessToken}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message: { text },
      }),
    })

    if (!res.ok) {
      const errData = await res.json()
      console.error('Meta Graph API DM error:', errData)
      return false
    }

    console.log(`✉️ [Instagram Live DM] Successfully sent to User ${recipientId}`)
    return true
  } catch (error) {
    console.error('Fatal sending Instagram DM:', error)
    return false
  }
}

// ─── POST HANDLER: INSTAGRAM DM INTAKE & AUTOMATION ─────────────────────────
export async function POST(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const orgId = searchParams.get('org_id')
    const secret = searchParams.get('secret')

    // 1. Security Check
    if (!orgId || !secret) {
      return NextResponse.json(
        { error: 'Missing security parameters: org_id and secret are required.' },
        { status: 400 }
      )
    }

    const expectedSecret = process.env.WEBHOOK_SECRET || 'dev-webhook-secret-change-in-production'
    if (secret !== expectedSecret) {
      return NextResponse.json({ error: 'Unauthorized: Invalid secret.' }, { status: 401 })
    }

    const admin = createAdminClient()

    // 2. Validate organization existence
    const { data: org, error: orgErr } = await admin
      .from('organizations')
      .select('id')
      .eq('id', orgId)
      .single()

    if (orgErr || !org) {
      return NextResponse.json({ error: 'Invalid organization ID.' }, { status: 400 })
    }

    const body = await request.json()
    console.log('Incoming Instagram DM event:', JSON.stringify(body))

    // Check if this is a standard Instagram messaging event
    if (body.object !== 'instagram' || !body.entry) {
      return NextResponse.json({ error: 'Unsupported payload object. Expected instagram.' }, { status: 400 })
    }

    const token = process.env.META_PAGE_ACCESS_TOKEN || ''
    let leadsProcessed = 0
    let repliesSent = 0

    // Loop through entries and messages
    for (const entry of body.entry) {
      if (!entry.messaging) continue

      for (const event of entry.messaging) {
        const senderId = event.sender?.id
        const messageText = event.message?.text

        if (!senderId || !messageText) continue

        console.log(`💬 DM Received from User ${senderId}: "${messageText}"`)

        // 3. Extract and normalize phone numbers from chat text
        const rawExtractedPhone = PhoneParserService.extractAndNormalize(messageText)
        const extractedPhone = rawExtractedPhone ? normalizeIndiaPhone(rawExtractedPhone) : null

        if (extractedPhone) {
          console.log(`📱 Extracted Phone number: ${extractedPhone}`)

          // 4. Check if a lead with this phone number already exists in this organization
          const { data: existingLead } = await admin
            .from('leads')
            .select('id, full_name')
            .eq('organization_id', orgId)
            .eq('phone', extractedPhone)
            .maybeSingle() as { data: { id: string; full_name: string } | null }

          if (existingLead) {
            console.log(`🔁 Existing Lead found: ${existingLead.full_name}. Appending conversation.`)

            // Append timeline activity to existing lead
            await admin.from('lead_activities').insert({
              lead_id: existingLead.id,
              organization_id: orgId,
              performed_by: null,
              type: 'whatsapp',
              title: 'Instagram DM Received (Existing Lead)',
              body: `User sent: "${messageText}"`,
              metadata: { instagram_sender_id: senderId },
            } as never)

            // Trigger auto-reply
            const replyMsg = `Hi ${existingLead.full_name.split(' ')[0]}! Thanks for writing to us again on Instagram. Our team has already logged your request and will get back to you shortly!`
            await sendInstagramDM(senderId, replyMsg, token)
            repliesSent++
            continue
          }

          // 5. Auto-assign and ingest fresh lead (RLS bypass)
          const assignedAgentId = await autoAssignAgent(orgId)
          const leadName = `IG User ${senderId.slice(-4)}`

          const { data: newLead, error: insertErr } = await admin
            .from('leads')
            .insert({
              organization_id: orgId,
              full_name: leadName,
              phone: extractedPhone,
              source: 'instagram',
              status: 'new',
              priority: 'medium',
              notes: `Lead generated automatically from Instagram DM.\nMessage text: "${messageText}"`,
              assigned_to: assignedAgentId,
              assigned_at: assignedAgentId ? new Date().toISOString() : null,
              metadata: { instagram_sender_id: senderId, raw_message: messageText },
            } as never)
            .select('id')
            .single() as { data: { id: string } | null; error: any }

          if (insertErr || !newLead) {
            console.error('Failed to auto-create lead from Instagram:', insertErr)
            continue
          }

          let lifecycleId: string | null = null
          try {
            lifecycleId = await LeadAssignmentService.initializeLeadLifecycle(newLead.id, orgId, assignedAgentId)
          } catch (lifecycleError) {
            console.error('Instagram lead was created but its initial lifecycle could not be initialized:', lifecycleError)
          }

          let queuedForCallbackAt: string | null = null
          try {
            const queued = await enqueueLead(newLead.id, false, orgId)
            if (queued.delayed) queuedForCallbackAt = queued.scheduledAt
          } catch (queueError) {
            console.error('Instagram lead was saved but could not be queued for an Ainvox call:', queueError)
          }

          // Trigger realtime notification to the assigned agent
          if (assignedAgentId) {
            NotificationService.sendNotification({
              organizationId: orgId,
              userId: assignedAgentId,
              type: 'lead_assigned',
              title: 'New Instagram Lead 💬',
              body: `${leadName} has been auto-assigned to you from Instagram DM.${queuedForCallbackAt ? ` Queued for callback at ${new Date(queuedForCallbackAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}.` : ''}`,
              data: { lead_id: newLead.id },
            }).catch((err) => console.error('Failed to dispatch Instagram lead assignment notification:', err))
          }

          leadsProcessed++

          // Log timeline activity
          await admin.from('lead_activities').insert({
            lead_id: newLead.id,
            organization_id: orgId,
            lifecycle_id: lifecycleId,
            performed_by: null,
            type: 'note',
            title: 'Lead auto-captured from Instagram DM',
            body: `Initial DM: "${messageText}"`,
            metadata: { assigned_to: assignedAgentId, instagram_sender_id: senderId },
          } as never)

          // 6. Trigger Confirmation Auto-Reply
          const confirmationReply = `Thank you! I have successfully registered your interest. One of our property advisors has been assigned and will call you shortly at ${extractedPhone}.`
          await sendInstagramDM(senderId, confirmationReply, token)
          repliesSent++
        } else {
          // 7. No phone number extracted - Ask for details!
          console.log(`❓ No phone number found in message. Sending contact solicitation auto-reply.`)
          
          const solicitationReply = `Hi there! Thanks for reaching out. We would love to share project brochures, prices, and floor plans with you. Could you please share your phone number or WhatsApp contact details?`
          await sendInstagramDM(senderId, solicitationReply, token)
          repliesSent++
        }
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Instagram DM event processed successfully.',
        leads_created: leadsProcessed,
        replies_sent: repliesSent,
      },
      { status: 200 }
    )
  } catch (error: any) {
    console.error('Fatal Instagram webhook crash:', error)
    return NextResponse.json({ error: 'Internal server error.', details: error.message }, { status: 500 })
  }
}
