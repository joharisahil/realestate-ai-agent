import { after, NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

const hangup = () => NextResponse.json({ action: 'hangup' })

async function finalizeEndedFlow(request: NextRequest, leadId: string | null, agentId: string | null, agentOnly: boolean) {
  let payload: Record<string, unknown> = {}
  try {
    const contentType = (request.headers.get('content-type') || '').toLowerCase()
    const parsed = contentType.includes('application/json')
      ? await request.json()
      : Object.fromEntries((await request.formData()).entries())
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const envelope = parsed as Record<string, unknown>
      payload = envelope.data && typeof envelope.data === 'object'
        ? envelope.data as Record<string, unknown>
        : envelope
    }
  } catch (error) {
    console.warn('[ainvox-flow] Could not parse end-flow payload; using URL identifiers.', error)
  }

  const admin = createAdminClient()
  const uuid = payload.uuid || payload.callUuid || payload.call_uuid || payload.CallSid || payload.callSid
  const rawReason = [payload.hangupCause, payload.hangup_cause, payload.cause, payload.reason, payload.error, payload.message]
    .find(value => typeof value === 'string' && value.trim())
  const causeCode = payload.sipCode || payload.sip_code || payload.causeCode || payload.cause_code || payload.errorCode || payload.error_code
  const reason = [typeof rawReason === 'string' ? rawReason.trim() : '', causeCode ? `code=${String(causeCode)}` : '']
    .filter(Boolean).join(' | ') || 'Ainvox end flow completed without a client connection'

  type EndCall = {
    id: string; lead_id: string; organization_id: string; direction: string; status: string
    agent_id: string | null; client_phone: string | null; agent_phone: string | null
    agent_status: string | null; client_status: string | null; answered_at: string | null
    client_answered_at: string | null; client_attempts: number; notes: string | null
    ai_insights: Record<string, unknown> | null; recording_url: string | null; duration: number | null
    wrap_up_status: 'pending' | 'completed' | 'skipped' | null
    wrap_up_agent_id: string | null
  }
  const fields = 'id, lead_id, organization_id, direction, status, agent_id, client_phone, agent_phone, agent_status, client_status, answered_at, client_answered_at, client_attempts, notes, ai_insights, recording_url, duration, wrap_up_status, wrap_up_agent_id'
  const findActiveCall = async (filter: { uuid?: string; leadId?: string; phone?: string }) => {
    let lookup: any = admin.from('calls').select(fields).in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
    if (filter.uuid) lookup = lookup.eq('ainvox_uuid', filter.uuid)
    else if (filter.leadId) lookup = lookup.eq('lead_id', filter.leadId)
    else if (filter.phone) lookup = lookup.or(`agent_phone.eq.${filter.phone},client_phone.eq.${filter.phone}`)
    else return { data: null, error: null }
    if (agentId) lookup = lookup.eq('agent_id', agentId)
    return await lookup.order('created_at', { ascending: false }).limit(1).maybeSingle() as { data: EndCall | null; error: unknown }
  }
  let match = uuid ? await findActiveCall({ uuid: String(uuid) }) : { data: null, error: null }
  if (match.error) throw match.error
  if (!match.data && leadId) {
    match = await findActiveCall({ leadId })
    if (match.error) throw match.error
  }
  if (!match.data && (payload.phoneNumber || payload.phone_number || payload.to || payload.from)) {
    const phone = String(payload.phoneNumber || payload.phone_number || payload.to || payload.from).trim()
    match = await findActiveCall({ phone })
    if (match.error) throw match.error
  }
  const call = match.data
  if (!call) {
    console.info('[ainvox-flow] End flow had no matching active call.', { leadId, agentId, uuid: uuid || null })
    return
  }
  if (uuid) {
    const { error: uuidError } = await admin.from('calls').update({ ainvox_uuid: String(uuid) } as never).eq('id', call.id)
    if (uuidError) console.warn('[ainvox-flow] Could not store final Ainvox UUID:', uuidError)
  }

  const agentAnswered = Boolean(call.answered_at) || ['answered', 'in-progress', 'in_progress', 'completed'].includes(String(call.agent_status || '').toLowerCase()) || ['answered', 'in-progress'].includes(call.status)
  const clientAnswered = Boolean(call.client_answered_at) || ['answered', 'in-progress', 'in_progress', 'completed'].includes(String(call.client_status || '').toLowerCase())
  const clientFailure = !agentOnly && call.direction === 'outbound' && agentAnswered && !clientAnswered
  const outcome = clientFailure ? (/invalid|unallocat|non.?existent|not.?found|unknown subscriber|address incomplete/i.test(reason) || [404, 410, 484, 604].includes(Number(causeCode)) ? 'invalid_number' : 'client_unreachable') : 'completed'
  const connected = clientAnswered || (agentOnly && agentAnswered) || (call.direction === 'inbound' && agentAnswered)
  const nextStatus = clientFailure ? 'failed' : connected ? 'completed' : 'no-answer'
  const insights = clientFailure ? { ...(call.ai_insights || {}), outcome, ainvox_reason: reason } : call.ai_insights
  const terminalOutcome = clientFailure ? outcome : connected ? 'completed' : 'agent_no_answer'
  const wrapAgentId = call.agent_id || agentId
  const update: Record<string, unknown> = {
    status: nextStatus,
    ...(clientFailure ? { client_status: 'failed', client_attempts: (call.client_attempts || 0) + 1, ai_insights: insights } : {}),
    wrap_up_status: call.wrap_up_status ?? 'pending',
    ...(call.wrap_up_agent_id == null && wrapAgentId ? { wrap_up_agent_id: wrapAgentId } : {}),
    notes: `${call.notes || ''} | outcome=${terminalOutcome}${clientFailure ? `; ainvox_reason=${reason}` : ''}`,
  }
  const { error: updateError } = await admin.from('calls').update(update as never).eq('id', call.id).eq('organization_id', call.organization_id)
  if (updateError) throw updateError

  const [{ data: lead }, { data: agent }] = await Promise.all([
      admin.from('leads').select('full_name, phone').eq('id', call.lead_id).maybeSingle() as PromiseLike<{ data: { full_name: string; phone: string | null } | null }>,
      wrapAgentId ? admin.from('profiles').select('full_name').eq('id', wrapAgentId).maybeSingle() as PromiseLike<{ data: { full_name: string } | null }> : Promise.resolve({ data: null }),
  ])
  const agentName = agent?.full_name || 'Agent'
  const clientName = lead?.full_name || 'Client'
  const clientPhone = lead?.phone || call.client_phone || 'number unavailable'
  const title = clientFailure
    ? 'Call Failed — Invalid / Unreachable Client Number'
    : connected ? 'Call Completed' : 'Call Not Connected — Agent No Answer'
  const body = clientFailure
    ? `Outbound bridge answered by agent ${agentName}, but client ${clientPhone} could not be connected (Reason: ${reason}). Action: number edit needed.`
    : connected
      ? `${call.direction === 'outbound' ? 'Outbound' : 'Inbound'} call connected with ${clientName}. Duration: ${call.duration || 0}s · Agent: ${agentName}`
      : `Call to ${clientName} was not answered by the agent. No conversation was connected.`
  const { data: existing } = await admin.from('lead_activities').select('id').eq('lead_id', call.lead_id)
    .eq('organization_id', call.organization_id).eq('type', 'call').eq('title', title)
    .eq('metadata->>call_id', call.id).maybeSingle() as { data: { id: string } | null }
  const activity = { lead_id: call.lead_id, organization_id: call.organization_id, performed_by: wrapAgentId,
    type: 'call', title, body, metadata: { call_id: call.id, outcome: terminalOutcome,
      ...(clientFailure ? { ainvox_reason: reason, client_phone: clientPhone } : {}), agent_id: wrapAgentId } }
  const { error: activityError } = existing
    ? await admin.from('lead_activities').update(activity as never).eq('id', existing.id)
    : await admin.from('lead_activities').insert(activity as never)
  if (activityError) throw activityError

  if (connected && nextStatus === 'completed' && call.recording_url) {
    after(async () => {
      try {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '')
        const cronSecret = process.env.CRON_SECRET
        if (!appUrl || !cronSecret) throw new Error('NEXT_PUBLIC_APP_URL or CRON_SECRET is not configured.')
        const response = await fetch(`${appUrl}/api/jobs/process-call`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cronSecret}` },
          body: JSON.stringify({ callId: call.id }),
        })
        if (!response.ok) console.error('[ainvox-flow] AI job returned HTTP status:', response.status)
      } catch (error) {
        console.error('[ainvox-flow] Failed to trigger AI job after completed flow:', error)
      }
    })
  }
  console.info('[ainvox-flow] Finalized end flow.', { callId: call.id, status: nextStatus, outcome: terminalOutcome })
}

async function handleFlowRequest(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const type = searchParams.get('type')
  const leadId = searchParams.get('leadId')
  const agentId = searchParams.get('agentId')

  if (type === 'end') {
    await finalizeEndedFlow(request, leadId, agentId, searchParams.get('agentOnly') === 'true')
    return hangup()
  }
  if (type === 'inbound_bridge') {
    if (!leadId) return hangup()
    const admin = createAdminClient()
    const { data: lead, error } = await admin.from('leads')
      .select('id, organization_id, phone, assigned_to')
      .eq('id', leadId)
      .maybeSingle() as { data: { id: string; organization_id: string; phone: string | null; assigned_to: string | null } | null; error: unknown }
    if (error || !lead?.phone) return hangup()

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')
    const callerId = process.env.AINVOX_CALLER_ID?.trim()
    if (!appUrl || !callerId) return hangup()
    const responseJson = {
      action: 'Dial',
      callerId,
      numbers: [lead.phone],
      timeout: 30,
      record: 'true',
      recordStatusUrl: `${appUrl}/api/webhooks/ainvox/recording-status`,
      callStatusUrl: `${appUrl}/api/webhooks/ainvox/status?leg=client`,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end&leadId=${encodeURIComponent(lead.id)}${lead.assigned_to ? `&agentId=${encodeURIComponent(lead.assigned_to)}` : ''}`,
    }
    console.log('Returning Inbound Bridge JSON:', JSON.stringify(responseJson))
    return NextResponse.json(responseJson)
  }
  if (type === 'followup') {
    const followupId = searchParams.get('followupId')
    if (!followupId) return hangup()

    const admin = createAdminClient()
    const { data: followup, error: followupError } = await admin
      .from('followups')
      .select('id, lead_id, assigned_to, notes')
      .eq('id', followupId)
      .eq('type', 'call')
      .maybeSingle() as { data: { id: string; lead_id: string; assigned_to: string | null; notes: string | null } | null; error: unknown }
    if (followupError || !followup?.assigned_to) return hangup()

    const { data: lead } = await admin.from('leads').select('full_name').eq('id', followup.lead_id)
      .maybeSingle() as { data: { full_name: string } | null }
    const { data: agent } = await admin.from('profiles').select('phone').eq('id', followup.assigned_to)
      .maybeSingle() as { data: { phone: string | null } | null }
    const propertyName = followup.notes?.match(/(?:property|listing)\s*:\s*(.+)/i)?.[1]?.trim() ?? null
    // These values will be used by the IVR prompt once audio playback is added.
    void lead?.full_name
    void propertyName
    if (!agent?.phone) return hangup()

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
    const callerId = process.env.AINVOX_CALLER_ID
    if (!callerId) return hangup()
    return NextResponse.json({
      action: 'Dial',
      callerId,
      numbers: [agent.phone],
      timeout: 25,
      record: 'true',
      recordStatusUrl: `${appUrl}/api/webhooks/ainvox/recording-status`,
      callStatusUrl: `${appUrl}/api/webhooks/ainvox/status?leg=agent`,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end&leadId=${encodeURIComponent(followup.lead_id)}&agentId=${encodeURIComponent(followup.assigned_to)}&agentOnly=true`,
    })
  }

  if (!leadId || (type !== 'agent' && type !== 'bridge')) {
    return NextResponse.json({ action: 'hangup' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data: lead, error } = await admin
    .from('leads')
    .select('id, phone, organization_id, assigned_to')
    .eq('id', leadId)
    .maybeSingle() as { data: { id: string; phone: string; organization_id: string; assigned_to: string | null } | null; error: unknown }

  if (error || !lead) return hangup()

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
  const callerId = process.env.AINVOX_CALLER_ID
  if (!callerId) return hangup()
  const recordStatusUrl = `${appUrl}/api/webhooks/ainvox/recording-status`
  const callStatusUrl = `${appUrl}/api/webhooks/ainvox/status`

  if (type === 'agent') {
    const targetAgentId = agentId || lead.assigned_to
    if (!targetAgentId) return hangup()
    const { data: agent } = await admin
      .from('profiles')
      .select('phone')
      .eq('id', targetAgentId)
      .eq('organization_id', lead.organization_id)
      .eq('is_active', true)
      .maybeSingle() as { data: { phone: string | null } | null }

    if (!agent?.phone) return hangup()
    return NextResponse.json({
      action: 'Dial',
      callerId,
      numbers: [agent.phone],
      timeout: 25,
      record: 'true',
      recordStatusUrl,
      callStatusUrl: `${callStatusUrl}?leg=agent`,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=bridge&leadId=${encodeURIComponent(lead.id)}`,
    })
  }

  if (!lead.phone) return hangup()
  return NextResponse.json({
    action: 'Dial',
    callerId,
    numbers: [lead.phone],
    timeout: 25,
    record: 'true',
    recordStatusUrl,
    callStatusUrl: `${callStatusUrl}?leg=client`,
    flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end&leadId=${encodeURIComponent(lead.id)}${(agentId || lead.assigned_to) ? `&agentId=${encodeURIComponent(agentId || lead.assigned_to!)}` : ''}`,
  })
}

export async function POST(request: NextRequest) {
  try {
    return await handleFlowRequest(request)
  } catch (error) {
    console.error('WEBHOOK CRASH:', error)
    return NextResponse.json({ error: 'Internal Error' }, { status: 200 })
  }
}
