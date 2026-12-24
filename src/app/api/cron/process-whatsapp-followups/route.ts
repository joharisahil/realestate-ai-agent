import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendWhatsAppTemplateMessage } from '@/services/whatsapp/whatsapp.service'

export const maxDuration = 60

type DueWhatsAppFollowup = {
  id: string
  lead_id: string
  organization_id: string
  assigned_to: string | null
  due_at: string
  notes: string | null
  attempts: number
  last_attempt_at: string | null
  lifecycle_id?: string | null
}

type WhatsAppTemplateRow = {
  id: string
  name: string
  category?: string | null
  language?: string | { code?: string } | null
  language_code?: string | null
  components?: unknown[] | null
  meta_components?: unknown[] | null
  [key: string]: unknown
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
    const nowIso = now.toISOString()
    // Cron is scheduled every five minutes. This also releases failed attempts for retry
    // on the next run while avoiding concurrent duplicate sends.
    const retryBefore = new Date(now.getTime() - 4 * 60 * 1000).toISOString()
    const { data: due, error: lookupError } = await (admin as any).from('followups')
      .select('id, lead_id, organization_id, assigned_to, due_at, notes, attempts, last_attempt_at, lifecycle_id')
      .eq('type', 'whatsapp')
      .eq('status', 'pending')
      .lte('due_at', nowIso)
      .order('due_at', { ascending: true })
      .limit(100) as { data: DueWhatsAppFollowup[] | null; error: unknown }
    if (lookupError) throw lookupError

    let sent = 0
    let skipped = 0
    const errors: Array<{ followupId: string; reason: string }> = []

    for (const followup of due ?? []) {
      const templateName = followup.notes?.trim()
      if (!templateName) {
        errors.push({ followupId: followup.id, reason: 'WhatsApp follow-up has no template name in notes.' })
        continue
      }

      const attemptCount = Number.isInteger(followup.attempts) ? followup.attempts : 0
      const { data: claim, error: claimError } = await (admin as any).from('followups')
        .update({ attempts: attemptCount + 1, last_attempt_at: nowIso })
        .eq('id', followup.id)
        .eq('organization_id', followup.organization_id)
        .eq('status', 'pending')
        .eq('attempts', attemptCount)
        .lte('due_at', nowIso)
        .or(`last_attempt_at.is.null,last_attempt_at.lt.${retryBefore}`)
        .select('id')
        .maybeSingle() as { data: { id: string } | null; error: unknown }
      if (claimError) throw claimError
      if (!claim) { skipped++; continue }

      try {
        const [{ data: lead, error: leadError }, { data: template, error: templateError }] = await Promise.all([
          (admin as any).from('leads').select('id, full_name, phone')
            .eq('id', followup.lead_id).eq('organization_id', followup.organization_id).maybeSingle(),
          (admin as any).from('whatsapp_templates').select('*')
            .eq('organization_id', followup.organization_id).eq('name', templateName).maybeSingle(),
        ]) as [
          { data: { id: string; full_name: string; phone: string | null } | null; error: unknown },
          { data: WhatsAppTemplateRow | null; error: unknown },
        ]
        if (leadError) throw leadError
        if (templateError) throw templateError
        if (!lead) throw new Error('Lead was not found in this organization.')
        if (!lead.phone) throw new Error('Lead has no phone number.')
        if (!template) throw new Error(`WhatsApp template "${templateName}" was not found in this organization.`)

        const language = typeof template.language === 'string'
          ? template.language
          : template.language?.code
        const languageCode = template.language_code || language || 'en'
        const components = Array.isArray(template.components)
          ? template.components
          : Array.isArray(template.meta_components) ? template.meta_components : []

        // Approved templates are supported both inside and outside Meta's 24-hour
        // service window, so this route always uses the template endpoint.
        const result = await sendWhatsAppTemplateMessage(lead.phone, template.name, languageCode, components)
        if (!result.success) throw new Error(result.error)

        const { error: completeError } = await (admin as any).from('followups')
          .update({ status: 'completed' })
          .eq('id', followup.id).eq('organization_id', followup.organization_id).eq('status', 'pending')
        if (completeError) throw completeError

        const { error: activityError } = await admin.from('lead_activities').insert({
          lead_id: lead.id,
          organization_id: followup.organization_id,
          performed_by: followup.assigned_to,
          type: 'whatsapp',
          title: `WhatsApp follow-up sent (Template: ${template.name})`,
          body: `WhatsApp template sent to ${lead.full_name}.`,
          metadata: {
            direction: 'outbound',
            automated: true,
            followup_id: followup.id,
            template_name: template.name,
            message_id: result.messageId,
            due_at: followup.due_at,
            lifecycle_id: followup.lifecycle_id ?? null,
          },
        } as never)
        if (activityError) console.error(`WhatsApp follow-up sent but activity logging failed for ${followup.id}:`, activityError)
        sent++
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Could not send WhatsApp follow-up.'
        console.error(`WhatsApp follow-up failed for ${followup.id}:`, reason)
        errors.push({ followupId: followup.id, reason })
        // Keep the follow-up pending. The last_attempt_at claim prevents immediate
        // retries and allows the next five-minute cron run to retry it.
      }
    }

    return NextResponse.json({ success: true, matched: due?.length ?? 0, sent, skipped, errors })
  } catch (error) {
    console.error('WhatsApp follow-up cron failed:', error)
    return NextResponse.json({ error: 'Could not process WhatsApp follow-ups.' }, { status: 500 })
  }
}
