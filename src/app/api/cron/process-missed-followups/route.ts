import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const maxDuration = 60

type DueFollowup = {
  id: string
  organization_id: string
  lead_id: string
  assigned_to: string | null
  type: string
  due_at: string
  notes: string | null
  property_id: string | null
  lifecycle_id: string | null
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  return Object.fromEntries(parts.map(part => [part.type, part.value])) as Record<string, string>
}

function zonedDateTimeToUtc(dateKey: string, time: string, timeZone: string) {
  const [hour, minute] = time.split(':').map(Number)
  const guess = new Date(`${dateKey}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`)
  const local = zonedParts(guess, timeZone)
  const representedAsUtc = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), Number(local.hour || hour), Number(local.minute || minute))
  return new Date(guess.getTime() - (representedAsUtc - guess.getTime()))
}

function nextBusinessDayAtStart(now: Date, timeZone: string, startTime: string) {
  const local = zonedParts(now, timeZone)
  const cursor = new Date(`${local.year}-${local.month}-${local.day}T00:00:00Z`)
  do {
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    const weekday = cursor.getUTCDay()
    if (weekday !== 0 && weekday !== 6) break
  } while (true)
  const dateKey = cursor.toISOString().slice(0, 10)
  return zonedDateTimeToUtc(dateKey, startTime, timeZone)
}

function safeTimeZone(value: unknown) {
  if (typeof value !== 'string' || !value) return 'Asia/Kolkata'
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone
  } catch {
    console.warn('[missed-followups] Invalid organization timezone; using Asia/Kolkata:', value)
    return 'Asia/Kolkata'
  }
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'Cron processing is not configured.' }, { status: 503 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })

  const admin = createAdminClient() as any
  const now = new Date()
  try {
    const { data: due, error: lookupError } = await admin.from('followups')
      .select('id, organization_id, lead_id, assigned_to, type, due_at, notes, property_id, lifecycle_id')
      .eq('status', 'pending').lt('due_at', now.toISOString())
      .order('due_at', { ascending: true }).limit(200) as { data: DueFollowup[] | null; error: unknown }
    if (lookupError) throw lookupError

    let markedMissed = 0
    let rescheduled = 0
    let skipped = 0
    for (const followup of due ?? []) {
      const { data: claimed, error: claimError } = await admin.from('followups')
        .update({ status: 'missed', resolution_required: true })
        .eq('id', followup.id).eq('organization_id', followup.organization_id)
        .eq('status', 'pending').lt('due_at', now.toISOString()).select('id').maybeSingle()
      if (claimError) throw claimError
      if (!claimed) { skipped++; continue }
      markedMissed++

      const { data: organization, error: settingsError } = await admin.from('organizations')
        .select('settings').eq('id', followup.organization_id).maybeSingle() as {
          data: { settings: Record<string, any> | null } | null; error: unknown
        }
      if (settingsError) throw settingsError
      const settings = organization?.settings || {}
      const timeZone = safeTimeZone(settings.business_hours?.timezone)
      const startTime = settings.business_hours?.start || '09:00'
      const replacementDueAt = nextBusinessDayAtStart(now, timeZone, startTime).toISOString()

      const notes = [followup.notes, `Automatically rescheduled after missed follow-up (${new Date(followup.due_at).toLocaleString('en-IN', { timeZone })}).`]
        .filter(Boolean).join('\n')
      const { data: replacement, error: insertError } = await admin.from('followups').insert({
        organization_id: followup.organization_id,
        lead_id: followup.lead_id,
        assigned_to: followup.assigned_to,
        type: followup.type,
        due_at: replacementDueAt,
        notes,
        property_id: followup.property_id,
        lifecycle_id: followup.lifecycle_id,
        status: 'pending',
        resolution_required: false,
      }).select('id').single()
      if (insertError || !replacement) {
        console.error('Missed follow-up marked, but next-business-day follow-up could not be created:', { followupId: followup.id, insertError })
        // Leave the missed record flagged for review; don't silently restore an overdue action.
      } else rescheduled++

      const { error: activityError } = await admin.from('lead_activities').insert({
        organization_id: followup.organization_id,
        lead_id: followup.lead_id,
        lifecycle_id: followup.lifecycle_id,
        performed_by: followup.assigned_to,
        type: 'follow_up_set',
        title: 'Missed follow-up rescheduled',
        body: `The ${followup.type.replaceAll('_', ' ')} follow-up was missed and scheduled for ${new Date(replacementDueAt).toLocaleString('en-IN', { timeZone })}.`,
        metadata: { missed_followup_id: followup.id, replacement_followup_id: replacement?.id ?? null, due_at: replacementDueAt },
      })
      if (activityError) console.error('Could not log missed follow-up activity:', activityError)
    }

    return NextResponse.json({ success: true, checked: due?.length ?? 0, markedMissed, rescheduled, skipped })
  } catch (error) {
    console.error('Missed follow-up processor failed:', error)
    return NextResponse.json({ error: 'Could not process missed follow-ups.' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  return GET(request)
}
