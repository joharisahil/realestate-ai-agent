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

    const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload
    const uuid = data.uuid || data.callUuid || data.call_uuid || data.CallSid || data.callSid || data.call_sid
    const rawStatus = String(data.status || data.callStatus || data.call_status || '').toLowerCase()
    const providerError = String(data.error || data.message || data.reason || '')
    const providerErrorCode = Number(data.code || data.errorCode || data.error_code || data.statusCode || data.status_code)
    const isGatewayFailure = rawStatus === '502' || providerErrorCode === 502 || /502|bad gateway/i.test(providerError)
    const status = isGatewayFailure ? 'failed' : STATUS_MAP[rawStatus]

    if (!uuid || !status) {
      return NextResponse.json({ error: 'A call uuid and supported status are required.' }, { status: 400 })
    }

    const admin = createAdminClient()
    type CallLog = {
      id: string; lead_id: string; organization_id: string; agent_id: string | null; status: string
      duration: number | null; recording_url: string | null; followup_id: string | null; created_at: string
      notes: string | null; agent_attempts: number; client_attempts: number; agent_status: string | null
      client_status: string | null; ringing_at: string | null; answered_at: string | null
      ring_timeout_seconds: number | null; agent_ringing_at: string | null; agent_answered_at: string | null
      client_ringing_at: string | null; client_answered_at: string | null
    }
    let callLog: CallLog | null = null
    for (let retry = 0; retry <= 3; retry++) {
      const { data, error: lookupError } = await admin
        .from('calls')
        .select('id, lead_id, organization_id, agent_id, status, duration, recording_url, followup_id, created_at, notes, agent_attempts, client_attempts, agent_status, client_status, ringing_at, answered_at, ring_timeout_seconds, agent_ringing_at, agent_answered_at, client_ringing_at, client_answered_at')
        .eq('ainvox_uuid', String(uuid))
        .maybeSingle() as { data: CallLog | null; error: unknown }
      if (lookupError) throw lookupError
      callLog = data
      if (callLog || retry === 3) break
      console.warn(`[ainvox-status] Call row not found for UUID; retrying in 2s (${retry + 1}/3).`, { uuid })
      await new Promise(resolve => setTimeout(resolve, 2_000))
    }

    if (!callLog) {
      console.error('Ainvox status call row was still missing after 3 retries:', {
        uuid,
        leg: new URL(request.url).searchParams.get('leg'),
      })
      return NextResponse.json({ success: true, ignored: 'Call log not found.' }, { status: 200 })
    }

    const durationValue = data.duration ?? data.callDuration ?? data.call_duration
    const parsedDuration = durationValue == null ? null : Number.parseInt(String(durationValue), 10)
    const requestedLeg = String(new URL(request.url).searchParams.get('leg') || data.leg || data.callLeg || data.call_leg || '').toLowerCase()
    const leg = requestedLeg === 'agent' || requestedLeg === 'client' ? requestedLeg : null
    const eventTimeValue = data.timestamp || data.eventTimestamp || data.event_timestamp || data.created_at
    const parsedEventTime = eventTimeValue == null ? null : new Date(eventTimeValue).getTime()
    const eventAt = parsedEventTime !== null && Number.isFinite(parsedEventTime)
      ? new Date(parsedEventTime).toISOString()
      : new Date().toISOString()
    const previousRingingAt = leg === 'agent' ? callLog.agent_ringing_at : leg === 'client' ? callLog.client_ringing_at : callLog.ringing_at
    const previousAnsweredAt = leg === 'agent' ? callLog.agent_answered_at : leg === 'client' ? callLog.client_answered_at : callLog.answered_at
    const ringingAt = status === 'ringing' ? (previousRingingAt || eventAt) : previousRingingAt
    const answeredAt = status === 'answered' ? (previousAnsweredAt || eventAt) : previousAnsweredAt
    const answeredTimeMs = answeredAt ? new Date(answeredAt).getTime() : null
    const ringingTimeMs = ringingAt ? new Date(ringingAt).getTime() : null
    const ringEndMs = answeredTimeMs ?? (['completed', 'no-answer', 'busy', 'failed'].includes(status) ? parsedEventTime ?? Date.now() : null)
    const ringTimeoutSeconds = ringingTimeMs !== null && ringEndMs !== null
      ? Math.max(0, Math.floor((ringEndMs - ringingTimeMs) / 1000))
      : callLog.ring_timeout_seconds
    const connectedToAinvox = Boolean(
      ringingAt || answeredAt || data.connected === true || data.isConnected === true || data.is_connected === true
    )
    const shortConnectedNoAnswer = status === 'completed' && parsedDuration !== null &&
      Number.isFinite(parsedDuration) && parsedDuration <= 3 && connectedToAinvox && !answeredAt
    // Do not infer a missed call merely because an answered callback is missing.
    // The short-call exception requires proof that Ainvox reached the ringing/connected phase.
    const eventStatus = shortConnectedNoAnswer ? 'no-answer' : status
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
    const failureReason = Boolean(leg && (explicitMissedStatus || shortConnectedNoAnswer))
    const retryEligible = failureReason && !answeredAt
    const currentAttempts = leg === 'agent' ? callLog.agent_attempts : leg === 'client' ? callLog.client_attempts : 0
    const update: Record<string, unknown> = { status: effectiveStatus }
    if (legStatusColumn) update[legStatusColumn] = eventStatus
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

    if (status === 'failed') {
      update.status = 'failed'
      if (legStatusColumn) update[legStatusColumn] = 'failed'
      const { error: systemStatusError } = await admin.from('calls').update(update as never)
        .eq('id', callLog.id)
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
        let retryUpdate: any = admin.from('calls').update(update as never).eq('id', callLog.id).eq(attemptColumn, currentAttempts)
        retryUpdate = previousLegStatus === null
          ? retryUpdate.is(legStatusColumn, null)
          : retryUpdate.eq(legStatusColumn, previousLegStatus)
        const { data: retryClaim, error: updateError } = await retryUpdate
          .select('id').maybeSingle() as { data: { id: string } | null; error: unknown }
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
            const { error: insertError } = await admin.from('calls').insert({
              organization_id: callLog.organization_id,
              lead_id: callLog.lead_id,
              agent_id: callLog.agent_id,
              direction: 'outbound',
              status: 'initiated',
              ainvox_uuid: retryUuid,
              agent_attempts: leg === 'agent' ? currentAttempts + 1 : callLog.agent_attempts,
              client_attempts: leg === 'client' ? currentAttempts + 1 : callLog.client_attempts,
              agent_status: leg === 'agent' ? 'initiated' : null,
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
        let failedUpdate: any = admin.from('calls').update({ ...update, status: 'failed' } as never)
          .eq('id', callLog.id).eq(attemptColumn, currentAttempts)
        failedUpdate = previousLegStatus === null
          ? failedUpdate.is(legStatusColumn, null)
          : failedUpdate.eq(legStatusColumn, previousLegStatus)
        const { data: failedCall, error: updateError } = await failedUpdate
          .select('id').maybeSingle() as { data: { id: string } | null; error: unknown }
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
      let standardUpdate: any = admin.from('calls').update(update as never).eq('id', callLog.id)
      if (leg && legStatusColumn) {
        standardUpdate = previousLegStatus === null
          ? standardUpdate.is(legStatusColumn, null)
          : standardUpdate.eq(legStatusColumn, previousLegStatus)
      } else {
        standardUpdate = standardUpdate.eq('status', callLog.status)
      }
      const { error: updateError } = await standardUpdate
      if (updateError) throw updateError
    }

    if (callLog.followup_id) {
      const { data: followup, error: followupLookupError } = await admin.from('followups')
        .select('id, status, last_attempt_at')
        .eq('id', callLog.followup_id)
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
      const { data: existingActivity } = await admin
        .from('lead_activities')
        .select('id')
        .eq('lead_id', callLog.lead_id)
        .eq('type', 'call')
        .eq('title', 'Outbound Call Completed')
        .eq('metadata->>call_id', callLog.id)
        .maybeSingle() as { data: { id: string } | null }

      const activity = {
        lead_id: callLog.lead_id,
        organization_id: callLog.organization_id,
        performed_by: callLog.agent_id,
        type: 'call',
        title: 'Outbound Call Completed',
        body: `Call duration: ${duration || 0} seconds. Ringing at: ${ringingAt ?? 'not received'}. Answered at: ${answeredAt ?? 'not received'}. Ring time: ${ringTimeoutSeconds ?? 'unknown'} seconds.`,
        metadata: { call_id: callLog.id, ainvox_uuid: uuid, duration, recording_url: recordingUrl || null, ringing_at: ringingAt, answered_at: answeredAt, ring_timeout_seconds: ringTimeoutSeconds },
      }

      const activityResult = existingActivity
        ? await admin.from('lead_activities').update(activity as never).eq('id', existingActivity.id)
        : await admin.from('lead_activities').insert(activity as never)
      if (activityResult.error) throw activityResult.error
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('WEBHOOK CRASH:', error)
    return NextResponse.json({ error: 'Webhook failed' }, { status: 200 })
  }
}
