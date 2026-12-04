import { createHmac, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

const VALID_STATUSES = new Set(['sent', 'delivered', 'read', 'failed'])

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')
  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN

  if (!verifyToken) {
    return new Response('Webhook verification is not configured.', { status: 503 })
  }
  if (mode === 'subscribe' && token === verifyToken && challenge) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return new Response('Forbidden', { status: 403 })
}

function isValidMetaSignature(rawBody: string, signatureHeader: string | null, appSecret: string) {
  if (!signatureHeader?.startsWith('sha256=')) return false
  const received = signatureHeader.slice('sha256='.length)
  if (!/^[a-f0-9]{64}$/i.test(received)) return false
  const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex')
  const receivedBuffer = Buffer.from(received, 'hex')
  const expectedBuffer = Buffer.from(expected, 'hex')
  return receivedBuffer.length === expectedBuffer.length && timingSafeEqual(receivedBuffer, expectedBuffer)
}

export async function POST(request: NextRequest) {
  const appSecret = process.env.META_APP_SECRET
  if (!appSecret) {
    return NextResponse.json({ error: 'WhatsApp webhook signature validation is not configured.' }, { status: 503 })
  }

  const rawBody = await request.text()
  if (!isValidMetaSignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret)) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 })
  }

  let payload: any
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  if (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
    return NextResponse.json({ received: true })
  }

  try {
    const updates: Array<{ messageId: string; status: 'sent' | 'delivered' | 'read' | 'failed' }> = []
    const inboundMessages: Array<{ id: string; from: string; timestamp?: string; type?: string; body?: string }> = []
    for (const entry of payload.entry) {
      for (const change of entry?.changes ?? []) {
        const value = change?.value
        for (const statusUpdate of value?.statuses ?? []) {
          const messageId = statusUpdate?.id
          const status = statusUpdate?.status
          if (typeof messageId === 'string' && VALID_STATUSES.has(status)) {
            updates.push({ messageId, status })
          }
        }
        for (const message of value?.messages ?? []) {
          if (typeof message?.id !== 'string' || typeof message?.from !== 'string') continue
          const body = typeof message.text?.body === 'string'
            ? message.text.body
            : typeof message.button?.text === 'string'
              ? message.button.text
              : typeof message.interactive?.button_reply?.title === 'string'
                ? message.interactive.button_reply.title
                : typeof message.interactive?.list_reply?.title === 'string'
                  ? message.interactive.list_reply.title
                  : undefined
          inboundMessages.push({ id: message.id, from: message.from, timestamp: message.timestamp, type: message.type, body })
        }
      }
    }

    if (updates.length || inboundMessages.length) {
      const admin = createAdminClient()
      for (const update of updates) {
        const { error } = await admin
          .from('property_shares')
          .update({ status: update.status } as never)
          .eq('message_id', update.messageId)
        if (error) throw error
      }

      for (const message of inboundMessages) {
        const digits = message.from.replace(/\D/g, '')
        if (digits.length < 8) continue
        const suffix = digits.slice(-10)
        const fuzzySuffix = suffix.split('').join('%')
        const { data: possibleLeads, error: leadLookupError } = await admin.from('leads')
          .select('id, organization_id, phone')
          .ilike('phone', `%${fuzzySuffix}%`)
          .limit(20) as { data: Array<{ id: string; organization_id: string; phone: string | null }> | null; error: unknown }
        if (leadLookupError) throw leadLookupError

        const matchedLeads = (possibleLeads ?? []).filter(lead => {
          const storedDigits = (lead.phone ?? '').replace(/\D/g, '')
          return storedDigits === digits || storedDigits.endsWith(suffix) || digits.endsWith(storedDigits.slice(-10))
        })
        if (matchedLeads.length !== 1) {
          if (matchedLeads.length > 1) console.warn('WhatsApp inbound message matched multiple CRM leads; not recording it.', message.id)
          continue
        }

        const lead = matchedLeads[0]
        const { data: existingActivity, error: duplicateCheckError } = await admin.from('lead_activities')
          .select('id').eq('lead_id', lead.id).eq('metadata->>wa_message_id', message.id).maybeSingle() as {
            data: { id: string } | null; error: unknown
          }
        if (duplicateCheckError) throw duplicateCheckError
        if (existingActivity) continue

        const timestampMs = message.timestamp ? Number(message.timestamp) * 1000 : NaN
        const createdAt = Number.isFinite(timestampMs) ? new Date(timestampMs).toISOString() : new Date().toISOString()
        const { error: activityError } = await admin.from('lead_activities').insert({
          lead_id: lead.id,
          organization_id: lead.organization_id,
          performed_by: null,
          type: 'whatsapp',
          title: 'WhatsApp message received',
          body: message.body || `Inbound WhatsApp ${message.type || 'message'} received.`,
          created_at: createdAt,
          metadata: {
            direction: 'inbound',
            is_inbound: true,
            wa_message_id: message.id,
            from_phone: message.from,
            whatsapp_type: message.type ?? null,
          },
        } as never)
        if (activityError) throw activityError
      }
    }

    return NextResponse.json({ received: true, updated: updates.length, inbound: inboundMessages.length })
  } catch (error) {
    console.error('WhatsApp status webhook failed:', error)
    return NextResponse.json({ error: 'Unable to update WhatsApp delivery status.' }, { status: 500 })
  }
}
