import { createAdminClient } from '@/lib/supabase/admin'
import { sendAfterHoursCallQueueTemplate } from '@/services/whatsapp/whatsapp.service'
import { after } from 'next/server'

export interface BusinessHoursSettings {
  start: string
  end: string
  timezone: string
}

export interface BusinessBreak {
  start: string
  end: string
  label?: string
}

export interface OrganizationCallSettings {
  business_hours: BusinessHoursSettings
  business_days?: string[]
  breaks: BusinessBreak[]
  after_hours_action: string
  [key: string]: unknown
}

export interface EnqueueCallOptions {
  callAttempt?: number
  isPriority?: boolean
  retryChainId?: string | null
  excludedAgentIds?: string[]
  relatedFollowupId?: string | null
  assignedAgentId?: string | null
  scheduledAt?: string | Date
  notifyAfterHours?: boolean
}

export const DEFAULT_CALL_SETTINGS: OrganizationCallSettings = {
  business_hours: { start: '09:00', end: '18:00', timezone: 'Asia/Kolkata' },
  breaks: [{ start: '13:00', end: '14:00', label: 'Lunch' }],
  after_hours_action: 'text_and_queue',
}

/** Run the queue dispatcher in-process after the request; cron remains the fallback. */
function triggerQueueDispatchSoon(organizationId: string) {
  try {
    after(async () => {
      try {
        const { processCallQueue } = await import('@/services/call-queue-dispatcher.service')
        const result = await processCallQueue({ organizationId })
        console.info('[call_queue.enqueueLead] Immediate in-process dispatch completed:', { organizationId, result })
      } catch (error) {
        console.error('[call_queue.enqueueLead] Immediate in-process dispatch failed; cron remains the fallback:', error)
      }
    })
  } catch (error) {
    console.error('[call_queue.enqueueLead] Could not schedule in-process dispatch; cron remains the fallback:', error)
  }
}

interface ZonedParts { year: number; month: number; day: number; hour: number; minute: number }

function getZonedParts(date: Date, timezone: string): ZonedParts {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date)
    const value = (key: string) => Number(parts.find((part) => part.type === key)?.value)
    const result = { year: value('year'), month: value('month'), day: value('day'), hour: value('hour'), minute: value('minute') }
    if (Object.values(result).every(Number.isFinite)) return { ...result, hour: result.hour % 24 }
    console.warn('[queue.service] Invalid zoned date parts; falling back to server-local time.', { timezone, result })
  } catch (error) {
    console.warn('[queue.service] Could not format zoned date; falling back to server-local time.', { timezone, error })
  }

  const fallbackDate = Number.isFinite(date.getTime()) ? date : new Date()
  return {
    year: fallbackDate.getFullYear(),
    month: fallbackDate.getMonth() + 1,
    day: fallbackDate.getDate(),
    hour: fallbackDate.getHours(),
    minute: fallbackDate.getMinutes(),
  }
}

function localTimeToUtc(dateParts: Pick<ZonedParts, 'year' | 'month' | 'day'>, time: string, timezone: string) {
  const [hour, minute] = time.split(':').map(Number)
  const desired = Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day, hour, minute)
  let guess = desired
  for (let iteration = 0; iteration < 4; iteration++) {
    const actual = getZonedParts(new Date(guess), timezone)
    const represented = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute)
    guess += desired - represented
  }
  return new Date(guess)
}

function datePlusDays(parts: Pick<ZonedParts, 'year' | 'month' | 'day'>, days: number) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

function minuteOfDay(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return hour * 60 + minute
}

function validateSettings(settings?: Partial<OrganizationCallSettings> | null): OrganizationCallSettings {
  const businessHours = settings?.business_hours
  const timezone = businessHours?.timezone || DEFAULT_CALL_SETTINGS.business_hours.timezone
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }) } catch { return DEFAULT_CALL_SETTINGS }
  const start = businessHours?.start || DEFAULT_CALL_SETTINGS.business_hours.start
  const end = businessHours?.end || DEFAULT_CALL_SETTINGS.business_hours.end
  const breaks = Array.isArray(settings?.breaks) ? settings.breaks : DEFAULT_CALL_SETTINGS.breaks
  const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
  if (!validTime(start) || !validTime(end) || minuteOfDay(start) >= minuteOfDay(end)) return DEFAULT_CALL_SETTINGS
  return {
    ...DEFAULT_CALL_SETTINGS,
    ...settings,
    business_hours: { start, end, timezone },
    breaks: breaks.filter((item) => validTime(item.start) && validTime(item.end) && minuteOfDay(item.start) < minuteOfDay(item.end)),
    business_days: Array.isArray(settings?.business_days) ? settings.business_days.filter((day): day is string => typeof day === 'string') : undefined,
    after_hours_action: settings?.after_hours_action || 'text_and_queue',
  }
}

export async function getOrganizationCallSettings(organizationId: string, branchId?: string | null): Promise<OrganizationCallSettings> {
  const admin = createAdminClient()
  const { data } = await admin.from('organizations').select('settings').eq('id', organizationId).maybeSingle() as {
    data: { settings: OrganizationCallSettings | null } | null
  }
  const organizationSettings = data?.settings || DEFAULT_CALL_SETTINGS
  if (!branchId) return validateSettings(organizationSettings)
  const { data: branch } = await admin.from('branches').select('business_days, business_hours, break_hours')
    .eq('id', branchId).eq('organization_id', organizationId).maybeSingle() as {
      data: { business_days: string[] | null; business_hours: Record<string, unknown> | null; break_hours: Record<string, unknown> | null } | null
    }
  if (!branch) return validateSettings(organizationSettings)
  const branchHours = branch.business_hours || {}
  const branchBreak = branch.break_hours
  return validateSettings({
    ...organizationSettings,
    business_days: branch.business_days?.length ? branch.business_days : organizationSettings.business_days,
    business_hours: {
      ...organizationSettings.business_hours,
      ...(typeof branchHours.start === 'string' ? { start: branchHours.start } : {}),
      ...(typeof branchHours.end === 'string' ? { end: branchHours.end } : {}),
    },
    breaks: branchBreak && typeof branchBreak.start === 'string' && typeof branchBreak.end === 'string'
      ? [{ start: branchBreak.start, end: branchBreak.end, label: 'Branch break' }]
      : organizationSettings.breaks,
  })
}

function isBusinessDay(date: Pick<ZonedParts, 'year' | 'month' | 'day'>, settings: OrganizationCallSettings): boolean {
  if (!settings.business_days?.length) return true
  const dayName = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' })
    .format(new Date(Date.UTC(date.year, date.month - 1, date.day, 12)))
  const dayPrefix = dayName.slice(0, 3).toLowerCase()
  return settings.business_days.some((day) => {
    const normalized = String(day).trim().toLowerCase()
    return normalized === dayName.toLowerCase() || normalized.slice(0, 3) === dayPrefix
  })
}

export function isWithinBusinessHours(date: Date, inputSettings?: Partial<OrganizationCallSettings> | null): boolean {
  const settings = validateSettings(inputSettings)
  const { business_hours: hours, breaks } = settings
  const local = getZonedParts(date, hours.timezone)
  const nowMinute = local.hour * 60 + local.minute
  console.log('Checking hours:', {
    nowMinute,
    startMinute: minuteOfDay(hours.start),
    endMinute: minuteOfDay(hours.end),
  })
  if (!isBusinessDay(local, settings)) return false
  if (hours.start === '00:00' && hours.end === '23:59') return true
  if (nowMinute < minuteOfDay(hours.start) || nowMinute >= minuteOfDay(hours.end)) return false
  return !breaks.some((item) => nowMinute >= minuteOfDay(item.start) && nowMinute < minuteOfDay(item.end))
}

export function isOutsideBusinessHours(date: Date, inputSettings?: Partial<OrganizationCallSettings> | null): boolean {
  return !isWithinBusinessHours(date, inputSettings)
}

export function getNextCallWindow(now: Date, inputSettings?: Partial<OrganizationCallSettings> | null): { scheduledAt: Date; delayed: boolean } {
  const settings = validateSettings(inputSettings)
  const { business_hours: hours, breaks } = settings
  const local = getZonedParts(now, hours.timezone)
  const currentMinute = local.hour * 60 + local.minute
  const sortedBreaks = [...breaks].sort((a, b) => minuteOfDay(a.start) - minuteOfDay(b.start))

  for (let dayOffset = 0; dayOffset < 8; dayOffset++) {
    const day = datePlusDays(local, dayOffset)
    if (!isBusinessDay(day, settings)) continue
    if (dayOffset > 0) return { scheduledAt: localTimeToUtc(day, hours.start, hours.timezone), delayed: true }
    if (currentMinute < minuteOfDay(hours.start)) {
      return { scheduledAt: localTimeToUtc(day, hours.start, hours.timezone), delayed: true }
    }
    if (currentMinute >= minuteOfDay(hours.end)) continue

    const currentBreak = sortedBreaks.find((item) => currentMinute >= minuteOfDay(item.start) && currentMinute < minuteOfDay(item.end))
    if (currentBreak) {
      if (minuteOfDay(currentBreak.end) < minuteOfDay(hours.end)) {
        return { scheduledAt: localTimeToUtc(day, currentBreak.end, hours.timezone), delayed: true }
      }
      continue
    }

    const upcomingBreak = sortedBreaks.find((item) => currentMinute < minuteOfDay(item.start))
    if (!upcomingBreak || currentMinute < minuteOfDay(upcomingBreak.start)) {
      return { scheduledAt: now, delayed: false }
    }
  }
  const nextDay = datePlusDays(local, 1)
  return { scheduledAt: localTimeToUtc(nextDay, hours.start, hours.timezone), delayed: true }
}

export async function enqueueLead(
  leadId: string,
  isPriority: boolean,
  organizationId: string,
  options: EnqueueCallOptions = {}
) {
  const admin = createAdminClient()
  const { data: leadBranch } = await admin.from('leads').select('branch_id').eq('id', leadId).eq('organization_id', organizationId).maybeSingle() as { data: { branch_id: string | null } | null }
  const settings = await getOrganizationCallSettings(organizationId, leadBranch?.branch_id)
  const now = new Date()
  const nextCallWindow = getNextCallWindow(now, settings)
  const requestedSchedule = options.scheduledAt
    ? new Date(options.scheduledAt instanceof Date ? options.scheduledAt.getTime() : options.scheduledAt)
    : null
  if (requestedSchedule && Number.isNaN(requestedSchedule.getTime())) {
    throw new Error('The requested call queue time is invalid.')
  }
  const scheduledAt = requestedSchedule ?? nextCallWindow.scheduledAt
  const delayed = scheduledAt.getTime() > now.getTime()
  const afterHours = isOutsideBusinessHours(now, settings)
  const priority = isPriority ? 1 : 0
  console.log('[call_queue.enqueueLead] Enqueue request:', { leadId, organizationId, priority, isPriority })

  const { data: existing, error: existingError } = await admin.from('call_queue')
    .select('id, status, priority, scheduled_at').eq('lead_id', leadId)
    .in('status', ['pending', 'processing']).maybeSingle() as {
      data: { id: string; status: string; priority: number; scheduled_at: string } | null
      error: { code?: string; message: string } | null
    }
  if (existingError) throw existingError
  if (existing) {
    const existingUpdate: Record<string, unknown> = {}
    if (options.relatedFollowupId) existingUpdate.related_followup_id = options.relatedFollowupId
    if (options.assignedAgentId && existing.status === 'pending') existingUpdate.assigned_agent_id = options.assignedAgentId
    if (options.scheduledAt && existing.status === 'pending') existingUpdate.scheduled_at = scheduledAt.toISOString()
    if (Object.keys(existingUpdate).length) {
      const { error: followupLinkError } = await admin.from('call_queue')
        .update(existingUpdate as never)
        .eq('id', existing.id).eq('organization_id', organizationId)
      if (followupLinkError) throw followupLinkError
    }
    if (existing.status === 'pending' && priority > existing.priority) {
      const { error: priorityUpdateError } = await admin.from('call_queue').update({ priority } as never)
        .eq('id', existing.id).eq('status', 'pending')
      if (priorityUpdateError) throw priorityUpdateError
      console.log('[call_queue.enqueueLead] Promoted pending queue item:', { leadId, queueId: existing.id, priority })
    }
    const actualSchedule = existing.status === 'pending' && options.scheduledAt ? scheduledAt.toISOString() : existing.scheduled_at
    if (existing.status === 'pending' && new Date(actualSchedule).getTime() <= now.getTime()) triggerQueueDispatchSoon(organizationId)
    return { id: existing.id, scheduledAt: actualSchedule, delayed: new Date(actualSchedule) > now, alreadyQueued: true }
  }

  const { data: queued, error } = await admin.from('call_queue').insert({
    organization_id: organizationId,
    lead_id: leadId,
    priority,
    status: 'pending',
    scheduled_at: scheduledAt.toISOString(),
    attempts: options.callAttempt || 0,
    retry_chain_id: options.retryChainId || null,
    excluded_agent_ids: Array.from(new Set(options.excludedAgentIds || [])),
    related_followup_id: options.relatedFollowupId || null,
    assigned_agent_id: options.assignedAgentId || null,
    dispatch_attempts: 0,
    last_dispatch_at: null,
  } as never).select('id, scheduled_at').single() as {
    data: { id: string; scheduled_at: string } | null
    error: { code?: string; message: string } | null
  }
  if (error || !queued) {
    // A concurrent ingestion may have inserted the same lead into the open queue.
    if (error?.code === '23505') return enqueueLead(leadId, isPriority, organizationId, options)
    throw error || new Error('Could not add the lead to the call queue.')
  }
  console.log('[call_queue.enqueueLead] Queue item created:', { leadId, queueId: queued.id, priority, scheduledAt: queued.scheduled_at })
  if (new Date(queued.scheduled_at).getTime() <= now.getTime()) triggerQueueDispatchSoon(organizationId)

  if (afterHours && settings.after_hours_action === 'text_and_queue' && options.notifyAfterHours !== false) {
    const { data: lead } = await admin.from('leads').select('full_name, phone')
      .eq('id', leadId).eq('organization_id', organizationId).maybeSingle() as {
        data: { full_name: string; phone: string | null } | null
      }
    if (lead?.phone) {
      const localSchedule = getZonedParts(scheduledAt, settings.business_hours.timezone)
      const hour = localSchedule.hour
      const minute = String(localSchedule.minute).padStart(2, '0')
      const ampm = hour >= 12 ? 'PM' : 'AM'
      const displayHour = hour % 12 || 12
      const displayTime = minute === '00' ? `${displayHour} ${ampm}` : `${displayHour}:${minute} ${ampm}`
      try {
        const result = await sendAfterHoursCallQueueTemplate(lead.phone, lead.full_name, displayTime)
        if (!result.success) console.error(`After-hours WhatsApp template was not sent for lead ${leadId}:`, result.error)
      } catch (error) {
        console.error(`After-hours WhatsApp template failed for lead ${leadId}:`, error)
      }
    }
  }
  return { id: queued.id, scheduledAt: queued.scheduled_at, delayed, alreadyQueued: false }
}

export async function dequeueNext(organizationId: string) {
  const admin = createAdminClient()
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = new Date().toISOString()
    console.log('[call_queue.dequeueNext] Selecting next queue item', {
      attempt: attempt + 1,
      table: 'call_queue',
      filters: { organization_id: organizationId, status: 'pending', scheduled_at_lte: now },
      order: [
        { column: 'scheduled_at', ascending: true },
        { column: 'priority', ascending: false },
        { column: 'created_at', ascending: true },
      ],
      limit: 1,
      query: `SELECT * FROM call_queue WHERE organization_id = '${organizationId}' AND status = 'pending' AND scheduled_at <= '${now}' ORDER BY scheduled_at ASC, priority DESC, created_at ASC LIMIT 1`,
    })
    const { data: next, error } = await admin.from('call_queue').select('*')
      .eq('organization_id', organizationId).eq('status', 'pending')
      .lte('scheduled_at', now)
      .order('scheduled_at', { ascending: true })
      .order('priority', { ascending: false })
      .order('created_at', { ascending: true }).limit(1).maybeSingle() as {
        data: { id: string; organization_id: string; lead_id: string; status: string; scheduled_at: string; priority: number; attempts: number; created_at: string } | null
        error: { message: string; code?: string } | null
      }
    if (error) {
      console.error('[call_queue.dequeueNext] Selection query failed', { attempt: attempt + 1, error })
      throw error
    }
    if (!next) {
      console.log('[call_queue.dequeueNext] Query returned null; no row matched all filters', {
        organizationId,
        status: 'pending',
        scheduledAtLte: now,
        attempt: attempt + 1,
      })
      return null
    }
    console.log('[call_queue.dequeueNext] Selected queue item:', {
      lead_id: next.lead_id,
      priority: next.priority,
      scheduled_at: next.scheduled_at,
      created_at: next.created_at,
    })
    console.log('[call_queue.dequeueNext] Candidate row selected', {
      id: next.id,
      organization_id: next.organization_id,
      lead_id: next.lead_id,
      status: next.status,
      scheduled_at: next.scheduled_at,
      priority: next.priority,
    })
    const { data: claimed, error: claimError } = await admin.from('call_queue')
      .update({ status: 'processing', attempts: next.attempts + 1 } as never)
      .eq('id', next.id).eq('status', 'pending').select('*').maybeSingle() as {
        data: { id: string; organization_id: string; lead_id: string; status: string; scheduled_at: string; priority: number; attempts: number; created_at: string } | null
        error: { message: string; code?: string } | null
      }
    if (claimError) {
      console.error('[call_queue.dequeueNext] Claim update failed', { id: next.id, error: claimError })
      throw claimError
    }
    if (claimed) return claimed
    console.warn('[call_queue.dequeueNext] Candidate was not claimed; it may have been claimed by another dispatcher', {
      id: next.id,
      attempt: attempt + 1,
    })
  }
  console.warn('[call_queue.dequeueNext] No row claimed after three attempts', { organizationId })
  return null
}
