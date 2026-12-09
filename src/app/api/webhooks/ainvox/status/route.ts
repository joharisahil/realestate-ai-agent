import { after, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { initiateAinvoxLegCall } from '@/services/ainvox.service'
import { enqueueLead } from '@/services/queue.service'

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
  canceled: 'canceled',
  cancelled: 'canceled',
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
      // Relative Ainvox media paths require auth and should go through our proxy.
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
    const rawStatus = String(data.status || data.callStatus || data.call_status || '').toLowerCase()
    const providerError = String(data.error || data.message || data.reason || '')
    const providerErrorCode = Number(data.code || data.errorCode || data.error_code || data.statusCode || data.status_code)
    const isGatewayFailure = rawStatus === '502' || providerErrorCode === 502 || /502|bad gateway/i.test(providerError)
    const status = isGatewayFailure ? 'failed' : STATUS_MAP[rawStatus]

    const requestedLeg = String(new URL(request.url).searchParams.get('leg') || data.leg || data.callLeg || data.call_leg || '').toLowerCase()
    const leg = requestedLeg === 'agent' || requestedLeg === 'client' ? requestedLeg : null

    if ((!uuid && !agentPhone) || !status) {
      return NextResponse.json({ error: 'A call UUID or phone number and supported status are required.' }, { status: 400 })
    }

    const admin = createAdminClient()
    type CallLog = {
      id: string; lead_id: string; organization_id: string; agent_id: string | null; status: string
      direction: string
      duration: number | null; recording_url: string | null; followup_id: string | null; created_at: string
      notes: string | null; agent_attempts: number; client_attempts: number; agent_status: string | null
      client_status: string | null; ringing_at: string | null; answered_at: string | null
      ring_timeout_seconds: number | null; agent_ringing_at: string | null; agent_answered_at: string | null
      client_ringing_at: string | null; client_answered_at: string | null
    }
    let callLog: CallLog | null = null
    let omitOptionalTimestamps = false
    for (let retry = 0; retry <= 3; retry++) {
      const selectFields = omitOptionalTimestamps
        ? 'id, lead_id, organization_id, agent_id, direction, status, duration, recording_url, followup_id, created_at, notes, agent_attempts, client_attempts, agent_status, client_status'
        : 'id, lead_id, organization_id, agent_id, direction, status, duration, recording_url, followup_id, created_at, notes, agent_attempts, client_attempts, agent_status, client_status, ringing_at, answered_at, ring_timeout_seconds, agent_ringing_at, agent_answered_at, client_ringing_at, client_answered_at'
      const findCall = async (phoneLeg: 'agent' | 'client' | null) => {
        const runLookup = async (fields: string) => {
          let query: any = admin.from('calls').select(fields)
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
          result = await runLookup('id, lead_id, organization_id, agent_id, direction, status, duration, recording_url, followup_id, created_at, notes, agent_attempts, client_attempts, agent_status, client_status')
        }
        if (result.error) throw result.error
        return result.data
      }

      // Ainvox reports the agent number in phoneNumber on the inbound client
      // leg too. Use the inbound agent_phone row before the leg UUID, which
      // may differ from the UUID saved when the call was created.
      callLog = leg === 'client' && agentPhone ? await findCall('client') : null
      if (!callLog && uuid) callLog = await findCall(null)
      if (!callLog && leg !== 'client' && agentPhone) {
        callLog = await findCall('agent')
        if (callLog) console.info('[ainvox-status] Matched inbound call by agent phone.', { agentPhone, callId: callLog.id })
      }
      if (callLog || retry === 3) break
      console.warn(`[ainvox-status] Call row not found by UUID or inbound agent phone; retrying in 2s (${retry + 1}/3).`, { uuid, agentPhone, leg })
      await new Promise(resolve => setTimeout(resolve, 2_000))
    }

    if (!callLog) {
      console.error('Ainvox status call row was still missing after 3 retries:', {
        uuid,
        agentPhone,
        leg,
      })
      return NextResponse.json({ success: true, ignored: 'Call log not found.' }, { status: 200 })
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
    const previousAnsweredAt = leg === 'agent' ? callLog.agent_answered_at : leg === 'client' ? callLog.client_answered_at : callLog.answered_at
    const ringingAt = status === 'ringing' ? (previousRingingAt || eventAt) : previousRingingAt
    const clientLegCompleted = leg === 'client' && status === 'completed'
    const answeredAt = status === 'answered' || clientLegCompleted ? (previousAnsweredAt || eventAt) : previousAnsweredAt
    const answeredTimeMs = answeredAt ? new Date(answeredAt).getTime() : null
    const ringingTimeMs = ringingAt ? new Date(ringingAt).getTime() : null
    const ringEndMs = answeredTimeMs ?? (['completed', 'no-answer', 'busy', 'failed'].includes(status) ? parsedEventTime ?? Date.now() : null)
    const ringTimeoutSeconds = ringingTimeMs !== null && ringEndMs !== null
      ? Math.max(0, Math.floor((ringEndMs - ringingTimeMs) / 1000))
      : callLog.ring_timeout_seconds
    // Preserve the provider's completed status. A short duration alone cannot
    // establish that the callee failed to answer; retries require an explicit
    // no-answer or busy event from Ainvox.
    const eventStatus = status
    const incomingRecordingUrl = getPlaybackUrl(data.recordingUrl || data.recording_url || data.recordingPath || data.recording_path || data.recording)
    const recordingUrl = incomingRecordingUrl || callLog.recording_url
    const duration = parsedDuration !== null && Number.isFinite(parsedDuration) ? parsedDuration : callLog.duration
    const terminalStatuses = new Set(['completed', 'failed', 'busy', 'no-answer', 'canceled'])
    // Provider callbacks can arrive more than once and sometimes out of order.
    const legStatusColumn = leg === 'agent' ? 'agent_status' : leg === 'client' ? 'client_status' : null
    const previousLegStatus = leg === 'agent' ? callLog.agent_status : leg === 'client' ? callLog.client_status : null
    if (leg ? Boolean(previousLegStatus && terminalStatuses.has(previousLegStatus)) : terminalStatuses.has(callLog.status)) {
      return NextResponse.json({ success: true, ignored: 'Call leg already has a terminal status.' })
    }

    const effectiveStatus = eventStatus
    const attemptColumn = leg === 'agent' ? 'agent_attempts' : leg === 'client' ? 'client_attempts' : null
    const explicitMissedStatus = status === 'no-answer' || status === 'busy'
    const failureReason = Boolean(leg && explicitMissedStatus)
    const retryEligible = failureReason && !answeredAt
    const currentAttempts = leg === 'agent' ? callLog.agent_attempts : leg === 'client' ? callLog.client_attempts : 0
    let update: Record<string, unknown> = { status: effectiveStatus }
    // Each webhook leg updates only its own status column. In particular, an
    // agent-leg event leaves client_status untouched (normally null) until
    // Ainvox reports the client leg.
    if (leg === 'agent') update.agent_status = eventStatus
    else if (leg === 'client') update.client_status = eventStatus
    if (parsedDuration !== null && Number.isFinite(parsedDuration)) update.duration = parsedDuration
    if (incomingRecordingUrl) update.recording_url = incomingRecordingUrl
    if (status === 'ringing' && ringingAt) {
      update.ringing_at = ringingAt
      if (leg === 'agent') update.agent_ringing_at = ringingAt
      if (leg === 'client') update.client_ringing_at = ringingAt
    }
    if ((status === 'answered' || clientLegCompleted) && answeredAt) {
      update.answered_at = answeredAt
      if (leg === 'agent') update.agent_answered_at = answeredAt
      if (leg === 'client') update.client_answered_at = answeredAt
    }
    if (ringTimeoutSeconds !== null) update.ring_timeout_seconds = ringTimeoutSeconds
    if (omitOptionalTimestamps) {
      console.warn('[ainvox-status] Saving call status without optional timestamp fields because the database columns are unavailable.')
      update = withoutOptionalCallTimestamps(update)
    }

    if (status === 'failed') {
      update.status = 'failed'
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
        title: isGatewayFailure ? 'Call System Error: Ainvox returned 502 Bad Gateway.' : 'Call System Error: Ainvox call failed.',
        body: `${providerError || 'Ainvox reported a provider/system failure.'} No automatic retry was started. Ringing at: ${ringingAt ?? 'not received'}. Answered at: ${answeredAt ?? 'not received'}.`,
        metadata: { call_id: callLog.id, leg, reason: isGatewayFailure ? 'ainvox_502' : 'provider_failure', error_code: providerErrorCode || null, ringing_at: ringingAt, answered_at: answeredAt },
      } as never)
      if (systemActivityError) throw systemActivityError
      return NextResponse.json({ success: true, systemError: true, retryScheduled: false })
    }

    if (failureReason && retryEligible && leg && attemptColumn) {
      if (currentAttempts < 3) {
        update[attemptColumn] = currentAttempts + 1
        const { data: retryClaim, error: updateError } = await updateCallWithTimestampFallback(update, (values) => {
          let retryUpdate: any = admin.from('calls').update(values as never).eq('id', callLog.id).eq(attemptColumn, currentAttempts)
          retryUpdate = previousLegStatus === null
            ? retryUpdate.is(legStatusColumn, null)
            : retryUpdate.eq(legStatusColumn, previousLegStatus)
          return retryUpdate.select('id').maybeSingle()
        }) as { data: { id: string } | null; error: unknown }
        if (updateError) throw updateError
        if (!retryClaim) return NextResponse.json({ success: true, ignored: 'Retry already claimed.' })

        await admin.from('lead_activities').insert({
          lead_id: callLog.lead_id,
          organization_id: callLog.organization_id,
          performed_by: callLog.agent_id,
          type: 'call',
          title: `Call Failed: ${leg} leg did not answer; retry ${currentAttempts + 1} of 3 scheduled.`,
          body: `Status: ${eventStatus}. Ringing at: ${ringingAt ?? 'not received'}. Answered at: ${answeredAt ?? 'not received'}. Ring duration: ${ringTimeoutSeconds ?? 'unknown'} seconds.`,
          metadata: { call_id: callLog.id, leg, status: eventStatus, ringing_at: ringingAt, answered_at: answeredAt, ring_timeout_seconds: ringTimeoutSeconds, retry: currentAttempts + 1 },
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

            const { uuid: retryUuid } = await initiateAinvoxLegCall(targetPhone, 'client')
            const retryingAgentLeg = String(leg) === 'agent'
            const { error: insertError } = await admin.from('calls').insert({
              organization_id: callLog.organization_id,
              lead_id: callLog.lead_id,
              agent_id: callLog.agent_id,
              direction: 'outbound',
              status: 'initiated',
              ainvox_uuid: retryUuid,
              agent_attempts: retryingAgentLeg ? currentAttempts + 1 : callLog.agent_attempts,
              client_attempts: leg === 'client' ? currentAttempts + 1 : callLog.client_attempts,
              agent_status: retryingAgentLeg ? 'initiated' : null,
              client_status: leg === 'client' ? 'initiated' : null,
              notes: `Automatic ${leg} retry ${currentAttempts + 1} of 3 for call ${callLog.id}.`,
            } as never)
            if (insertError) throw insertError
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
        update.status = 'failed'
        const failedUpdateValues = { ...update, status: 'failed' }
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
        update.status = 'failed'

        const failureTitle = leg === 'agent'
          ? 'Call Failed: Agent did not pick up after 3 attempts.'
          : 'Call Failed: Client did not pick up after 3 attempts.'
        const { error: activityError } = await admin.from('lead_activities').insert({
          lead_id: callLog.lead_id,
          organization_id: callLog.organization_id,
          performed_by: callLog.agent_id,
          type: 'call',
          title: failureTitle,
          body: `Final failure reason: ${eventStatus}. Ringing at: ${ringingAt ?? 'not received'}. Answered at: ${answeredAt ?? 'not received'}. Ring duration: ${ringTimeoutSeconds ?? 'unknown'} seconds.`,
          metadata: { call_id: callLog.id, leg, reason: eventStatus, attempts: currentAttempts, ringing_at: ringingAt, answered_at: answeredAt, ring_timeout_seconds: ringTimeoutSeconds },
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

    // Calls that are not tied to a scheduled follow-up have a null followup_id.
    // Skip all follow-up lookups and updates for those calls.
    const followupId = callLog.followup_id
    if (followupId) {
      const { data: followup, error: followupLookupError } = await admin.from('followups')
        .select('id, status, last_attempt_at')
        .eq('id', followupId)
        .maybeSingle() as { data: { id: string; status: string; last_attempt_at: string | null } | null; error: unknown }
      if (followupLookupError) throw followupLookupError

      // Ignore late callbacks from an earlier try if a more recent attempt has started.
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
      const callActivityTitle = callLog.direction === 'inbound' ? 'Call Completed' : 'Outbound Call Completed'
      const { data: existingActivity } = await admin
        .from('lead_activities')
        .select('id')
        .eq('lead_id', callLog.lead_id)
        .eq('type', 'call')
        .eq('title', callActivityTitle)
        .eq('metadata->>call_id', callLog.id)
        .maybeSingle() as { data: { id: string } | null }

      const activity = {
        lead_id: callLog.lead_id,
        organization_id: callLog.organization_id,
        performed_by: callLog.agent_id,
        type: 'call',
        title: callActivityTitle,
        body: `Call duration: ${duration || 0} seconds. Ringing at: ${ringingAt ?? 'not received'}. Answered at: ${answeredAt ?? 'not received'}. Ring time: ${ringTimeoutSeconds ?? 'unknown'} seconds.`,
        metadata: { call_id: callLog.id, ainvox_uuid: uuid, duration, recording_url: recordingUrl || null, ringing_at: ringingAt, answered_at: answeredAt, ring_timeout_seconds: ringTimeoutSeconds },
      }

      const activityResult = existingActivity
        ? await admin.from('lead_activities').update(activity as never).eq('id', existingActivity.id)
        : await admin.from('lead_activities').insert(activity as never)
      if (activityResult.error) throw activityResult.error
    }

    // A later recording-status callback also triggers this job when recording
    // arrives after the completed status event.
    if (status === 'completed' && recordingUrl) {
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
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('WEBHOOK CRASH:', error)
    return NextResponse.json({ error: 'Webhook failed' }, { status: 200 })
  }
}
