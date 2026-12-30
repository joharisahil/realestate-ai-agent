import { after, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { initiateAinvoxCall } from '@/services/ainvox.service'
import { enqueueLead } from '@/services/queue.service'
import { sendAfterHoursCallQueueTemplate } from '@/services/whatsapp/whatsapp.service'

export const maxDuration = 30

const STATUS_MAP: Record<string, string> = {
  queued: 'queued',
  initiated: 'initiated',
  ringing: 'ringing',
  answered: 'answered',
  'in-progress': 'answered',
  'in_progress': 'answered',
  completed: 'completed',
  busy: 'busy',
  'no-answer': 'no-answer',
  no_answer: 'no-answer',
  failed: 'failed',
  invalid_number: 'failed',
  'invalid-number': 'failed',
  unallocated: 'failed',
  unreachable: 'failed',
  rejected: 'failed',
  'not-found': 'failed',
  not_found: 'failed',
  canceled: 'canceled',
  cancelled: 'canceled',
  ended: 'completed',
  end: 'completed',
  hangup: 'completed',
  'hang-up': 'completed',
  disconnected: 'completed',
  terminated: 'completed',
  'call-ended': 'completed',
  call_ended: 'completed',
  timeout: 'no-answer',
  'not-answered': 'no-answer',
  not_answered: 'no-answer',
  fail: 'failed',
  error: 'failed',
}

type InboundAgent = {
  id: string
  full_name: string
  phone: string | null
  routing_priority: number
  branch_id: string | null
  is_active: boolean
  is_available: boolean
}

function getPlaybackUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const recording = value.trim()

  try {
    const url = new URL(recording, 'https://app.ainvox.com')
    if (url.hostname === 'app.ainvox.com' && url.pathname === '/api/media/file') {
      const path = url.searchParams.get('path')
      if (!path) return null
      return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(path.replace(/^\/+/, ''))}`
    }
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      if (url.origin === 'https://app.ainvox.com' && !/^https?:\/\//i.test(recording)) {
        return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(recording.replace(/^\/+/, ''))}`
      }
      return url.toString()
    }
  } catch {
    return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(recording.replace(/^\/+/, ''))}`
  }

  return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(recording.replace(/^\/+/, ''))}`
}

const OPTIONAL_CALL_TIMESTAMP_COLUMNS = [
  'ringing_at',
  'answered_at',
  'ring_timeout_seconds',
  'agent_ringing_at',
  'agent_answered_at',
  'client_ringing_at',
  'client_answered_at',
] as const

function isMissingCallTimestampColumn(error: unknown) {
  const detail = typeof error === 'object' && error !== null
    ? `${'message' in error ? String(error.message) : ''} ${'details' in error ? String(error.details) : ''} ${'code' in error ? String(error.code) : ''}`
    : String(error)
  return OPTIONAL_CALL_TIMESTAMP_COLUMNS.some((column) => detail.includes(column)) &&
    /(column|schema cache|does not exist|not found|PGRST204|42703)/i.test(detail)
}

function withoutOptionalCallTimestamps(values: Record<string, unknown>) {
  const safeValues = { ...values }
  for (const column of OPTIONAL_CALL_TIMESTAMP_COLUMNS) delete safeValues[column]
  return safeValues
}

function timelineDate(value: string | number | Date) {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : '—'
}

function markCallNotPicked(metadata: Record<string, unknown> | null, callId: string, reason: string) {
  return { ...(metadata || {}), call_not_picked: true, call_not_picked_at: new Date().toISOString(), call_not_picked_reason: reason, call_not_picked_call_id: callId }
}

function ainvoxReason(data: Record<string, unknown>) {
  const keys = [
    'hangupCause', 'hangup_cause', 'cause', 'causeText', 'cause_text', 'finalCause', 'final_cause',
    'disconnectReason', 'disconnect_reason', 'failureReason', 'failure_reason', 'reason', 'error',
    'message', 'statusText', 'status_text', 'sipCause', 'sip_cause', 'sipReason', 'sip_reason',
  ]
  const value = keys.map(key => data[key]).find(candidate => typeof candidate === 'string' && candidate.trim())
  const code = data.sipCode ?? data.sip_code ?? data.causeCode ?? data.cause_code ?? data.errorCode ?? data.error_code ?? data.code ??
    (typeof data.cause === 'number' ? data.cause : undefined)
  return [typeof value === 'string' ? value.trim() : '', code != null ? `code=${String(code)}` : ''].filter(Boolean).join(' | ')
}

function invalidClientOutcome(reason: string, rawStatus: string, causeCode: number, duration: number | null, agentAnswered: boolean, clientAnswered: boolean, leg: 'agent' | 'client' | null) {
  if (clientAnswered) return null
  const combined = `${reason} ${rawStatus}`.toLowerCase()
  const explicitClientFailure = /invalid|unallocat|unreachable|reject|failed|non.?existent|not.?found|unknown subscriber|out of service|no.?route|address incomplete/.test(combined) ||
    [404, 410, 484, 604, 480, 408, 503].includes(causeCode)
  const terminalFailedClientLeg = ['failed', 'completed', 'canceled', 'cancelled', 'ended', 'hangup', 'disconnected', 'terminated'].includes(rawStatus)
  const shortUnansweredBridge = duration !== null && duration <= 2 && !['busy', 'no-answer', 'no_answer', 'not-answered'].includes(rawStatus)
  const clientLegFailure = leg === 'client' && (explicitClientFailure || terminalFailedClientLeg || shortUnansweredBridge)
  if ((!agentAnswered && !clientLegFailure) || (!explicitClientFailure && !terminalFailedClientLeg && !shortUnansweredBridge)) return null
  const invalidNumber = /invalid|unallocat|non.?existent|not.?found|unknown subscriber|address incomplete/.test(combined) || [404, 410, 484, 604].includes(causeCode)
  return invalidNumber ? 'invalid_number' : 'client_unreachable'
}

async function updateCallWithTimestampFallback<T>(
  values: Record<string, unknown>,
  runUpdate: (updateValues: Record<string, unknown>) => PromiseLike<T>
): Promise<T> {
  const result = await runUpdate(values)
  const error = (result as { error?: unknown } | null)?.error
  if (!error || !isMissingCallTimestampColumn(error)) return result

  console.warn('[ainvox-status] Call update referenced a missing optional timestamp column; retrying without timestamps.', error)
  return runUpdate(withoutOptionalCallTimestamps(values))
}

export async function POST(request: Request) {
  console.log('🚀 Webhook Hit', request.url)
  try {
    let payload: Record<string, unknown>
    try {
      const contentType = (request.headers.get('content-type') || '').toLowerCase().split(';', 1)[0].trim()
      if (contentType === 'application/json' || contentType.endsWith('+json')) {
        const parsed: unknown = await request.json()
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return NextResponse.json({ error: 'Webhook payload must be a JSON object.' }, { status: 400 })
        }
        payload = parsed as Record<string, unknown>
      } else if (contentType === 'application/x-www-form-urlencoded' || contentType === 'multipart/form-data') {
        payload = Object.fromEntries((await request.formData()).entries())
      } else {
        return NextResponse.json({ error: 'Unsupported Content-Type.' }, { status: 400 })
      }
    } catch (parseError) {
      console.error('Ainvox status payload parsing failed:', parseError)
      return NextResponse.json({ error: 'Invalid webhook payload.' }, { status: 400 })
    }

    const data = (payload?.data && typeof payload.data === 'object' ? payload.data : payload) as Record<string, unknown>
    const uuid = data.uuid || data.callUuid || data.call_uuid || data.CallSid || data.callSid || data.call_sid
    const agentPhoneValue = data.phoneNumber || data.phone_number || data.to
    const agentPhone = typeof agentPhoneValue === 'string' ? agentPhoneValue.trim() : ''
    const phoneCandidates = Array.from(new Set([
      data.phoneNumber, data.phone_number, data.to, data.from, data.callerId, data.caller_id,
      data.clientPhone, data.client_phone, data.agentPhone, data.agent_phone,
    ].filter((value): value is string => typeof value === 'string' && Boolean(value.trim())).map(value => value.trim())))
    const payloadOrganizationId = data.organization_id || data.organizationId
    const organizationIsValid = typeof payloadOrganizationId === 'string' && /^[0-9a-f-]{36}$/i.test(payloadOrganizationId)
    const rawStatus = String(data.status || data.callStatus || data.call_status || data.event || data.eventType || data.event_type || '').trim().toLowerCase().replace(/[\s_]+/g, '-')
    const isEndSignal = /(^|[-_])(end|ended|hangup|hang-up|terminated|disconnected)($|[-_])/.test(String(data.type || data.event || data.eventType || data.event_type || '').toLowerCase())
    const providerError = ainvoxReason(data)
    const providerErrorCode = Number(data.code ?? data.errorCode ?? data.error_code ?? data.statusCode ?? data.status_code ??
      data.sipCode ?? data.sip_code ?? data.causeCode ?? data.cause_code ?? (typeof data.cause === 'number' ? data.cause : undefined))
    const isGatewayFailure = rawStatus === '502' || providerErrorCode === 502 || /502|bad gateway/i.test(providerError)
    const mappedStatus = STATUS_MAP[rawStatus]
    let status: string | undefined = isGatewayFailure ? 'failed' : mappedStatus

    const requestedLeg = String(new URL(request.url).searchParams.get('leg') || data.leg || data.callLeg || data.call_leg || '').toLowerCase()
    const leg = requestedLeg === 'agent' || requestedLeg === 'client' ? requestedLeg : null

    if (!uuid && phoneCandidates.length === 0) {
      return NextResponse.json({ error: 'A call UUID or phone number is required.' }, { status: 400 })
    }

    const admin = createAdminClient()
    type CallLog = {
      id: string; lead_id: string; organization_id: string; branch_id: string | null; agent_id: string | null; status: string
      direction: string
      agent_phone: string | null; client_phone: string | null
      duration: number | null; recording_url: string | null; followup_id: string | null; created_at: string
      notes: string | null; agent_attempts: number; client_attempts: number; agent_status: string | null
      client_status: string | null; ringing_at: string | null; answered_at: string | null
      ai_insights: Record<string, unknown> | null
      ring_timeout_seconds: number | null; agent_ringing_at: string | null; agent_answered_at: string | null
      client_ringing_at: string | null; client_answered_at: string | null
      wrap_up_status: 'pending' | 'completed' | 'skipped' | null
      wrap_up_agent_id: string | null
    }
    let callLog: CallLog | null = null
    let omitOptionalTimestamps = false
    for (let retry = 0; retry <= 3; retry++) {
      const selectFields = omitOptionalTimestamps
        ? 'id, lead_id, organization_id, branch_id, agent_id, direction, agent_phone, client_phone, status, duration, recording_url, followup_id, created_at, notes, ai_insights, agent_attempts, client_attempts, agent_status, client_status, wrap_up_status, wrap_up_agent_id'
        : 'id, lead_id, organization_id, branch_id, agent_id, direction, agent_phone, client_phone, status, duration, recording_url, followup_id, created_at, notes, ai_insights, agent_attempts, client_attempts, agent_status, client_status, ringing_at, answered_at, ring_timeout_seconds, agent_ringing_at, agent_answered_at, client_ringing_at, client_answered_at, wrap_up_status, wrap_up_agent_id'
      const findCall = async (phoneLeg: 'agent' | 'client' | null) => {
        const runLookup = async (fields: string) => {
          let query: any = admin.from('calls').select(fields)
          if (organizationIsValid) query = query.eq('organization_id', payloadOrganizationId)
          if (phoneLeg === 'agent' || phoneLeg === 'client') {
            query = query.eq('agent_phone', agentPhone).eq('direction', 'inbound').neq('status', 'completed')
          } else {
            query = query.eq('ainvox_uuid', String(uuid))
          }
          return await query.order('created_at', { ascending: false }).limit(1).maybeSingle() as {
            data: CallLog | null
            error: unknown
          }
        }
        let result = await runLookup(selectFields)
        if (result.error && !omitOptionalTimestamps && isMissingCallTimestampColumn(result.error)) {
          console.warn('[ainvox-status] Optional call timestamp column missing; retrying lookup without timestamp fields.', result.error)
          omitOptionalTimestamps = true
          result = await runLookup('id, lead_id, organization_id, branch_id, agent_id, direction, agent_phone, client_phone, status, duration, recording_url, followup_id, created_at, notes, ai_insights, agent_attempts, client_attempts, agent_status, client_status, wrap_up_status, wrap_up_agent_id')
        }
        if (result.error) throw result.error
        return result.data
      }

      if (!callLog && uuid) callLog = await findCall(null)
      if (!callLog) {
        for (const phone of phoneCandidates) {
          const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString()
          const common = () => admin.from('calls').select(selectFields).eq('direction', 'outbound')
            .gte('created_at', cutoff).in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
          if (leg !== 'client') {
            let byAgentQuery: any = common()
            if (organizationIsValid) byAgentQuery = byAgentQuery.eq('organization_id', payloadOrganizationId)
            let { data: byAgentPhone, error: byAgentPhoneError } = await byAgentQuery.eq('agent_phone', phone)
              .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: CallLog | null; error: unknown }
            if (byAgentPhoneError && !omitOptionalTimestamps && isMissingCallTimestampColumn(byAgentPhoneError)) {
              omitOptionalTimestamps = true
              byAgentPhoneError = null
              const fields = 'id, lead_id, organization_id, branch_id, agent_id, direction, agent_phone, client_phone, status, duration, recording_url, followup_id, created_at, notes, ai_insights, agent_attempts, client_attempts, agent_status, client_status, wrap_up_status, wrap_up_agent_id'
              let retryAgentQuery: any = admin.from('calls').select(fields).eq('direction', 'outbound').gte('created_at', cutoff)
              if (organizationIsValid) retryAgentQuery = retryAgentQuery.eq('organization_id', payloadOrganizationId)
              const result = await retryAgentQuery
                .in('status', ['initiated', 'ringing', 'answered', 'in-progress']).eq('agent_phone', phone)
                .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: CallLog | null; error: unknown }
              byAgentPhone = result.data
              byAgentPhoneError = result.error
            }
            if (byAgentPhoneError) throw byAgentPhoneError
            if (byAgentPhone) { callLog = byAgentPhone; break }
          }
          const outboundFields = omitOptionalTimestamps
            ? 'id, lead_id, organization_id, branch_id, agent_id, direction, agent_phone, client_phone, status, duration, recording_url, followup_id, created_at, notes, ai_insights, agent_attempts, client_attempts, agent_status, client_status, wrap_up_status, wrap_up_agent_id'
            : selectFields
          if (leg === 'agent') {
            let profileQuery: any = admin.from('profiles').select('id').eq('phone', phone)
            if (organizationIsValid) profileQuery = profileQuery.eq('organization_id', payloadOrganizationId)
            const { data: profilesByPhone, error: profilesByPhoneError } = await profileQuery as {
              data: Array<{ id: string }> | null; error: unknown
            }
            if (profilesByPhoneError) throw profilesByPhoneError
            const matchingAgentIds = (profilesByPhone || []).map(profile => profile.id)
            if (matchingAgentIds.length) {
              let byAgentIdQuery: any = admin.from('calls').select(outboundFields).eq('direction', 'outbound')
                .gte('created_at', cutoff).in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
                .in('agent_id', matchingAgentIds)
              if (organizationIsValid) byAgentIdQuery = byAgentIdQuery.eq('organization_id', payloadOrganizationId)
              const { data: byAgentId, error: byAgentIdError } = await byAgentIdQuery
                .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: CallLog | null; error: unknown }
              if (byAgentIdError) throw byAgentIdError
              if (byAgentId) { callLog = byAgentId; break }
            }
          }
          let clientPhoneQuery: any = admin.from('calls').select(outboundFields)
            .eq('direction', 'outbound').gte('created_at', cutoff).in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
          if (organizationIsValid) clientPhoneQuery = clientPhoneQuery.eq('organization_id', payloadOrganizationId)
          let { data: byClientPhone, error: byClientPhoneError } = await clientPhoneQuery.eq('client_phone', phone)
            .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: CallLog | null; error: unknown }
          if (byClientPhoneError && !omitOptionalTimestamps && isMissingCallTimestampColumn(byClientPhoneError)) {
            omitOptionalTimestamps = true
            const fields = 'id, lead_id, organization_id, branch_id, agent_id, direction, agent_phone, client_phone, status, duration, recording_url, followup_id, created_at, notes, ai_insights, agent_attempts, client_attempts, agent_status, client_status, wrap_up_status, wrap_up_agent_id'
            let retryClientQuery: any = admin.from('calls').select(fields).eq('direction', 'outbound').gte('created_at', cutoff)
            if (organizationIsValid) retryClientQuery = retryClientQuery.eq('organization_id', payloadOrganizationId)
            const result = await retryClientQuery
              .in('status', ['initiated', 'ringing', 'answered', 'in-progress']).eq('client_phone', phone)
              .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: CallLog | null; error: unknown }
            byClientPhone = result.data
            byClientPhoneError = result.error
          }
          if (byClientPhoneError) throw byClientPhoneError
          if (byClientPhone) { callLog = byClientPhone; break }
          let leadPhoneQuery: any = admin.from('leads').select('id').eq('phone', phone)
          if (organizationIsValid) leadPhoneQuery = leadPhoneQuery.eq('organization_id', payloadOrganizationId)
          const { data: leadsByPhone, error: leadsByPhoneError } = await leadPhoneQuery
            .limit(25) as { data: Array<{ id: string }> | null; error: unknown }
          if (leadsByPhoneError) throw leadsByPhoneError
          const leadIds = (leadsByPhone || []).map(lead => lead.id)
          if (leadIds.length) {
            let byLeadQuery: any = admin.from('calls').select(outboundFields)
              .in('lead_id', leadIds).eq('direction', 'outbound').gte('created_at', cutoff)
            if (organizationIsValid) byLeadQuery = byLeadQuery.eq('organization_id', payloadOrganizationId)
            const { data: byLeadPhone, error: byLeadPhoneError } = await byLeadQuery
              .in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
              .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: CallLog | null; error: unknown }
            if (byLeadPhoneError) throw byLeadPhoneError
            if (byLeadPhone) { callLog = byLeadPhone; break }
          }
        }
        if (callLog) console.info('[ainvox-status] Matched outbound call by phone fallback.', { callId: callLog.id })
      }
      // Prefer the outbound phone/agent match above; only then preserve the
      // inbound bridge lookup by the agent phone carried in Ainvox payloads.
      if (!callLog && leg && agentPhone) {
        callLog = await findCall(leg)
        if (callLog) console.info('[ainvox-status] Matched inbound call by agent phone.', { agentPhone, callId: callLog.id })
      }
      if (callLog || retry === 3) break
      console.warn(`[ainvox-status] Call row not found by UUID or inbound agent phone; retrying in 2s (${retry + 1}/3).`, { uuid, agentPhone, leg })
      await new Promise(resolve => setTimeout(resolve, 2_000))
    }

    if (!callLog) {
      console.error('Ainvox status call row was still missing after 3 retries:', { uuid, agentPhone, leg })
      return NextResponse.json({ success: true, ignored: 'Call log not found.' }, { status: 200 })
    }

    if (uuid) {
      const { error: uuidUpdateError } = await admin.from('calls').update({ ainvox_uuid: String(uuid) } as never)
        .eq('id', callLog.id).eq('organization_id', callLog.organization_id)
      if (uuidUpdateError) console.warn('[ainvox-status] Could not update call with latest provider UUID:', uuidUpdateError)
    }

    if (!status && (isEndSignal || data.duration != null || providerError || data.endedAt || data.ended_at || data.hangupTime || data.hangup_time)) {
      status = providerErrorCode === 502 || /failed|error|invalid|unreachable|reject/i.test(providerError) ? 'failed' : 'completed'
    }
    if (!status) {
      const bothLegsAnswered = Boolean(callLog.agent_answered_at) && Boolean(callLog.client_answered_at)
      if (bothLegsAnswered) status = 'completed'
    }
    if (!status) {
      console.info('[ainvox-status] Acknowledging webhook with no recognizable status and no terminal signal.', { callId: callLog.id, leg })
      return NextResponse.json({ success: true, ignored: 'No actionable status was present.' })
    }

    const durationValue = data.duration ?? data.callDuration ?? data.call_duration
    const parsedDuration = durationValue == null ? null : Number.parseInt(String(durationValue), 10)
    const eventTimeValue = data.timestamp || data.eventTimestamp || data.event_timestamp || data.created_at
    const parsedEventTime = typeof eventTimeValue === 'string' || typeof eventTimeValue === 'number'
      ? new Date(eventTimeValue).getTime()
      : null
    const eventAt = parsedEventTime !== null && Number.isFinite(parsedEventTime)
      ? new Date(parsedEventTime).toISOString()
      : new Date().toISOString()
    const previousRingingAt = leg === 'agent' ? callLog.agent_ringing_at : leg === 'client' ? callLog.client_ringing_at : callLog.ringing_at
    const previousAnsweredAt = leg === 'agent'
      ? callLog.agent_answered_at
      : leg === 'client'
        ? callLog.client_answered_at
        : callLog.answered_at
    const previousLegState = leg === 'agent' ? callLog.agent_status : leg === 'client' ? callLog.client_status : callLog.status
    const callWasAnswered = Boolean(previousAnsweredAt) || ['answered', 'in-progress', 'in_progress'].includes(String(previousLegState || '').toLowerCase())
    const ringingAt = status === 'ringing' ? (previousRingingAt || eventAt) : previousRingingAt
    const answeredAt = status === 'answered' ? (previousAnsweredAt || eventAt) : previousAnsweredAt
    const effectiveStatus = status === 'completed' && !callWasAnswered ? 'no-answer' : status
    const answeredTimeMs = answeredAt ? new Date(answeredAt).getTime() : null
    const ringingTimeMs = ringingAt ? new Date(ringingAt).getTime() : null
    const connectedRingSeconds = ringingTimeMs !== null && answeredTimeMs !== null && answeredTimeMs >= ringingTimeMs
      ? Math.floor((answeredTimeMs - ringingTimeMs) / 1000)
      : null
    const unansweredEndMs = ['completed', 'no-answer', 'busy', 'failed'].includes(effectiveStatus) ? parsedEventTime ?? Date.now() : null
    const unansweredRingSeconds = ringingTimeMs !== null && answeredTimeMs === null && unansweredEndMs !== null && unansweredEndMs >= ringingTimeMs
      ? Math.floor((unansweredEndMs - ringingTimeMs) / 1000)
      : null
    const ringTimeoutSeconds = connectedRingSeconds ?? unansweredRingSeconds ?? callLog.ring_timeout_seconds
    const eventStatus = effectiveStatus
    const incomingRecordingUrl = getPlaybackUrl(data.recordingUrl || data.recording_url || data.recordingPath || data.recording_path || data.recording)
    const recordingUrl = incomingRecordingUrl || callLog.recording_url
    const duration = parsedDuration !== null && Number.isFinite(parsedDuration) ? parsedDuration : callLog.duration
    const agentAnswered = Boolean(callLog.agent_answered_at) || ['answered', 'in-progress', 'in_progress'].includes(String(callLog.agent_status || '').toLowerCase()) || callLog.status === 'answered' || callLog.status === 'in-progress'
    const clientAnswered = Boolean(callLog.client_answered_at) || ['answered', 'in-progress', 'in_progress', 'completed'].includes(String(callLog.client_status || '').toLowerCase())
    const invalidStatusForDetection = rawStatus || (isEndSignal ? 'completed' : '')
    const invalidOutcome = callLog.direction === 'outbound'
      ? invalidClientOutcome(providerError || invalidStatusForDetection, invalidStatusForDetection, providerErrorCode, duration, agentAnswered, clientAnswered, leg)
      : null
    const terminalStatuses = new Set(['completed', 'failed', 'busy', 'no-answer', 'canceled'])
    const legStatusColumn = leg === 'agent' ? 'agent_status' : leg === 'client' ? 'client_status' : null
    const previousLegStatus = leg === 'agent' ? callLog.agent_status : leg === 'client' ? callLog.client_status : null
    const alreadyInvalidClientCall = ['invalid_number', 'client_unreachable'].includes(String(callLog.ai_insights?.outcome || '')) && callLog.status === 'failed'
    if (alreadyInvalidClientCall) return NextResponse.json({ success: true, ignored: 'Invalid client failure already recorded.' })
    if (!invalidOutcome && (leg ? Boolean(previousLegStatus && terminalStatuses.has(previousLegStatus)) : terminalStatuses.has(callLog.status))) {
      return NextResponse.json({ success: true, ignored: 'Call leg already has a terminal status.' })
    }

    const attemptColumn = leg === 'agent' ? 'agent_attempts' : leg === 'client' ? 'client_attempts' : null
    const explicitMissedStatus = effectiveStatus === 'no-answer' || effectiveStatus === 'busy'
    const failureReason = Boolean(leg && explicitMissedStatus)
    const retryEligible = failureReason && !callWasAnswered && (leg !== 'client' || callLog.direction === 'outbound')
    const currentAttempts = invalidOutcome
      ? callLog.client_attempts
      : leg === 'agent' ? callLog.agent_attempts : leg === 'client' ? callLog.client_attempts : 0
    let update: Record<string, unknown> = { status: effectiveStatus }

    if (invalidOutcome) {
      const { data: failedLead } = await admin.from('leads').select('full_name, phone')
        .eq('id', callLog.lead_id).eq('organization_id', callLog.organization_id).maybeSingle() as {
          data: { full_name: string; phone: string | null } | null
        }
      const { data: failedAgent } = callLog.agent_id ? await admin.from('profiles').select('full_name')
        .eq('id', callLog.agent_id).eq('organization_id', callLog.organization_id).maybeSingle() as { data: { full_name: string } | null } : { data: null }
      const clientPhone = failedLead?.phone || String(data.clientPhone || data.client_phone || data.callerId || data.caller_id || '') || 'number unavailable'
      const agentName = failedAgent?.full_name || 'Agent'
      const clientName = failedLead?.full_name || 'Client'
      const ainvoxRawReason = providerError || rawStatus || 'Client leg failed to connect'
      const updatedInsights = { ...(callLog.ai_insights || {}), outcome: invalidOutcome, ainvox_reason: ainvoxRawReason, ainvox_status: rawStatus, client_leg_status: status }
      update = {
        ...update,
        status: 'failed',
        client_status: 'failed',
        client_attempts: currentAttempts + 1,
        duration,
        ai_insights: updatedInsights,
        notes: `${callLog.notes || ''} | outcome=${invalidOutcome}; ainvox_reason=${ainvoxRawReason}`,
        wrap_up_status: 'pending',
        ...(callLog.agent_id && callLog.wrap_up_agent_id == null ? { wrap_up_agent_id: callLog.agent_id } : {}),
        ...(answeredAt ? { answered_at: answeredAt } : {}),
      }
      let invalidUpdateQuery: any = admin.from('calls').update(update as never)
        .eq('id', callLog.id).eq('organization_id', callLog.organization_id)
        .eq('client_attempts', currentAttempts)
      invalidUpdateQuery = callLog.client_status === null
        ? invalidUpdateQuery.is('client_status', null)
        : invalidUpdateQuery.eq('client_status', callLog.client_status)
      const { data: invalidUpdateClaim, error: invalidCallUpdateError } = await invalidUpdateQuery.select('id').maybeSingle() as {
        data: { id: string } | null
        error: unknown
      }
      if (invalidCallUpdateError) throw invalidCallUpdateError
      if (!invalidUpdateClaim) return NextResponse.json({ success: true, ignored: 'Invalid client failure already recorded.' })

      const invalidTitle = 'Call Failed — Invalid / Unreachable Client Number'
      const invalidBody = `Outbound bridge answered by agent ${agentName}, but client ${clientPhone} could not be connected (Reason: ${ainvoxRawReason}). Action: number edit needed.`
      const { data: existingInvalidActivity } = await admin.from('lead_activities').select('id')
        .eq('lead_id', callLog.lead_id).eq('organization_id', callLog.organization_id)
        .eq('title', invalidTitle).eq('metadata->>call_id', callLog.id).maybeSingle() as { data: { id: string } | null }
      const invalidActivity = {
        lead_id: callLog.lead_id, organization_id: callLog.organization_id, performed_by: callLog.agent_id,
        type: 'call', title: invalidTitle, body: invalidBody,
        metadata: { call_id: callLog.id, outcome: invalidOutcome, ainvox_reason: ainvoxRawReason, agent_id: callLog.agent_id, client_phone: clientPhone },
      }
      const { error: invalidActivityError } = existingInvalidActivity
        ? await admin.from('lead_activities').update(invalidActivity as never).eq('id', existingInvalidActivity.id)
        : await admin.from('lead_activities').insert(invalidActivity as never)
      if (invalidActivityError) throw invalidActivityError

      return NextResponse.json({ success: true, outcome: invalidOutcome, terminal: true, retryScheduled: false })
    }

    // Wrap-up assignment: always set both status and agent id when the call completes.
    if (effectiveStatus === 'completed') {
      // Keep completed/skipped rows unchanged; a new row may already contain
      // the schema default ('pending') before any status webhook arrives.
      update.wrap_up_status = callLog.wrap_up_status ?? 'pending'
      if (callLog.wrap_up_agent_id == null) {
        let wrapAgentId = callLog.agent_id
        if (!wrapAgentId) {
          const { data: leadRow } = await admin
            .from('leads')
            .select('assigned_to')
            .eq('id', callLog.lead_id)
            .eq('organization_id', callLog.organization_id)
            .maybeSingle() as { data: { assigned_to: string | null } | null }
          wrapAgentId = leadRow?.assigned_to ?? null
        }
        if (wrapAgentId) update.wrap_up_agent_id = wrapAgentId
      }
      update.notes = `${callLog.notes || ''} | outcome=completed`
    }

    if (leg === 'agent') update.agent_status = eventStatus
    else if (leg === 'client') update.client_status = eventStatus
    if (parsedDuration !== null && Number.isFinite(parsedDuration)) update.duration = parsedDuration
    if (incomingRecordingUrl) update.recording_url = incomingRecordingUrl
    if (status === 'ringing' && ringingAt) {
      update.ringing_at = ringingAt
      if (leg === 'agent') update.agent_ringing_at = ringingAt
      if (leg === 'client') update.client_ringing_at = ringingAt
    }
    if (status === 'answered' && answeredAt) {
      update.answered_at = answeredAt
      if (leg === 'agent') update.agent_answered_at = answeredAt
      if (leg === 'client') update.client_answered_at = answeredAt
    }
    if (ringTimeoutSeconds !== null) update.ring_timeout_seconds = ringTimeoutSeconds
    if (omitOptionalTimestamps) {
      console.warn('[ainvox-status] Saving call status without optional timestamp fields because the database columns are unavailable.')
      update = withoutOptionalCallTimestamps(update)
    }

    if (callLog.direction === 'inbound' && leg === 'agent' && failureReason && retryEligible) {
      const { data: inboundLead, error: inboundLeadError } = await admin.from('leads')
        .select('id, organization_id, branch_id, assigned_to, full_name, phone, source, metadata')
        .eq('id', callLog.lead_id).eq('organization_id', callLog.organization_id).maybeSingle() as {
          data: { id: string; organization_id: string; branch_id: string | null; assigned_to: string | null; full_name: string; phone: string | null; source: string; metadata: Record<string, unknown> | null } | null
          error: unknown
        }
      if (inboundLeadError) throw inboundLeadError
      if (!inboundLead) return NextResponse.json({ success: true, ignored: 'Inbound lead not found.' })
      const isNewCaller = callLog.notes?.includes('Inbound new caller') === true
      const alreadyEscalated = callLog.notes?.includes('escalated to another branch') === true
      const inboundOutcome = isNewCaller ? (alreadyEscalated ? 'agent_no_answer_branch_exhausted' : 'inbound_branch_escalation_pending') : 'agent_no_answer_existing_lead'
      const { error: missedCallError } = await admin.from('calls').update({
        status: 'no-answer', agent_status: 'no-answer', agent_attempts: (callLog.agent_attempts || 0) + 1,
        notes: `${callLog.notes || ''} | outcome=${inboundOutcome}`,
        ...(ringTimeoutSeconds !== null ? { ring_timeout_seconds: ringTimeoutSeconds } : {}),
        ...(ringingAt ? { ringing_at: ringingAt, agent_ringing_at: ringingAt } : {}),
      } as never).eq('id', callLog.id).eq('status', callLog.status)
      if (missedCallError) throw missedCallError

      if (isNewCaller && !alreadyEscalated) {
        const { data: otherBranches, error: otherBranchesError } = await admin.from('branches')
          .select('id, name').eq('organization_id', callLog.organization_id).eq('is_active', true)
          .neq('id', inboundLead.branch_id || '00000000-0000-0000-0000-000000000000') as {
            data: Array<{ id: string; name: string }> | null; error: unknown
          }
        if (otherBranchesError) throw otherBranchesError
        let escalatedAgent: InboundAgent | null = null
        let escalatedBranch: { id: string; name: string } | null = null
        for (const branch of otherBranches || []) {
          const { data: busyRows, error: busyRowsError } = await admin.from('calls').select('agent_id')
            .eq('organization_id', callLog.organization_id).eq('branch_id', branch.id)
            .in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
            .gt('created_at', new Date(Date.now() - 30 * 60 * 1000).toISOString()).not('agent_id', 'is', null) as {
              data: Array<{ agent_id: string | null }> | null; error: unknown
            }
          if (busyRowsError) throw busyRowsError
          const busyIds = new Set((busyRows || []).map(row => row.agent_id).filter((id): id is string => Boolean(id)))
          const { data: candidates, error: candidateError } = await admin.from('profiles')
            .select('id, full_name, phone, routing_priority, branch_id, is_active, is_available')
            .eq('organization_id', callLog.organization_id).eq('branch_id', branch.id)
            .eq('is_active', true).eq('is_available', true).not('phone', 'is', null)
            .order('routing_priority', { ascending: true }) as { data: InboundAgent[] | null; error: unknown }
          if (candidateError) throw candidateError
          const candidate = (candidates || []).find(item => !busyIds.has(item.id))
          if (candidate) { escalatedAgent = candidate; escalatedBranch = branch; break }
        }

        if (escalatedAgent && escalatedBranch && inboundLead.phone) {
          try {
            const { uuid: escalationUuid } = await initiateAinvoxCall(escalatedAgent.phone!, 'agent', inboundLead.id, escalatedAgent.id)
            const { data: escalationCall, error: escalationInsertError } = await admin.from('calls').insert({
              organization_id: callLog.organization_id, branch_id: escalatedBranch.id, lead_id: inboundLead.id,
              agent_id: escalatedAgent.id, direction: 'inbound', status: 'initiated', ainvox_uuid: escalationUuid,
              agent_status: 'initiated', client_phone: inboundLead.phone,
              notes: `Inbound new caller; default branch had no answer; escalated to another branch (${escalatedBranch.name}).`,
            } as never).select('id').single() as { data: { id: string } | null; error: unknown }
            if (escalationInsertError || !escalationCall) throw escalationInsertError || new Error('Could not save escalated call.')
            const { error: escalationActivityError } = await admin.from('lead_activities').insert({
              lead_id: inboundLead.id, organization_id: callLog.organization_id, performed_by: escalatedAgent.id,
              type: 'call', title: 'Call Not Connected — Agent No Answer (Escalated to Other Branch)',
              body: `No answer in default branch. Escalated to ${escalatedBranch.name}. ${escalatedAgent.full_name} is being called.`,
              metadata: { call_id: callLog.id, escalation_call_id: escalationCall.id, outcome: 'inbound_branch_escalated', branch_id: escalatedBranch.id, agent_id: escalatedAgent.id, ring_timeout_seconds: ringTimeoutSeconds },
            } as never)
            if (escalationActivityError) console.error('[ainvox-status] Could not log inbound branch escalation:', escalationActivityError)
            return NextResponse.json({ success: true, escalated: true, branchId: escalatedBranch.id, agentId: escalatedAgent.id })
          } catch (escalationError) {
            console.error('[ainvox-status] Cross-branch inbound escalation failed; handling as exhausted:', escalationError)
          }
        }
      }

      const exhausted = isNewCaller
      const outcome = exhausted ? 'agent_no_answer_branch_exhausted' : 'agent_no_answer_existing_lead'
      const { error: flagError } = await admin.from('leads').update({ metadata: markCallNotPicked(inboundLead.metadata, callLog.id, outcome) } as never)
        .eq('id', inboundLead.id).eq('organization_id', callLog.organization_id)
      if (flagError) console.error('[ainvox-status] Could not set Call Not Picked flag:', flagError)

      let notificationIds = exhausted ? [] : (callLog.agent_id ? [callLog.agent_id] : [])
      let callbackAgentId = callLog.agent_id
      let callbackAgentName = 'assigned agent'
      if (exhausted) {
        let adminsQuery = admin.from('profiles').select('id, full_name')
          .eq('organization_id', callLog.organization_id)
        adminsQuery = inboundLead.branch_id
          ? adminsQuery.eq('branch_id', inboundLead.branch_id)
          : adminsQuery.is('branch_id', null)
        const { data: admins } = await adminsQuery
          .in('role', ['admin', 'sales_manager']).eq('is_active', true).order('routing_priority', { ascending: true }) as {
            data: Array<{ id: string; full_name: string }> | null
          }
        notificationIds = (admins || []).map(item => item.id)
        if (!notificationIds.length) {
          const { data: superadmins } = await admin.from('profiles').select('id, full_name')
            .eq('organization_id', callLog.organization_id).eq('role', 'superadmin').eq('is_active', true).limit(1) as {
              data: Array<{ id: string; full_name: string }> | null
            }
          notificationIds = (superadmins || []).map(item => item.id)
        }
        if (notificationIds[0]) callbackAgentId = notificationIds[0]
        const { data: callbackProfile } = callbackAgentId ? await admin.from('profiles').select('full_name')
          .eq('id', callbackAgentId).maybeSingle() as { data: { full_name: string } | null } : { data: null }
        callbackAgentName = callbackProfile?.full_name || 'default-branch admin'
      } else if (callbackAgentId) {
        const { data: callbackProfile } = await admin.from('profiles').select('full_name').eq('id', callbackAgentId).maybeSingle() as { data: { full_name: string } | null }
        callbackAgentName = callbackProfile?.full_name || 'assigned agent'
      }

      const leadName = inboundLead.full_name || 'Client'
      const outcomeTitle = exhausted
        ? 'Call Not Connected — No Agent Available (Admin Notified)'
        : 'Call Not Connected — Agent No Answer'
      const outcomeBody = exhausted
        ? `No agent answered in any branch. Default-branch admin ${callbackAgentName} notified. Lead flagged Call Not Picked.`
        : `Bridge call to agent ${callbackAgentName} was not answered within ${ringTimeoutSeconds ?? 30}s. Client ${leadName} was not connected. Action: Marked missed, Call Back follow-up created, no reassignment.`
      const { error: outcomeActivityError } = await admin.from('lead_activities').insert({
        lead_id: inboundLead.id, organization_id: callLog.organization_id, performed_by: callbackAgentId,
        type: 'call', title: outcomeTitle, body: outcomeBody,
        metadata: { call_id: callLog.id, outcome, attempts: (callLog.agent_attempts || 0) + 1, ring_timeout_seconds: ringTimeoutSeconds },
      } as never)
      if (outcomeActivityError) throw outcomeActivityError

      const callbackAt = new Date(Date.now() + (exhausted ? 5 : 5) * 60 * 1000).toISOString()
      const { error: callbackError } = await admin.from('followups').insert({
        organization_id: callLog.organization_id, branch_id: inboundLead.branch_id, lead_id: inboundLead.id,
        assigned_to: callbackAgentId, type: 'call', status: 'pending', due_at: callbackAt, lifecycle_id: null,
        notes: exhausted ? `Call Back: caller ${inboundLead.phone || 'number unavailable'} was not reached after branch routing.` : `Call Back: inbound client call was not answered by ${callbackAgentName}; assigned to this agent only.`,
      } as never)
      if (callbackError) console.error('[ainvox-status] Could not create inbound Call Back follow-up:', callbackError)

      if (notificationIds.length) {
        const { error: notificationError } = await admin.from('notifications').insert(notificationIds.map(userId => ({
          organization_id: callLog.organization_id, user_id: userId, type: 'call_missed', title: exhausted ? 'Inbound call needs admin attention' : 'Inbound call not picked',
          body: `${leadName} (${inboundLead.phone || 'unknown number'}) called at ${timelineDate(eventAt)}. ${outcomeTitle}.`,
          read: false, data: { lead_id: inboundLead.id, call_id: callLog.id, outcome },
        })) as never)
        if (notificationError) console.error('[ainvox-status] Could not notify inbound call recipients:', notificationError)
      }
      if (exhausted && inboundLead.phone) {
        const { data: org } = await admin.from('organizations').select('settings').eq('id', callLog.organization_id).maybeSingle() as { data: { settings: Record<string, unknown> | null } | null }
        const orgSettings = org?.settings || {}
        const hasInboundActivity = false
        void hasInboundActivity
        await sendAfterHoursCallQueueTemplate(inboundLead.phone, leadName, 'as soon as an agent is available')
        void orgSettings
      }
      return NextResponse.json({ success: true, outcome })
    }

    if (status === 'failed') {
      update.status = 'failed'
      update.notes = `${callLog.notes || ''} | outcome=call_failed`
      if (legStatusColumn) update[legStatusColumn] = 'failed'
      const { error: systemStatusError } = await updateCallWithTimestampFallback(update, (values) =>
        admin.from('calls').update(values as never).eq('id', callLog.id)
      ) as { error: unknown }
      if (systemStatusError) throw systemStatusError
      const { error: systemActivityError } = await admin.from('lead_activities').insert({
        lead_id: callLog.lead_id,
        organization_id: callLog.organization_id,
        performed_by: callLog.agent_id,
        type: 'call',
        title: 'Call Failed — Busy / Invalid Number',
        body: `${providerError || 'Ainvox reported a provider or system failure.'} No automatic retry was started.${ringTimeoutSeconds !== null ? ` Ring time: ${ringTimeoutSeconds}s.` : ''}`,
        metadata: { call_id: callLog.id, leg, outcome: 'call_failed', reason: isGatewayFailure ? 'ainvox_502' : 'provider_failure', error_code: providerErrorCode || null, ring_timeout_seconds: ringTimeoutSeconds },
      } as never)
      if (systemActivityError) throw systemActivityError
      return NextResponse.json({ success: true, systemError: true, retryScheduled: false })
    }

    if (failureReason && retryEligible && leg && attemptColumn) {
      const nextAttemptNumber = currentAttempts + 1
      const canRetry = nextAttemptNumber < 3
      if (canRetry) {
        update[attemptColumn] = currentAttempts + 1
        const clientOutcome = eventStatus === 'busy' ? 'client_busy' : 'client_no_answer'
        update.notes = `${callLog.notes || ''} | outcome=${leg === 'client' ? clientOutcome : 'agent_no_answer'}; attempt=${nextAttemptNumber}`
        const { data: retryClaim, error: updateError } = await updateCallWithTimestampFallback(update, (values) => {
          let retryUpdate: any = admin.from('calls').update(values as never).eq('id', callLog.id).eq(attemptColumn, currentAttempts)
          retryUpdate = previousLegStatus === null
            ? retryUpdate.is(legStatusColumn, null)
            : retryUpdate.eq(legStatusColumn, previousLegStatus)
          return retryUpdate.select('id').maybeSingle()
        }) as { data: { id: string } | null; error: unknown }
        if (updateError) throw updateError
        if (!retryClaim) return NextResponse.json({ success: true, ignored: 'Retry already claimed.' })

        if (leg === 'agent' && callLog.direction === 'outbound') {
          const { data: missedLead } = await admin.from('leads').select('metadata')
            .eq('id', callLog.lead_id).eq('organization_id', callLog.organization_id).maybeSingle() as {
              data: { metadata: Record<string, unknown> | null } | null
            }
          const { error: flagError } = await admin.from('leads').update({
            metadata: markCallNotPicked(missedLead?.metadata ?? null, callLog.id, 'agent_no_answer_outbound'),
          } as never).eq('id', callLog.lead_id).eq('organization_id', callLog.organization_id)
          if (flagError) console.error('[ainvox-status] Could not set Call Not Picked flag for outbound agent no-answer:', flagError)
        }

        const { data: outboundLead } = await admin.from('leads').select('full_name').eq('id', callLog.lead_id).maybeSingle() as { data: { full_name: string } | null }
        const { data: outboundAgent } = callLog.agent_id ? await admin.from('profiles').select('full_name').eq('id', callLog.agent_id).maybeSingle() as { data: { full_name: string } | null } : { data: null }
        const nextRetryAt = new Date(Date.now() + 15 * 60 * 1000)
        const timelineTitle = eventStatus === 'busy'
          ? 'Call Failed — Busy / Invalid Number'
          : leg === 'client' ? 'Call Not Connected — Client No Answer' : `Call Not Connected — ${leg === 'agent' ? 'Agent' : 'Client'} No Answer`
        const timelineBody = eventStatus === 'busy'
          ? `Agent ${outboundAgent?.full_name || 'Agent'} could not connect with ${outboundLead?.full_name || 'Client'} because the line was busy or the number was invalid (attempt ${nextAttemptNumber}).`
          : leg === 'client'
          ? `Agent ${outboundAgent?.full_name || 'Agent'} called ${outboundLead?.full_name || 'Client'} — no answer after ${ringTimeoutSeconds ?? 30}s (attempt ${nextAttemptNumber}). Action: retry at ${timelineDate(nextRetryAt)}.`
          : `Call leg ${leg} was not answered after ${ringTimeoutSeconds ?? 30}s (attempt ${nextAttemptNumber}). A retry is being prepared.`
        await admin.from('lead_activities').insert({
          lead_id: callLog.lead_id,
          organization_id: callLog.organization_id,
          performed_by: callLog.agent_id,
          type: 'call',
          title: timelineTitle,
          body: timelineBody,
          metadata: { call_id: callLog.id, leg, outcome: leg === 'client' ? clientOutcome : 'agent_no_answer', status: eventStatus, ringing_at: ringingAt, answered_at: answeredAt, ring_timeout_seconds: ringTimeoutSeconds, retry: nextAttemptNumber, next_retry_at: nextRetryAt.toISOString() },
        } as never)

        after(async () => {
          await new Promise(resolve => setTimeout(resolve, 5_000))
          try {
            const { data: lead, error: leadError } = await admin.from('leads')
              .select('id, organization_id, phone')
              .eq('id', callLog.lead_id).maybeSingle() as { data: { id: string; organization_id: string; phone: string | null } | null; error: unknown }
            if (leadError) throw leadError
            if (!lead) throw new Error('Lead for retry call was not found.')

            if (leg === 'agent') {
              const rootCallId = callLog.notes?.match(/routing chain ([0-9a-f-]+)/i)?.[1] || callLog.id
              const { data: chainCalls, error: chainError } = await admin.from('calls')
                .select('id, agent_id, notes').eq('lead_id', lead.id)
                .not('agent_id', 'is', null) as { data: Array<{ id: string; agent_id: string | null; notes: string | null }> | null; error: unknown }
              if (chainError) throw chainError
              const excludedAgentIds = (chainCalls || [])
                .filter((call) => call.id === rootCallId || call.notes?.includes(`routing chain ${rootCallId}`))
                .map((call) => call.agent_id)
                .filter((id): id is string => Boolean(id))
              const queued = await enqueueLead(
                lead.id,
                /queue priority 1(?:\.|;|$)/i.test(callLog.notes || ''),
                lead.organization_id,
                {
                  callAttempt: currentAttempts + 1,
                  retryChainId: rootCallId,
                  excludedAgentIds,
                  notifyAfterHours: false,
                }
              )
              console.info(`Ainvox agent retry for lead ${lead.id} queued for ${queued.scheduledAt}.`)
              return
            }
            const targetPhone = lead.phone
            if (!targetPhone) throw new Error(`No phone number is available for the ${leg} retry.`)
            const rootCallId = callLog.notes?.match(/routing chain ([0-9a-f-]+)/i)?.[1] || callLog.id
            const queued = await enqueueLead(lead.id, /queue priority 1(?:\.|;|$)/i.test(callLog.notes || ''), lead.organization_id, {
              callAttempt: nextAttemptNumber,
              retryChainId: rootCallId,
              assignedAgentId: callLog.agent_id,
              scheduledAt: nextRetryAt,
              notifyAfterHours: true,
            })
            console.info(`[ainvox-status] Client no-answer retry queued for ${queued.scheduledAt}.`, { leadId: lead.id, retryChainId: rootCallId, attempt: nextAttemptNumber })
          } catch (retryError) {
            console.error(`Ainvox ${leg} retry failed for call ${callLog.id}:`, retryError)
            await admin.from('lead_activities').insert({
              lead_id: callLog.lead_id,
              organization_id: callLog.organization_id,
              performed_by: callLog.agent_id,
              type: 'call',
              title: `Call Failed: Could not queue ${leg} retry.`,
              body: retryError instanceof Error ? retryError.message : 'Ainvox retry request failed.',
              metadata: { call_id: callLog.id, leg, reason: 'retry_request_failed', attempted_retry: currentAttempts + 1 },
            } as never)
          }
        })
      } else {
        const terminalStatus = leg === 'client' && eventStatus === 'no-answer' ? 'no-answer' : 'failed'
        update.status = terminalStatus
        update[attemptColumn] = nextAttemptNumber
        const terminalOutcome = leg === 'client' ? (eventStatus === 'busy' ? 'client_busy' : 'client_no_answer') : 'agent_no_answer'
        update.notes = `${callLog.notes || ''} | outcome=${terminalOutcome}; max_attempts_reached`
        const failedUpdateValues = { ...update, status: terminalStatus }
        const { data: failedCall, error: updateError } = await updateCallWithTimestampFallback(failedUpdateValues, (values) => {
          let failedUpdate: any = admin.from('calls').update(values as never)
            .eq('id', callLog.id).eq(attemptColumn, currentAttempts)
          failedUpdate = previousLegStatus === null
            ? failedUpdate.is(legStatusColumn, null)
            : failedUpdate.eq(legStatusColumn, previousLegStatus)
          return failedUpdate.select('id').maybeSingle()
        }) as { data: { id: string } | null; error: unknown }
        if (updateError) throw updateError
        if (!failedCall) return NextResponse.json({ success: true, ignored: 'Call status already updated.' })
        update.status = terminalStatus
        const failureTitle = leg === 'client' && eventStatus === 'no-answer'
          ? 'Call Not Connected — Client No Answer'
          : 'Call Failed — Busy / Invalid Number'
        const { data: finalLead } = await admin.from('leads').select('full_name, phone, branch_id').eq('id', callLog.lead_id).maybeSingle() as { data: { full_name: string; phone: string | null; branch_id: string | null } | null }
        const { data: finalAgent } = callLog.agent_id ? await admin.from('profiles').select('full_name').eq('id', callLog.agent_id).maybeSingle() as { data: { full_name: string } | null } : { data: null }
        const finalAttempt = currentAttempts + 1
        const { error: finalFollowupError } = await admin.from('followups').insert({
          organization_id: callLog.organization_id, branch_id: callLog.branch_id, lead_id: callLog.lead_id,
          assigned_to: callLog.agent_id, type: 'call', status: 'pending',
          due_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
          notes: `Call Back: ${finalLead?.full_name || 'Client'} did not answer after ${finalAttempt} attempts. Review options: reschedule, send WhatsApp, or mark lost.`,
        } as never)
        if (finalFollowupError) console.error('[ainvox-status] Could not create final client Call Back follow-up:', finalFollowupError)
        if (callLog.agent_id) {
          const { error: notifyError } = await admin.from('notifications').insert({
            organization_id: callLog.organization_id, user_id: callLog.agent_id, type: 'call_missed',
            title: 'Client did not answer after retry limit',
            body: `${finalLead?.full_name || 'Client'} did not answer after ${finalAttempt} attempts. A Call Back follow-up was created.`,
            read: false, data: { lead_id: callLog.lead_id, call_id: callLog.id, outcome: 'client_no_answer', attempts: finalAttempt },
          } as never)
          if (notifyError) console.error('[ainvox-status] Could not notify agent of exhausted client retries:', notifyError)
        }
        if (finalLead?.phone) {
          const sent = await sendAfterHoursCallQueueTemplate(finalLead.phone, finalLead.full_name || 'there', 'please reply to arrange a callback')
          if (!sent.success) console.error('[ainvox-status] Final-attempt WhatsApp template failed:', sent.error)
        }
        const { error: activityError } = await admin.from('lead_activities').insert({
          lead_id: callLog.lead_id,
          organization_id: callLog.organization_id,
          performed_by: callLog.agent_id,
          type: 'call',
          title: failureTitle,
          body: leg === 'client' && eventStatus !== 'busy'
            ? `Agent ${finalAgent?.full_name || 'Agent'} called ${finalLead?.full_name || 'Client'} — no answer after ${ringTimeoutSeconds ?? 30}s (attempt ${finalAttempt}). Action: max attempts reached; Call Back follow-up and WhatsApp message sent.`
            : leg === 'client' ? `Agent ${finalAgent?.full_name || 'Agent'} could not connect with ${finalLead?.full_name || 'Client'} after ${finalAttempt} attempts. Reason: busy or invalid number.` : `Call failed after ${finalAttempt} attempts. Reason: ${eventStatus}.`,
          metadata: { call_id: callLog.id, leg, outcome: terminalOutcome, reason: eventStatus, attempts: finalAttempt, ringing_at: ringingAt, answered_at: answeredAt, ring_timeout_seconds: ringTimeoutSeconds },
        } as never)
        if (activityError) throw activityError
      }
    } else {
      if (leg && attemptColumn && (eventStatus === 'answered' || (eventStatus === 'completed' && answeredAt))) {
        update[attemptColumn] = 0
      }
      const { error: updateError } = await updateCallWithTimestampFallback(update, (values) => {
        let standardUpdate: any = admin.from('calls').update(values as never).eq('id', callLog.id)
        if (leg && legStatusColumn) {
          standardUpdate = previousLegStatus === null
            ? standardUpdate.is(legStatusColumn, null)
            : standardUpdate.eq(legStatusColumn, previousLegStatus)
        } else {
          standardUpdate = standardUpdate.eq('status', callLog.status)
        }
        return standardUpdate
      }) as { error: unknown }
      if (updateError) throw updateError
    }

    if (callLog.direction === 'inbound' && leg === 'agent' && status === 'answered' && callLog.agent_id) {
      const { data: inboundLeadForAssignment, error: assignmentLookupError } = await admin.from('leads')
        .select('assigned_to, branch_id').eq('id', callLog.lead_id).eq('organization_id', callLog.organization_id).maybeSingle() as {
          data: { assigned_to: string | null; branch_id: string | null } | null; error: unknown
        }
      if (assignmentLookupError) throw assignmentLookupError
      if (inboundLeadForAssignment && (inboundLeadForAssignment.assigned_to !== callLog.agent_id || inboundLeadForAssignment.branch_id !== callLog.branch_id)) {
        const { error: assignmentSaveError } = await admin.from('leads').update({
          assigned_to: callLog.agent_id, assigned_at: new Date().toISOString(), branch_id: callLog.branch_id,
        } as never).eq('id', callLog.lead_id).eq('organization_id', callLog.organization_id)
        if (assignmentSaveError) throw assignmentSaveError
        const { data: assignedAgent } = await admin.from('profiles').select('full_name').eq('id', callLog.agent_id).maybeSingle() as { data: { full_name: string } | null }
        const { data: targetBranch } = callLog.branch_id ? await admin.from('branches').select('name').eq('id', callLog.branch_id).maybeSingle() as { data: { name: string } | null } : { data: null }
        const { error: assignmentActivityError } = await admin.from('lead_activities').insert({
          lead_id: callLog.lead_id, organization_id: callLog.organization_id, performed_by: callLog.agent_id,
          type: 'assignment', title: `Lead assigned to ${assignedAgent?.full_name || 'agent'}`,
          body: callLog.notes?.includes('escalated to another branch')
            ? `Inbound caller connected with ${assignedAgent?.full_name || 'agent'} in ${targetBranch?.name || 'the responding branch'} after default-branch escalation.`
            : `Inbound caller connected with ${assignedAgent?.full_name || 'agent'}.`,
          metadata: { call_id: callLog.id, agent_id: callLog.agent_id, branch_id: callLog.branch_id, outcome: callLog.notes?.includes('escalated to another branch') ? 'inbound_branch_escalation_connected' : 'inbound_assigned_agent_connected' },
        } as never)
        if (assignmentActivityError) console.error('[ainvox-status] Could not log inbound assignment:', assignmentActivityError)
      }
      const { data: existingBridgeActivity, error: bridgeLookupError } = await admin.from('lead_activities')
        .select('id').eq('lead_id', callLog.lead_id)
        .eq('organization_id', callLog.organization_id)
        .eq('title', 'Call bridged to agent')
        .eq('metadata->>call_id', callLog.id)
        .maybeSingle() as { data: { id: string } | null; error: unknown }
      if (bridgeLookupError) throw bridgeLookupError
      if (!existingBridgeActivity) {
        const { data: agent } = await admin.from('profiles').select('full_name')
          .eq('id', callLog.agent_id).eq('organization_id', callLog.organization_id).maybeSingle() as {
            data: { full_name: string } | null
          }
        const { error: bridgeActivityError } = await admin.from('lead_activities').insert({
          lead_id: callLog.lead_id,
          organization_id: callLog.organization_id,
          performed_by: callLog.agent_id,
          type: 'call',
          title: 'Call bridged to agent',
          body: `Call bridged to ${agent?.full_name || 'assigned agent'}.`,
          metadata: { call_id: callLog.id, agent_id: callLog.agent_id },
        } as never)
        if (bridgeActivityError) throw bridgeActivityError
      }
    }

    const followupId = callLog.followup_id
    if (followupId) {
      const { data: followup, error: followupLookupError } = await admin.from('followups')
        .select('id, status, last_attempt_at')
        .eq('id', followupId)
        .maybeSingle() as { data: { id: string; status: string; last_attempt_at: string | null } | null; error: unknown }
      if (followupLookupError) throw followupLookupError

      const isCurrentAttempt = followup?.status === 'pending' &&
        (!followup.last_attempt_at || new Date(followup.last_attempt_at).getTime() <= new Date(callLog.created_at).getTime())
      if (followup && isCurrentAttempt && (eventStatus === 'no-answer' || eventStatus === 'busy')) {
        const retryAt = new Date(Date.now() + 15 * 60 * 1000).toISOString()
        const { error: retryError } = await admin.from('followups')
          .update({ due_at: retryAt } as never).eq('id', followup.id).eq('status', 'pending')
        if (retryError) throw retryError
      } else if (followup && isCurrentAttempt && eventStatus === 'completed') {
        const { error: completeError } = await admin.from('followups')
          .update({ status: 'completed' } as never).eq('id', followup.id).eq('status', 'pending')
        if (completeError) throw completeError
      }
    }

    if (effectiveStatus === 'completed') {
      const callActivityTitle = 'Call Completed'
      const { data: existingActivity } = await admin
        .from('lead_activities')
        .select('id')
        .eq('lead_id', callLog.lead_id)
        .eq('type', 'call')
        .eq('title', callActivityTitle)
        .eq('metadata->>call_id', callLog.id)
        .maybeSingle() as { data: { id: string } | null }

      const { data: activityLead } = await admin.from('leads').select('full_name, metadata')
        .eq('id', callLog.lead_id).eq('organization_id', callLog.organization_id).maybeSingle() as {
          data: { full_name: string; metadata: Record<string, unknown> | null } | null
        }
      const { data: activityAgent } = callLog.agent_id ? await admin.from('profiles').select('full_name')
        .eq('id', callLog.agent_id).eq('organization_id', callLog.organization_id).maybeSingle() as { data: { full_name: string } | null } : { data: null }
      const isConnected = callWasAnswered || answeredAt !== null
      const ringText = isConnected ? (connectedRingSeconds === null ? '—' : String(connectedRingSeconds)) : (unansweredRingSeconds ?? callLog.ring_timeout_seconds ?? '—')
      const clientName = activityLead?.full_name || 'Client'
      const agentName = activityAgent?.full_name || 'Agent'
      const activityBody = callLog.direction === 'outbound'
        ? `Outbound call connected with ${clientName}. Duration: ${duration || 0}s · Ring time: ${ringText === '—' ? '—' : `${ringText}s`} · Agent: ${agentName}`
        : `Inbound call connected with ${clientName}. Duration: ${duration || 0}s · Ring time: ${ringText === '—' ? '—' : `${ringText}s`} · Agent: ${agentName}`

      const activity = {
        lead_id: callLog.lead_id,
        organization_id: callLog.organization_id,
        performed_by: callLog.agent_id,
        type: 'call',
        title: callActivityTitle,
        body: activityBody,
        metadata: { call_id: callLog.id, outcome: 'completed', ainvox_uuid: uuid, duration, recording_url: recordingUrl || null, ringing_at: ringingAt, answered_at: answeredAt, ring_timeout_seconds: isConnected ? connectedRingSeconds : ringTimeoutSeconds },
      }

      const activityResult = existingActivity
        ? await admin.from('lead_activities').update(activity as never).eq('id', existingActivity.id)
        : await admin.from('lead_activities').insert(activity as never)
      if (activityResult.error) throw activityResult.error

      if (isConnected && activityLead?.metadata?.call_not_picked === true) {
        const { error: clearFlagError } = await admin.from('leads').update({
          metadata: { ...activityLead.metadata, call_not_picked: false, call_not_picked_cleared_at: new Date().toISOString(), call_not_picked_cleared_by_call_id: callLog.id },
        } as never).eq('id', callLog.lead_id).eq('organization_id', callLog.organization_id)
        if (clearFlagError) console.error('[ainvox-status] Could not clear Call Not Picked flag:', clearFlagError)
      }
    }

    if (recordingUrl) {
      after(async () => {
        try {
          const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '')
          const cronSecret = process.env.CRON_SECRET
          if (!appUrl || !cronSecret) {
            console.error('[ainvox-status] Cannot trigger AI processing: app URL or CRON_SECRET is missing.')
            return
          }
          const response = await fetch(`${appUrl}/api/jobs/process-call`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cronSecret}` },
            body: JSON.stringify({ callId: callLog.id }),
          })
          if (!response.ok) console.error(`[ainvox-status] AI job returned HTTP ${response.status}.`)
        } catch (jobError) {
          console.error('[ainvox-status] Failed to trigger AI processing:', jobError)
        }
      })
    } else {
      console.warn('[ainvox-status] recording_url is null; AI processing was not triggered for this webhook.', { callId: callLog.id, status })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('WEBHOOK CRASH:', error)
    return NextResponse.json({ error: 'Webhook failed' }, { status: 200 })
  }
}
