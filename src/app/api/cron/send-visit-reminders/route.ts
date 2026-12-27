import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendWhatsAppMessage } from '@/services/whatsapp/whatsapp.service'
import { getOrganizationCallSettings, isWithinBusinessHours } from '@/services/queue.service'

export const maxDuration = 60

type DueVisit = {
  id: string
  lead_id: string
  organization_id: string
  assigned_to: string | null
  property_id: string | null
  due_at: string
  notes: string | null
  branch_id?: string | null
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'Cron processing is not configured.' }, { status: 503 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  const admin = createAdminClient()
  const now = Date.now()
  // Include the next 65 minutes so reminders deferred by a branch closure can
  // still be sent when the branch reopens, provided the visit has not started.
  const windowStart = new Date(now).toISOString()
  const windowEnd = new Date(now + 65 * 60 * 1000).toISOString()

  try {
    const { data: dueVisits, error: lookupError } = await admin.from('followups')
      .select('id, lead_id, organization_id, assigned_to, property_id, due_at, notes')
      .eq('type', 'site_visit')
      .eq('status', 'pending')
      .eq('reminder_sent', false)
      .gte('due_at', windowStart)
      .lte('due_at', windowEnd)
      .order('due_at', { ascending: true })
      .limit(100) as { data: DueVisit[] | null; error: unknown }
    if (lookupError) throw lookupError

    let sent = 0
    let skipped = 0
    const errors: Array<{ followupId: string; reason: string }> = []

    for (const followup of dueVisits ?? []) {
      const { data: lead, error: leadError } = await admin.from('leads').select('id, full_name, phone, branch_id')
        .eq('id', followup.lead_id).eq('organization_id', followup.organization_id)
        .maybeSingle() as { data: { id: string; full_name: string; phone: string | null; branch_id: string | null } | null; error: unknown }
      if (leadError) throw leadError
      const settings = await getOrganizationCallSettings(followup.organization_id, lead?.branch_id)
      if (!isWithinBusinessHours(new Date(), settings)) {
        console.log('[visit-reminders] Deferring reminder outside branch business hours:', { followupId: followup.id, branchId: lead?.branch_id })
        skipped++
        continue
      }

      // Claim before calling Meta so overlapping cron runs cannot send duplicates.
      const { data: claim, error: claimError } = await admin.from('followups')
        .update({ reminder_sent: true } as never)
        .eq('id', followup.id)
        .eq('status', 'pending')
        .eq('reminder_sent', false)
        .select('id')
        .maybeSingle() as { data: { id: string } | null; error: unknown }
      if (claimError) throw claimError
      if (!claim) { skipped++; continue }

      try {
        if (!followup.property_id) throw new Error('No property is linked to this site visit.')
        if (!followup.assigned_to) throw new Error('No agent is assigned to this site visit.')

        const { data: agent, error: agentError } = await admin.from('profiles').select('id, full_name')
          .eq('id', followup.assigned_to).eq('organization_id', followup.organization_id)
          .maybeSingle() as { data: { id: string; full_name: string } | null; error: unknown }
        const { data: property, error: propertyError } = await admin.from('properties')
          .select('id, title, location, address, latitude, longitude')
          .eq('id', followup.property_id).eq('organization_id', followup.organization_id)
          .maybeSingle() as { data: { id: string; title: string; location: string; address: string | null; latitude: number | null; longitude: number | null } | null; error: unknown }
        if (agentError) throw agentError
        if (propertyError) throw propertyError
        if (!lead?.phone) throw new Error('The lead has no phone number.')
        if (!agent) throw new Error('The assigned agent was not found in this organization.')
        if (!property) throw new Error('The linked property was not found in this organization.')

        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
        const { data: inboundActivities, error: inboundError } = await admin.from('lead_activities')
          .select('metadata')
          .eq('lead_id', lead.id)
          .eq('type', 'whatsapp')
          .gte('created_at', oneDayAgo)
          .limit(100) as { data: Array<{ metadata: Record<string, unknown> | null }> | null; error: unknown }
        if (inboundError) throw inboundError
        const serviceWindowOpen = (inboundActivities ?? []).some(({ metadata }) =>
          metadata?.direction === 'inbound' || metadata?.is_inbound === true)

        const mapQuery = property.latitude != null && property.longitude != null &&
          Number.isFinite(property.latitude) && Number.isFinite(property.longitude)
          ? `${property.latitude},${property.longitude}`
          : property.address || property.location
        const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`
        const message = `Reminder: Today is your visit at *${property.title}*. *${agent.full_name}* will be hosting you for the property visit. Here is the location: ${mapsUrl}.`

        console.log('📱 [WhatsApp Mock] Sending site visit reminder to:', lead.phone)
        console.log('📱 [WhatsApp Mock] Reminder message:', message)
        console.log('📱 [WhatsApp Mock] Map URL:', mapsUrl)
        const result = await sendWhatsAppMessage(lead.phone, message, serviceWindowOpen)
        if (!result.success) throw new Error(result.error)

        const { error: activityError } = await admin.from('lead_activities').insert({
          lead_id: lead.id,
          organization_id: followup.organization_id,
          performed_by: followup.assigned_to,
          type: 'whatsapp',
          title: 'Automated WhatsApp visit reminder sent.',
          body: `Visit reminder for ${property.title} sent to ${lead.full_name}.`,
          metadata: {
            direction: 'outbound',
            automated: true,
            followup_id: followup.id,
            property_id: property.id,
            message_id: result.messageId,
            due_at: followup.due_at,
            maps_url: mapsUrl,
          },
        } as never)
        if (activityError) console.error(`Reminder sent but activity could not be logged for ${followup.id}:`, activityError)
        sent++
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Could not send visit reminder.'
        console.error(`Site visit reminder failed for ${followup.id}:`, reason)
        errors.push({ followupId: followup.id, reason })
        const { error: releaseError } = await admin.from('followups')
          .update({ reminder_sent: false } as never)
          .eq('id', followup.id)
          .eq('status', 'pending')
        if (releaseError) console.error(`Could not release reminder claim for ${followup.id}:`, releaseError)
      }
    }

    return NextResponse.json({ success: true, matched: dueVisits?.length ?? 0, sent, skipped, errors })
  } catch (error) {
    console.error('Visit reminder cron failed:', error)
    return NextResponse.json({ error: 'Could not process site visit reminders.' }, { status: 500 })
  }
}
