import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeIndiaPhone } from '@/lib/phone'
import { enqueueLead } from '@/services/queue.service'
import { sendAfterHoursCallQueueTemplate, sendInboundWelcomeWhatsApp } from '@/services/whatsapp/whatsapp.service'
import { initiateAinvoxCall } from '@/services/ainvox.service'
import {
  checkLifecycleTriggerForLead,
  ensureInitialLifecycle,
  startNewLifecycleForLead,
} from '@/services/lead-lifecycle.service'

type InboundPayload = Record<string, unknown>
type OrgSettings = {
  office_address?: string | null
  office_map_url?: string | null
  ainvox_inbound_number?: string | null
  [key: string]: unknown
}
type BranchRouting = { id: string; name: string; phone: string | null; is_default: boolean }
type InboundAgent = {
  id: string
  full_name: string
  phone: string | null
  routing_priority: number
  branch_id: string | null
  is_active: boolean
  is_available: boolean
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  const digits = trimmed.replace(/\D/g, '')
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null
}

function samePhone(left: string, right: string) {
  const a = left.replace(/\D/g, '')
  const b = right.replace(/\D/g, '')
  return a === b || a.endsWith(b) || b.endsWith(a)
}

function setCallNotPicked(metadata: Record<string, unknown> | null, callId: string, reason: string) {
  return { ...(metadata || {}), call_not_picked: true, call_not_picked_at: new Date().toISOString(), call_not_picked_reason: reason, call_not_picked_call_id: callId }
}

async function createCallBack(admin: any, values: { leadId: string; organizationId: string; branchId: string | null; agentId: string | null; lifecycleId: string | null; dueAt: string; notes: string }) {
  const { error } = await admin.from('followups').insert({
    organization_id: values.organizationId, branch_id: values.branchId, lead_id: values.leadId,
    assigned_to: values.agentId, type: 'call', status: 'pending', due_at: values.dueAt,
    notes: values.notes, lifecycle_id: values.lifecycleId,
  } as never)
  if (error) console.error('[ainvox-inbound] Could not create Call Back follow-up:', error)
}

async function notifyUsers(admin: any, organizationId: string, userIds: string[], title: string, body: string, data: Record<string, unknown>) {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)))
  if (!uniqueIds.length) return
  const { error } = await admin.from('notifications').insert(uniqueIds.map(userId => ({
    organization_id: organizationId, user_id: userId, type: 'call_missed', title, body, read: false, data,
  })) as never)
  if (error) console.error('[ainvox-inbound] Could not create call notification:', error)
}

async function parsePayload(request: NextRequest): Promise<InboundPayload> {
  const contentType = (request.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('application/json')) {
    const payload: unknown = await request.json()
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Expected a JSON object.')
    return payload as InboundPayload
  }
  if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    return Object.fromEntries((await request.formData()).entries())
  }
  throw new Error('Unsupported Content-Type.')
}

function nestedPayload(payload: InboundPayload): InboundPayload {
  return payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? payload.data as InboundPayload
    : payload
}

async function handleInbound(request: NextRequest) {
  const payload = nestedPayload(await parsePayload(request))
  console.log('1. Payload parsed:', payload)
  const rawCallerPhone = normalizePhone(payload.callerId || payload.caller_id || payload.from || payload.from_number || payload.caller || payload.callerNumber || payload.caller_number || payload.phone)
  const callerPhone = rawCallerPhone ? normalizeIndiaPhone(rawCallerPhone) : null
  console.log('2. Caller Phone:', callerPhone)
  const dialedNumber = normalizePhone(payload.phoneNumber || payload.phone_number || payload.to || payload.to_number || payload.calledNumber || payload.called_number || payload.virtualNumber || payload.destination || payload.did)
  console.log('3. Dialed Number:', dialedNumber)
  if (!callerPhone) return NextResponse.json({ error: 'A valid caller phone number is required.' }, { status: 400 })

  const admin = createAdminClient()
  let organization: { id: string; settings: OrgSettings | null } | null = null
  if (dialedNumber) {
    const { data: organizations, error } = await admin.from('organizations').select('id, settings').eq('is_active', true) as {
      data: Array<{ id: string; settings: OrgSettings | null }> | null; error: unknown
    }
    if (error) throw error
    organization = (organizations || []).find((item) => {
      const inboundNumber = normalizePhone(item.settings?.ainvox_inbound_number)
      return inboundNumber ? samePhone(inboundNumber, dialedNumber) : false
    }) || null
  }
  console.log('4. Organization found:', organization?.id)
  if (!organization) {
    return NextResponse.json({ action: 'hangup', error: 'Inbound number is not mapped to an organization.' }, { status: 200 })
  }

  const { data: branches, error: branchError } = await admin.from('branches')
    .select('id, name, phone, is_default')
    .eq('organization_id', organization.id)
    .eq('is_active', true) as { data: BranchRouting[] | null; error: unknown }
  if (branchError) throw branchError
  const mappedBranch = dialedNumber
    ? (branches || []).find((branch) => {
      const branchNumber = normalizePhone(branch.phone)
      return branchNumber ? samePhone(branchNumber, dialedNumber) : false
    }) || null
    : null
  const defaultBranch = (branches || []).find((branch) => branch.is_default) || null
  // New callers start in the organization's default branch. The dialed branch
  // mapping is retained as a fallback only for organizations without a default.
  const newLeadBranch = defaultBranch || mappedBranch || (branches || [])[0] || null
  if (!newLeadBranch) throw new Error('No active default branch is configured for inbound lead creation.')
  const usedDefaultBranchFallback = !defaultBranch

  const callerDigits = callerPhone.replace(/\D/g, '')
  const { data: existing, error: leadLookupError } = await admin.from('leads')
    .select('id, organization_id, branch_id, full_name, phone, assigned_to, metadata, source')
    .eq('organization_id', organization.id)
    .order('created_at', { ascending: false })
    .or(`phone.eq.${callerPhone},phone.eq.${callerDigits},phone.eq.+${callerDigits}`)
    .limit(1).maybeSingle() as {
      data: { id: string; organization_id: string; branch_id: string | null; full_name: string; phone: string | null; assigned_to: string | null; metadata: Record<string, unknown> | null; source: string } | null
      error: unknown
    }
  if (leadLookupError) throw leadLookupError

  let lead = existing
  if (!lead) {
    const safeName = String(payload.name || payload.fullName || payload.full_name || '').trim().slice(0, 120) || 'Inbound Caller'
    const { data, error } = await admin.from('leads').insert({
      organization_id: organization.id,
      branch_id: newLeadBranch.id,
      full_name: safeName,
      phone: callerPhone,
      source: 'inbound',
      status: 'new',
      priority: 'medium',
      metadata: {
        source: 'inbound_call',
        requires_review: true,
        inbound_call_received_at: new Date().toISOString(),
      },
    } as never).select('id, organization_id, branch_id, full_name, phone, assigned_to, metadata, source').single() as {
      data: typeof existing; error: unknown
    }
    if (error || !data) throw error || new Error('Could not create an inbound caller lead.')
    lead = data
  }
  if (!lead) throw new Error('Inbound caller lead could not be resolved.')

  // Existing customers keep their existing branch. New leads were assigned to
  // the dialed-number mapping or default branch above.
  let leadBranchId = existing ? lead.branch_id : newLeadBranch.id

  let lifecycleId: string | null = null
  try {
    if (existing) {
      const trigger = await checkLifecycleTriggerForLead(lead.id)
      lifecycleId = trigger.shouldStartNew
        ? await startNewLifecycleForLead(lead.id, trigger.reason, lead.assigned_to)
        : await ensureInitialLifecycle(lead.id, organization.id, lead.assigned_to)
    } else {
      lifecycleId = await ensureInitialLifecycle(lead.id, organization.id, lead.assigned_to)
    }
  } catch (lifecycleError) {
    console.error('[ainvox-inbound] Could not initialize lead lifecycle; continuing inbound routing:', lifecycleError)
  }
  const { error: inboundActivityError } = await admin.from('lead_activities').insert({
    lead_id: lead.id,
    organization_id: organization.id,
    lifecycle_id: lifecycleId,
    performed_by: null,
    type: 'call',
    title: `Inbound call received from ${callerPhone}`,
    body: 'Client called the office.',
  } as never)
  if (inboundActivityError) console.error('[ainvox-inbound] Could not log inbound call activity:', inboundActivityError)
  if (!existing && usedDefaultBranchFallback) {
    const { error: fallbackActivityError } = await admin.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: organization.id,
      lifecycle_id: lifecycleId,
      performed_by: null,
      type: 'note',
      title: 'Inbound lead assigned to fallback branch',
      body: `No default branch is configured. The inbound lead was assigned to ${newLeadBranch.name} (${newLeadBranch.id}) as the organization fallback. Please verify the branch mapping.`,
      metadata: { dialed_number: dialedNumber, branch_id: newLeadBranch.id, reason: 'default_branch_missing' },
    } as never)
    if (fallbackActivityError) console.error('[ainvox-inbound] Could not log default branch fallback:', fallbackActivityError)
  }

  // Cancel an open queued item for this caller, including one the dispatcher has
  // claimed but has not yet started dialing. Existing follow-ups remain untouched.
  const { data: openQueueItems, error: queueLookupError } = await admin.from('call_queue')
    .select('id')
    .eq('organization_id', organization.id)
    .eq('lead_id', lead.id)
    .in('status', ['pending', 'processing']) as {
      data: Array<{ id: string }> | null
      error: unknown
    }
  if (queueLookupError) {
    console.error('[ainvox-inbound] Could not check for queued lead:', queueLookupError)
  } else if (openQueueItems?.length) {
    const queueIds = openQueueItems.map(item => item.id)
    const { data: removedQueueItems, error: queueUpdateError } = await admin.from('call_queue')
      .update({ status: 'completed' } as never)
      .eq('organization_id', organization.id)
      .eq('lead_id', lead.id)
      .in('id', queueIds)
      .in('status', ['pending', 'processing'])
      .select('id') as { data: Array<{ id: string }> | null; error: unknown }

    if (queueUpdateError) {
      console.error('[ainvox-inbound] Could not remove caller from the call queue:', queueUpdateError)
    } else if (removedQueueItems?.length) {
      const { error: queueActivityError } = await admin.from('lead_activities').insert({
        lead_id: lead.id,
        organization_id: organization.id,
        lifecycle_id: lifecycleId,
        performed_by: null,
        type: 'note',
        title: 'Client called inbound. Removed from call queue.',
        body: 'Removed from queue because client called inbound.',
        metadata: { queue_ids: removedQueueItems.map(item => item.id), reason: 'inbound_call' },
      } as never)
      if (queueActivityError) console.error('[ainvox-inbound] Could not log call queue removal:', queueActivityError)
      console.log('[ainvox-inbound] Removed inbound caller from call queue:', { leadId: lead.id, queueIds: removedQueueItems.map(item => item.id) })
    }
  }

  const busyCallStatuses = ['initiated', 'ringing', 'answered', 'in-progress']
  const busyAfter = new Date(Date.now() - 30 * 60 * 1000).toISOString()
  const getBusyAgentIds = async (branchId: string | null) => {
    let busyQuery: any = admin.from('calls').select('agent_id')
      .eq('organization_id', organization.id).in('status', busyCallStatuses)
      .gt('created_at', busyAfter).not('agent_id', 'is', null)
    busyQuery = branchId ? busyQuery.eq('branch_id', branchId) : busyQuery.is('branch_id', null)
    const { data, error } = await busyQuery as { data: Array<{ agent_id: string | null }> | null; error: unknown }
    if (error) throw error
    return new Set((data || []).map((call) => call.agent_id).filter((id): id is string => Boolean(id)))
  }
  let agent: InboundAgent | null = null
  let routingEscalated = false
  let resolvedAgentId: string | null = null

  if (existing) {
    const busyAgentIds = await getBusyAgentIds(leadBranchId)
    // Existing callers stay with their own assigned/last-interacting agent.
    resolvedAgentId = lead.assigned_to
    if (!resolvedAgentId) {
      const { data: lastCall, error: lastCallError } = await admin.from('calls')
        .select('agent_id').eq('organization_id', organization.id).eq('lead_id', lead.id)
        .not('agent_id', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle() as {
          data: { agent_id: string | null } | null; error: unknown
        }
      if (lastCallError) throw lastCallError
      resolvedAgentId = lastCall?.agent_id || null
    }
    if (!resolvedAgentId) {
      const { data: lastCallActivity, error: activityLookupError } = await admin.from('lead_activities')
        .select('performed_by').eq('organization_id', organization.id).eq('lead_id', lead.id).eq('type', 'call')
        .not('performed_by', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle() as {
          data: { performed_by: string | null } | null; error: unknown
        }
      if (activityLookupError) throw activityLookupError
      resolvedAgentId = lastCallActivity?.performed_by || null
    }
    if (resolvedAgentId) {
      const { data: resolvedAgent, error: resolvedAgentError } = await admin.from('profiles')
        .select('id, full_name, phone, routing_priority, branch_id, is_active, is_available')
        .eq('id', resolvedAgentId).eq('organization_id', organization.id).maybeSingle() as {
          data: InboundAgent | null; error: unknown
        }
      if (resolvedAgentError) throw resolvedAgentError
      if (resolvedAgent && resolvedAgent.branch_id === leadBranchId && resolvedAgent.is_active && resolvedAgent.is_available && resolvedAgent.phone && !busyAgentIds.has(resolvedAgent.id)) {
        agent = resolvedAgent
      }
    }
  } else {
    const getAvailableAgents = async (branchId: string | null) => {
      const busyAgentIds = await getBusyAgentIds(branchId)
      let query: any = admin.from('profiles')
        .select('id, full_name, phone, routing_priority, branch_id, is_active, is_available')
        .eq('organization_id', organization.id).eq('is_active', true).eq('is_available', true).not('phone', 'is', null)
        .order('routing_priority', { ascending: true })
      query = branchId ? query.eq('branch_id', branchId) : query.is('branch_id', null)
      const { data, error } = await query as { data: InboundAgent[] | null; error: unknown }
      if (error) throw error
      return (data || []).filter((candidate) => !busyAgentIds.has(candidate.id))
    }
    const defaultAgents = await getAvailableAgents(defaultBranch?.id ?? newLeadBranch.id)
    agent = defaultAgents[0] || null
    if (!agent) {
      const otherBranches = (branches || []).filter(branch => branch.id !== (defaultBranch?.id ?? newLeadBranch.id))
      for (const branch of otherBranches) {
        const candidates = await getAvailableAgents(branch.id)
        if (candidates[0]) {
          agent = candidates[0]
          routingEscalated = true
          break
        }
      }
    }
  }
  console.log("5. Available Agent:", agent ? agent.id : 'NONE')
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')
  const callerId = process.env.AINVOX_CALLER_ID?.trim()

  if (agent && callerId && appUrl) {
    // Use the call UUID from the original inbound webhook. Recording-status
    // callbacks may carry a different recording UUID and must not be used here.
    const callUuid = typeof payload.uuid === 'string'
      ? payload.uuid
      : typeof payload.call_uuid === 'string'
        ? payload.call_uuid
        : typeof payload.callUuid === 'string'
          ? payload.callUuid
          : null
    console.log('Inserting call row with ainvox_uuid:', callUuid)
    if (!callUuid) throw new Error('Ainvox inbound payload did not include the original call UUID.')
    if (!existing && routingEscalated) {
      const branchName = (branches || []).find(branch => branch.id === agent.branch_id)?.name || 'another branch'
      const { error: escalationActivityError } = await admin.from('lead_activities').insert({
        lead_id: lead.id, organization_id: organization.id, lifecycle_id: lifecycleId, performed_by: agent.id,
        type: 'assignment', title: 'Inbound call routing escalated to another branch',
        body: `No available agent was found in the default branch. ${agent.full_name} in ${branchName} was selected for escalation; assignment is recorded if the agent answers.`,
        metadata: { outcome: 'inbound_branch_escalated', from_branch_id: leadBranchId, to_branch_id: agent.branch_id, agent_id: agent.id },
      } as never)
      if (escalationActivityError) console.error('[ainvox-inbound] Could not log branch escalation:', escalationActivityError)
    }
    const { data: insertedCall, error: callInsertError } = await admin.from('calls').insert({
      organization_id: organization.id,
      lead_id: lead.id,
      agent_id: agent.id,
      lifecycle_id: lifecycleId,
      agent_phone: agent.phone,
      client_phone: callerPhone,
      branch_id: routingEscalated ? agent.branch_id : leadBranchId,
      direction: 'inbound',
      status: 'initiated',
      ainvox_uuid: callUuid,
      agent_status: 'initiated',
      client_status: null,
      notes: existing
        ? 'Inbound existing-lead call; resolved assigned/last-interacting agent only.'
        : routingEscalated
          ? 'Inbound new caller; default branch had no available agent; escalated to another branch.'
          : 'Inbound new caller; routed to default branch.',
    } as never).select('id, ainvox_uuid').single() as {
      data: { id: string; ainvox_uuid: string } | null
      error: unknown
    }
    if (callInsertError || !insertedCall) {
      console.error('[ainvox-inbound] Could not create call log:', callInsertError)
      throw callInsertError || new Error('Inbound call row was not created.')
    }
    console.log('[ainvox-inbound] Call row created:', insertedCall.id, insertedCall.ainvox_uuid)
    console.log('6. Reached Dial Logic!')
    const responsePayload = {
      action: 'Dial',
      callerId,
      numbers: [agent.phone],
      timeout: 30,
      record: 'true',
      recordStatusUrl: `${appUrl}/api/webhooks/ainvox/recording-status`,
      callStatusUrl: `${appUrl}/api/webhooks/ainvox/status?leg=agent`,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=inbound_bridge&leadId=${encodeURIComponent(lead.id)}`,
    }
    console.log("🚨 INBOUND FLOW JSON RETURNED:", JSON.stringify(responsePayload, null, 2))
    return NextResponse.json(responsePayload)
  }

  if (agent && !callerId) console.error('[ainvox-inbound] Agent is available but AINVOX_CALLER_ID is not configured.')
  if (agent && callerId && !appUrl) console.error('[ainvox-inbound] Agent is available but NEXT_PUBLIC_APP_URL is not configured.')
  if (agent && (!callerId || !appUrl)) {
    return NextResponse.json({ action: 'hangup', error: 'Inbound routing callback settings are incomplete.' }, { status: 200 })
  }
  const noAnswerCallId = randomUUID()
  const noAnswerOutcome = existing ? 'agent_no_answer_existing_lead' : 'agent_no_answer_branch_exhausted'
  const { error: noAnswerCallError } = await admin.from('calls').insert({
    id: noAnswerCallId,
    organization_id: organization.id,
    branch_id: leadBranchId,
    lead_id: lead.id,
    agent_id: resolvedAgentId,
    direction: 'inbound',
    status: 'no-answer',
    agent_status: 'no-answer',
    agent_attempts: 1,
    client_phone: callerPhone,
    notes: `Inbound call outcome=${noAnswerOutcome}; agent did not answer.`,
  } as never)
  if (noAnswerCallError) console.error('[ainvox-inbound] Could not save no-answer call outcome:', noAnswerCallError)

  const notPickedMetadata = setCallNotPicked(lead.metadata, noAnswerCallId, noAnswerOutcome)
  const { error: flagError } = await admin.from('leads').update({ metadata: notPickedMetadata } as never)
    .eq('id', lead.id).eq('organization_id', organization.id)
  if (flagError) console.error('[ainvox-inbound] Could not set Call Not Picked flag:', flagError)

  let callbackAgentId: string | null = null
  let callbackAgentName = 'branch admin'
  let notificationUserIds: string[] = []
  if (existing) {
    callbackAgentId = resolvedAgentId
    notificationUserIds = resolvedAgentId ? [resolvedAgentId] : []
    const { data: targetAgent } = resolvedAgentId ? await admin.from('profiles').select('full_name')
      .eq('id', resolvedAgentId).eq('organization_id', organization.id).maybeSingle() as { data: { full_name: string } | null } : { data: null }
    callbackAgentName = targetAgent?.full_name || 'assigned agent'
  } else {
    const { data: admins, error: adminsError } = await admin.from('profiles')
      .select('id, full_name, role, branch_id, is_active')
      .eq('organization_id', organization.id).eq('branch_id', defaultBranch?.id ?? newLeadBranch.id)
      .eq('is_active', true).in('role', ['admin', 'sales_manager'])
      .order('routing_priority', { ascending: true }) as { data: Array<{ id: string; full_name: string; role: string; branch_id: string | null; is_active: boolean }> | null; error: unknown }
    if (adminsError) console.error('[ainvox-inbound] Could not find default-branch admins:', adminsError)
    let callbackAdmin = admins?.[0] || null
    if (!callbackAdmin) {
      const { data: superadmins } = await admin.from('profiles').select('id, full_name, role, branch_id, is_active')
        .eq('organization_id', organization.id).eq('role', 'superadmin').eq('is_active', true)
        .order('routing_priority', { ascending: true }).limit(1) as { data: Array<{ id: string; full_name: string; role: string; branch_id: string | null; is_active: boolean }> | null }
      callbackAdmin = superadmins?.[0] || null
    }
    if (!callbackAdmin) {
      const { data: fallbackAgent } = await admin.from('profiles').select('id, full_name, role, branch_id, is_active')
        .eq('organization_id', organization.id).eq('branch_id', newLeadBranch.id).eq('is_active', true)
        .order('routing_priority', { ascending: true }).limit(1).maybeSingle() as { data: { id: string; full_name: string; role: string; branch_id: string | null; is_active: boolean } | null }
      callbackAdmin = fallbackAgent
    }
    callbackAgentId = callbackAdmin?.id || null
    callbackAgentName = callbackAdmin?.full_name || 'default-branch admin'
    notificationUserIds = admins?.length ? admins.map(item => item.id) : (callbackAdmin ? [callbackAdmin.id] : [])
  }

  const activityTitle = existing
    ? 'Call Not Connected — Agent No Answer'
    : notificationUserIds.length
      ? 'Call Not Connected — No Agent Available (Admin Notified)'
      : 'Call Not Connected — No Agent Available'
  const activityBody = existing
    ? `Bridge call to agent ${callbackAgentName} was not answered within 30s. Client ${lead.full_name} was not connected. Action: Marked missed, Call Back follow-up created, no reassignment.`
    : `No agent answered in any branch. Default-branch admin ${callbackAgentName} notified. Lead flagged Call Not Picked.`
  const { error: outcomeActivityError } = await admin.from('lead_activities').insert({
    lead_id: lead.id, organization_id: organization.id, lifecycle_id: lifecycleId,
    performed_by: callbackAgentId, type: 'call', title: activityTitle, body: activityBody,
    metadata: { call_id: noAnswerCallId, outcome: noAnswerOutcome, caller_phone: callerPhone, ring_timeout_seconds: 30 },
  } as never)
  if (outcomeActivityError) console.error('[ainvox-inbound] Could not log no-answer outcome:', outcomeActivityError)

  const callbackDueAt = new Date(Date.now() + 5 * 60 * 1000).toISOString()
  await createCallBack(admin, {
    leadId: lead.id, organizationId: organization.id, branchId: existing ? leadBranchId : newLeadBranch.id,
    agentId: callbackAgentId, lifecycleId, dueAt: callbackDueAt,
    notes: existing
      ? `Call Back: inbound client call was not answered by ${callbackAgentName}. Keep assigned to this agent; do not reassign.`
      : `Call Back: inbound caller ${callerPhone} was not answered by any branch. Escalated to ${callbackAgentName}.`,
  })
  if (notificationUserIds.length) await notifyUsers(
    admin, organization.id, notificationUserIds,
    existing ? 'Inbound call not picked' : 'Inbound call needs branch admin attention',
    `${lead.full_name} (${callerPhone}) called at ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date())}. ${activityTitle}.`,
    { lead_id: lead.id, call_id: noAnswerCallId, outcome: noAnswerOutcome },
  )

  const busyMessageUrl = process.env.AINVOX_BUSY_MESSAGE_URL
  if (!existing && busyMessageUrl && /^https:\/\//i.test(busyMessageUrl) && appUrl) {
    const responseJson = { action: 'play', url: busyMessageUrl, flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end` }
    console.log('Returning Inbound Flow JSON:', JSON.stringify(responseJson))
    return NextResponse.json(responseJson)
  }
  if (!existing) {
    const fallbackMessage = await sendAfterHoursCallQueueTemplate(lead.phone || callerPhone, lead.full_name, 'as soon as an agent is available')
    if (!fallbackMessage.success) console.error('[ainvox-inbound] Admin-notified caller WhatsApp failed:', fallbackMessage.error)
  } else {
    const welcome = await sendInboundWelcomeWhatsApp(lead.phone || callerPhone, organization.settings?.office_map_url || organization.settings?.office_address || null, 'reply here to arrange a callback with your assigned agent')
    if (!welcome.success) console.error('[ainvox-inbound] Existing caller no-answer WhatsApp failed:', welcome.error)
  }
  const responseJson = { action: 'hangup' }
  console.log('Returning Inbound Flow JSON:', JSON.stringify(responseJson))
  return NextResponse.json(responseJson)
}

export async function POST(request: NextRequest) {
  console.log('[ainvox-inbound] Webhook hit:', request.url)
  try {
    return await handleInbound(request)
  } catch (error) {
    console.error('[ainvox-inbound] Webhook failed:', JSON.stringify(error, null, 2))
    if (error instanceof Error) console.error('[ainvox-inbound] Error details:', error.message, error.stack)
    return NextResponse.json({ action: 'hangup', error: 'Inbound call could not be routed.' }, { status: 200 })
  }
}
