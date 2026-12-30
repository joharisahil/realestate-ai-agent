import { after, NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

function toPlaybackUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const recording = value.trim()

  try {
    const url = new URL(recording, 'https://app.ainvox.com')
    if (url.hostname === 'app.ainvox.com' && url.pathname === '/api/media/file') {
      const path = url.searchParams.get('path')
      return path
        ? `/api/webhooks/ainvox/recording?path=${encodeURIComponent(path.replace(/^\/+/, ''))}`
        : null
    }
    if (/^https?:\/\//i.test(recording)) return url.toString()
  } catch {
    // Ainvox can send a storage path instead of a full URL.
  }

  return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(recording.replace(/^\/+/, ''))}`
}

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get('content-type') || ''
    const payload = contentType.includes('application/json')
      ? await request.json()
      : Object.fromEntries((await request.formData()).entries())

    console.log('Ainvox recording webhook payload:', JSON.stringify(payload))

    const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload
    const providerUuid = data.uuid || data.callUuid || data.call_uuid || data.CallSid || data.callSid || data.call_sid
    const agentPhoneValue = data.phoneNumber || data.phone_number || data.to
    const phoneNumber = typeof agentPhoneValue === 'string' ? agentPhoneValue.trim() : ''
    const phoneCandidates = Array.from(new Set([
      data.phoneNumber, data.phone_number, data.to, data.from, data.callerId, data.caller_id,
      data.clientPhone, data.client_phone, data.agentPhone, data.agent_phone,
    ].filter((value): value is string => typeof value === 'string' && Boolean(value.trim())).map(value => value.trim())))
    const rawStatus = String(data.status || data.callStatus || data.call_status || '').trim().toLowerCase()
    const reasonFields = [data.hangupCause, data.hangup_cause, data.cause, data.finalCause, data.final_cause,
      data.disconnectReason, data.disconnect_reason, data.failureReason, data.failure_reason, data.reason,
      data.error, data.message, data.sipCause, data.sip_cause]
    const rawReason = reasonFields.find(value => typeof value === 'string' && value.trim())
    const causeCode = data.sipCode ?? data.sip_code ?? data.causeCode ?? data.cause_code ?? data.errorCode ?? data.error_code ?? data.code ??
      (typeof data.cause === 'number' ? data.cause : undefined)
    const providerReason = [typeof rawReason === 'string' ? rawReason.trim() : '', causeCode != null ? `code=${String(causeCode)}` : ''].filter(Boolean).join(' | ')
    const failureText = `${rawStatus} ${providerReason}`.toLowerCase()
    const invalidReason = /invalid|unallocat|unreachable|reject|failed|non.?existent|not.?found|unknown subscriber|out of service|no.?route|address incomplete/.test(failureText) ||
      [404, 410, 484, 604, 480, 408, 503].includes(Number(causeCode))
    const terminalFailureStatus = ['failed', 'canceled', 'cancelled'].includes(rawStatus)
    const recordingObject = data.recording && typeof data.recording === 'object' ? data.recording : null
    const recordingUrl = toPlaybackUrl(
      data.signedUrl || data.signed_url || data.recordingUrl || data.recording_url || recordingObject?.url ||
      data.filePath || data.file_path || data.recordingPath || data.recording_path || data.path || recordingObject?.path || data.recording
    )

    if (!recordingUrl) {
      console.warn('[ainvox-recording] recording_url is null; AI processing cannot be triggered.', { phoneNumber })
    }
    if ((phoneCandidates.length === 0 && !providerUuid) || (!recordingUrl && !invalidReason && !terminalFailureStatus)) {
      return NextResponse.json({ error: 'Call UUID or phone number and recording URL/path are required.' }, { status: 400 })
    }

    const admin = createAdminClient()
    const payloadOrganizationId = data.organization_id || data.organizationId
    const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString()
    type MatchedCall = {
      id: string
      lead_id: string
      organization_id: string
      status: string
      direction: string
      answered_at: string | null
      agent_phone: string | null
      client_phone: string | null
      client_answered_at: string | null
      agent_status: string | null
      client_status: string | null
      client_attempts: number
      ai_insights: Record<string, unknown> | null
      notes: string | null
      created_at: string
      agent_id: string | null
      wrap_up_status: 'pending' | 'completed' | 'skipped' | null
      wrap_up_agent_id: string | null
      ainvox_uuid?: string | null
    }
    let call: MatchedCall | null = null
    for (let attempt = 0; attempt <= 3; attempt++) {
      const organizationIsValid = typeof payloadOrganizationId === 'string' && /^[0-9a-f-]{36}$/i.test(payloadOrganizationId)
      const inboundMatches: MatchedCall[] = []

      if (providerUuid) {
        let uuidQuery = admin.from('calls')
          .select('id, lead_id, organization_id, status, direction, answered_at, agent_phone, client_phone, client_answered_at, agent_status, client_status, client_attempts, ai_insights, notes, created_at, agent_id, wrap_up_status, wrap_up_agent_id, ainvox_uuid')
          .eq('ainvox_uuid', String(providerUuid)).eq('direction', 'outbound').gte('created_at', cutoff)
          .in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
        if (organizationIsValid) uuidQuery = uuidQuery.eq('organization_id', payloadOrganizationId)
        const { data: outboundByUuid, error: uuidLookupError } = await uuidQuery
          .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: MatchedCall | null; error: unknown }
        if (uuidLookupError) throw uuidLookupError
        if (outboundByUuid) call = outboundByUuid
      }

      if (call) break

      if (!call) {
        for (const phone of phoneCandidates) {
          let byAgentQuery = admin.from('calls')
            .select('id, lead_id, organization_id, status, direction, answered_at, agent_phone, client_phone, client_answered_at, agent_status, client_status, client_attempts, ai_insights, notes, created_at, agent_id, wrap_up_status, wrap_up_agent_id, ainvox_uuid')
            .eq('agent_phone', phone).eq('direction', 'outbound').gte('created_at', cutoff)
            .in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
          if (organizationIsValid) byAgentQuery = byAgentQuery.eq('organization_id', payloadOrganizationId)
          const { data: outboundByAgentPhone, error: outboundAgentPhoneError } = await byAgentQuery
            .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: MatchedCall | null; error: unknown }
          if (outboundAgentPhoneError) throw outboundAgentPhoneError
          if (outboundByAgentPhone) { call = outboundByAgentPhone; break }

          let byClientQuery = admin.from('calls')
            .select('id, lead_id, organization_id, status, direction, answered_at, agent_phone, client_phone, client_answered_at, agent_status, client_status, client_attempts, ai_insights, notes, created_at, agent_id, wrap_up_status, wrap_up_agent_id, ainvox_uuid')
            .eq('client_phone', phone).eq('direction', 'outbound').gte('created_at', cutoff)
            .in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
          if (organizationIsValid) byClientQuery = byClientQuery.eq('organization_id', payloadOrganizationId)
          const { data: outboundByClientPhone, error: outboundClientPhoneError } = await byClientQuery
            .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: MatchedCall | null; error: unknown }
          if (outboundClientPhoneError) throw outboundClientPhoneError
          if (outboundByClientPhone) { call = outboundByClientPhone; break }
        }
      }

      if (!call) {
        const lookupPhone = phoneNumber || phoneCandidates[0]
        if (!lookupPhone) continue
        let leadQuery = admin.from('leads').select('id').eq('phone', lookupPhone)
        if (organizationIsValid) leadQuery = leadQuery.eq('organization_id', payloadOrganizationId)
        const { data: matchingLeads, error: leadLookupError } = await leadQuery as {
          data: Array<{ id: string }> | null
          error: unknown
        }
        if (leadLookupError) throw leadLookupError
        const leadIds = (matchingLeads || []).map((lead) => lead.id)
        if (leadIds.length > 0) {
          let outboundQuery = admin.from('calls')
            .select('id, lead_id, organization_id, status, direction, answered_at, agent_phone, client_phone, client_answered_at, agent_status, client_status, client_attempts, ai_insights, notes, created_at, agent_id, wrap_up_status, wrap_up_agent_id, ainvox_uuid')
            .in('lead_id', leadIds)
            .eq('direction', 'outbound')
            .gte('created_at', cutoff)
          if (organizationIsValid) outboundQuery = outboundQuery.eq('organization_id', payloadOrganizationId)
          const { data: outboundCall, error: outboundLookupError } = await outboundQuery
            .order('created_at', { ascending: false }).limit(1).maybeSingle() as {
              data: MatchedCall | null
              error: unknown
            }
          if (outboundLookupError) throw outboundLookupError
          call = outboundCall
        }
      }
      // Outbound UUID/client/lead phone matching is preferred. Fall back to
      // inbound agent-phone matching only when no outbound call was found.
      if (!call) {
        let inboundByPhone = admin.from('calls')
          .select('id, lead_id, organization_id, status, direction, answered_at, agent_phone, client_phone, client_answered_at, agent_status, client_status, client_attempts, ai_insights, notes, created_at, agent_id, wrap_up_status, wrap_up_agent_id, ainvox_uuid')
          .eq('agent_phone', phoneNumber).eq('direction', 'inbound').gte('created_at', cutoff)
        if (organizationIsValid) inboundByPhone = inboundByPhone.eq('organization_id', payloadOrganizationId)
        const { data: directInboundCall, error: directInboundError } = await inboundByPhone
          .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: MatchedCall | null; error: unknown }
        if (directInboundError) throw directInboundError
        if (directInboundCall) inboundMatches.push(directInboundCall)

        let agentQuery = admin.from('profiles').select('id').eq('phone', phoneNumber)
        if (organizationIsValid) agentQuery = agentQuery.eq('organization_id', payloadOrganizationId)
        const { data: matchingAgents, error: agentLookupError } = await agentQuery as { data: Array<{ id: string }> | null; error: unknown }
        if (agentLookupError) throw agentLookupError
        const matchingAgentIds = (matchingAgents || []).map(agent => agent.id)
        if (matchingAgentIds.length) {
          let inboundByAgent = admin.from('calls')
            .select('id, lead_id, organization_id, status, direction, answered_at, agent_phone, client_phone, client_answered_at, agent_status, client_status, client_attempts, ai_insights, notes, created_at, agent_id, wrap_up_status, wrap_up_agent_id, ainvox_uuid')
            .in('agent_id', matchingAgentIds).eq('direction', 'inbound').gte('created_at', cutoff)
          if (organizationIsValid) inboundByAgent = inboundByAgent.eq('organization_id', payloadOrganizationId)
          const { data: agentInboundCall, error: agentInboundError } = await inboundByAgent
            .order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: MatchedCall | null; error: unknown }
          if (agentInboundError) throw agentInboundError
          if (agentInboundCall) inboundMatches.push(agentInboundCall)
        }
        call = inboundMatches.sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime())[0] || null
      }
      if (call || attempt === 3) break
      console.warn(`[ainvox-recording] Call row not found yet; retry ${attempt + 1}/3.`, { phoneNumber })
      await new Promise(resolve => setTimeout(resolve, 1_000))
    }
    if (!call) {
      console.warn('[ainvox-recording] No recent call row after retries; accepting webhook for later retry.', { phoneNumber })
      return NextResponse.json({ success: true, pending: true, reason: 'call_not_ready' })
    }

    if (providerUuid && String(providerUuid) !== String(call.ainvox_uuid || '')) {
      const { error: uuidUpdateError } = await admin.from('calls').update({ ainvox_uuid: String(providerUuid) } as never)
        .eq('id', call.id).eq('organization_id', call.organization_id)
      if (uuidUpdateError) console.warn('[ainvox-recording] Could not update call with latest provider UUID:', uuidUpdateError)
    }

    const agentAnswered = ['answered', 'in-progress', 'in_progress', 'completed'].includes(String(call.agent_status || '').toLowerCase()) ||
      call.status === 'answered' || call.status === 'in-progress' || Boolean(call.answered_at)
    const clientAnswered = Boolean(call.client_answered_at) || ['answered', 'in-progress', 'in_progress', 'completed'].includes(String(call.client_status || '').toLowerCase())
    const failedClientStatus = terminalFailureStatus
    const isInvalidOutboundClientCall = call.direction === 'outbound' && call.agent_id && agentAnswered && !clientAnswered &&
      (invalidReason || failedClientStatus)

    if (isInvalidOutboundClientCall) {
      if (call.status === 'failed' && ['invalid_number', 'client_unreachable'].includes(String(call.ai_insights?.outcome || ''))) {
        return NextResponse.json({ success: true, terminal: true, outcome: call.ai_insights?.outcome, alreadyRecorded: true })
      }
      const normalizedOutcome = /invalid|unallocat|non.?existent|not.?found|unknown subscriber|address incomplete/.test(failureText) ||
        [404, 410, 484, 604].includes(Number(causeCode)) ? 'invalid_number' : 'client_unreachable'
      const { data: lead } = await admin.from('leads').select('full_name, phone')
        .eq('id', call.lead_id).eq('organization_id', call.organization_id).maybeSingle() as {
          data: { full_name: string; phone: string | null } | null
        }
      const { data: agent } = await admin.from('profiles').select('full_name')
        .eq('id', call.agent_id!).eq('organization_id', call.organization_id).maybeSingle() as { data: { full_name: string } | null }
      const clientPhone = lead?.phone || phoneNumber
      const reason = providerReason || rawStatus || 'Client leg failed to connect'
      const { error: failureUpdateError } = await admin.from('calls').update({
        status: 'failed', client_status: 'failed', client_attempts: (call.client_attempts || 0) + 1,
        ai_insights: { ...(call.ai_insights || {}), outcome: normalizedOutcome, ainvox_reason: reason, ainvox_status: rawStatus },
        notes: `${call.notes || ''} | Call ended: ${normalizedOutcome}; Ainvox reason: ${reason}`,
        wrap_up_status: call.wrap_up_status ?? 'pending', wrap_up_agent_id: call.wrap_up_agent_id ?? call.agent_id,
      } as never).eq('id', call.id).eq('organization_id', call.organization_id)
      if (failureUpdateError) throw failureUpdateError
      const invalidTitle = 'Call Failed — Invalid / Unreachable Client Number'
      const { data: existingInvalidActivity } = await admin.from('lead_activities').select('id')
        .eq('lead_id', call.lead_id).eq('organization_id', call.organization_id)
        .eq('title', invalidTitle).eq('metadata->>call_id', call.id).maybeSingle() as { data: { id: string } | null }
      const activity = {
        lead_id: call.lead_id, organization_id: call.organization_id, performed_by: call.agent_id,
        type: 'call', title: invalidTitle,
        body: `Outbound bridge answered by agent ${agent?.full_name || 'Agent'}, but client ${clientPhone || 'number unavailable'} could not be connected (Reason: ${reason}). Action: number edit needed.`,
        metadata: { call_id: call.id, outcome: normalizedOutcome, ainvox_reason: reason, agent_id: call.agent_id, client_phone: clientPhone },
      }
      const { error: activityError } = existingInvalidActivity
        ? await admin.from('lead_activities').update(activity as never).eq('id', existingInvalidActivity.id)
        : await admin.from('lead_activities').insert(activity as never)
      if (activityError) throw activityError
      console.info('[ainvox-recording] Marked invalid/unreachable outbound client leg terminal; AI processing skipped.', { callId: call.id, outcome: normalizedOutcome })
      return NextResponse.json({ success: true, terminal: true, outcome: normalizedOutcome })
    }

    const callUpdate: Record<string, unknown> = { recording_url: recordingUrl }
    if (call.direction === 'inbound') {
      callUpdate.status = 'completed'
      if (!call.answered_at) callUpdate.answered_at = new Date().toISOString()
      callUpdate.wrap_up_status = call.wrap_up_status ?? 'pending'
      if (call.wrap_up_agent_id == null) {
        let wrapAgentId = call.agent_id
        if (!wrapAgentId) {
          const { data: leadRow } = await admin
            .from('leads')
            .select('assigned_to')
            .eq('id', call.lead_id)
            .eq('organization_id', call.organization_id)
            .maybeSingle() as { data: { assigned_to: string | null } | null }
          wrapAgentId = leadRow?.assigned_to ?? null
        }
        if (wrapAgentId) callUpdate.wrap_up_agent_id = wrapAgentId
      }
    } else if (call.status === 'completed') {
      callUpdate.wrap_up_status = call.wrap_up_status ?? 'pending'
      if (call.wrap_up_agent_id == null) {
        let wrapAgentId = call.agent_id
        if (!wrapAgentId) {
          const { data: leadRow } = await admin
            .from('leads')
            .select('assigned_to')
            .eq('id', call.lead_id)
            .eq('organization_id', call.organization_id)
            .maybeSingle() as { data: { assigned_to: string | null } | null }
          wrapAgentId = leadRow?.assigned_to ?? null
        }
        if (wrapAgentId) callUpdate.wrap_up_agent_id = wrapAgentId
      }
    }
    const { error: callUpdateError } = await admin
      .from('calls')
      .update(callUpdate as never)
      .eq('id', call.id)
    if (callUpdateError) throw callUpdateError

    const { data: latestActivities, error: activityLookupError } = await admin
      .from('lead_activities')
      .select('id, metadata')
      .eq('lead_id', call.lead_id)
      .eq('organization_id', call.organization_id)
      .eq('type', 'call')
      .eq('metadata->>call_id', call.id)
      .order('created_at', { ascending: false })
      .limit(1) as { data: Array<{ id: string; metadata: Record<string, unknown> | null }> | null; error: unknown }

    if (activityLookupError) throw activityLookupError
    const activity = latestActivities?.[0]

    if (activity) {
      const metadata = activity.metadata && typeof activity.metadata === 'object' ? activity.metadata : {}
      const { error: activityUpdateError } = await admin
        .from('lead_activities')
        .update({ metadata: { ...metadata, recording_url: recordingUrl } } as never)
        .eq('id', activity.id)
      if (activityUpdateError) throw activityUpdateError
    }

    const storedOutcome = String(call.ai_insights?.outcome || '')
    const invalidCallOutcome = ['invalid_number', 'client_unreachable'].includes(storedOutcome)
    if (recordingUrl && !invalidCallOutcome) after(async () => {
      try {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL
        const cronSecret = process.env.CRON_SECRET
        if (!appUrl || !cronSecret) {
          console.error('Failed to trigger AI job: NEXT_PUBLIC_APP_URL or CRON_SECRET is not configured.')
          return
        }

        const response = await fetch(`${appUrl.replace(/\/$/, '')}/api/jobs/process-call`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cronSecret}`,
          },
          body: JSON.stringify({ callId: call.id }),
        })
        if (!response.ok) {
          console.error(`Failed to trigger AI job: process-call returned HTTP ${response.status}.`)
        }
      } catch (triggerError) {
        console.error('Failed to trigger AI job:', triggerError)
      }
    })
    else if (invalidCallOutcome) console.info('[ainvox-recording] AI processing skipped for invalid/unreachable client call.', { callId: call.id, outcome: storedOutcome })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Ainvox recording status webhook error:', error)
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 })
  }
}
