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
    const agentPhoneValue = data.phoneNumber || data.phone_number || data.to
    const phoneNumber = typeof agentPhoneValue === 'string' ? agentPhoneValue.trim() : ''
    const recordingObject = data.recording && typeof data.recording === 'object' ? data.recording : null
    const recordingUrl = toPlaybackUrl(
      data.signedUrl || data.signed_url || data.recordingUrl || data.recording_url || recordingObject?.url ||
      data.filePath || data.file_path || data.recordingPath || data.recording_path || data.path || recordingObject?.path || data.recording
    )

    if (!recordingUrl) {
      console.warn('[ainvox-recording] recording_url is null; AI processing cannot be triggered.', { phoneNumber })
    }
    if (!phoneNumber || !recordingUrl) {
      return NextResponse.json({ error: 'Call phone number and recording URL/path are required.' }, { status: 400 })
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
      created_at: string
      agent_id: string | null
      wrap_up_status: 'pending' | 'completed' | 'skipped' | null
      wrap_up_agent_id: string | null
    }
    let call: MatchedCall | null = null
    for (let attempt = 0; attempt <= 3; attempt++) {
      const organizationIsValid = typeof payloadOrganizationId === 'string' && /^[0-9a-f-]{36}$/i.test(payloadOrganizationId)
      const inboundMatches: MatchedCall[] = []

      let inboundByPhone = admin.from('calls')
        .select('id, lead_id, organization_id, status, direction, answered_at, created_at, agent_id, wrap_up_status, wrap_up_agent_id')
        .eq('agent_phone', phoneNumber)
        .eq('direction', 'inbound')
        .gte('created_at', cutoff)
      if (organizationIsValid) inboundByPhone = inboundByPhone.eq('organization_id', payloadOrganizationId)
      const { data: directInboundCall, error: directInboundError } = await inboundByPhone
        .order('created_at', { ascending: false }).limit(1).maybeSingle() as {
          data: MatchedCall | null
          error: unknown
        }
      if (directInboundError) throw directInboundError
      if (directInboundCall) inboundMatches.push(directInboundCall)

      let agentQuery = admin.from('profiles').select('id').eq('phone', phoneNumber)
      if (organizationIsValid) agentQuery = agentQuery.eq('organization_id', payloadOrganizationId)
      const { data: matchingAgents, error: agentLookupError } = await agentQuery as {
        data: Array<{ id: string }> | null
        error: unknown
      }
      if (agentLookupError) throw agentLookupError
      const matchingAgentIds = (matchingAgents || []).map((agent) => agent.id)

      if (matchingAgentIds.length > 0) {
        let inboundByAgent = admin.from('calls')
          .select('id, lead_id, organization_id, status, direction, answered_at, created_at, agent_id, wrap_up_status, wrap_up_agent_id')
          .in('agent_id', matchingAgentIds)
          .eq('direction', 'inbound')
          .gte('created_at', cutoff)
        if (organizationIsValid) inboundByAgent = inboundByAgent.eq('organization_id', payloadOrganizationId)
        const { data: agentInboundCall, error: agentInboundError } = await inboundByAgent
          .order('created_at', { ascending: false }).limit(1).maybeSingle() as {
            data: MatchedCall | null
            error: unknown
          }
        if (agentInboundError) throw agentInboundError
        if (agentInboundCall) inboundMatches.push(agentInboundCall)
      }

      call = inboundMatches.sort((left, right) =>
        new Date(right.created_at).getTime() - new Date(left.created_at).getTime()
      )[0] || null

      if (!call) {
        let leadQuery = admin.from('leads').select('id').eq('phone', phoneNumber)
        if (organizationIsValid) leadQuery = leadQuery.eq('organization_id', payloadOrganizationId)
        const { data: matchingLeads, error: leadLookupError } = await leadQuery as {
          data: Array<{ id: string }> | null
          error: unknown
        }
        if (leadLookupError) throw leadLookupError
        const leadIds = (matchingLeads || []).map((lead) => lead.id)
        if (leadIds.length > 0) {
          let outboundQuery = admin.from('calls')
            .select('id, lead_id, organization_id, status, direction, answered_at, created_at, agent_id, wrap_up_status, wrap_up_agent_id')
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
      if (call || attempt === 3) break
      console.warn(`[ainvox-recording] Call row not found yet; retry ${attempt + 1}/3.`, { phoneNumber })
      await new Promise(resolve => setTimeout(resolve, 1_000))
    }
    if (!call) {
      console.warn('[ainvox-recording] No recent call row after retries; accepting webhook for later retry.', { phoneNumber })
      return NextResponse.json({ success: true, pending: true, reason: 'call_not_ready' })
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

    if (recordingUrl) after(async () => {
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

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Ainvox recording status webhook error:', error)
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 })
  }
}
