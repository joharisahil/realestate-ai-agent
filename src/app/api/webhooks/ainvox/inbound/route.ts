import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { enqueueLead } from '@/services/queue.service'
import { sendInboundWelcomeWhatsApp } from '@/services/whatsapp/whatsapp.service'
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
type BranchRouting = { id: string; phone: string | null; is_default: boolean }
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
  const callerPhone = normalizePhone(payload.callerId || payload.caller_id || payload.from || payload.from_number || payload.caller || payload.callerNumber || payload.caller_number || payload.phone)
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
    .select('id, phone, is_default')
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
  const newLeadBranch = mappedBranch || defaultBranch
  if (!newLeadBranch) throw new Error('No active default branch is configured for inbound lead creation.')
  const usedDefaultBranchFallback = !mappedBranch

  const callerDigits = callerPhone.replace(/\D/g, '')
  const { data: existing, error: leadLookupError } = await admin.from('leads')
    .select('id, organization_id, full_name, phone, assigned_to, metadata')
    .eq('organization_id', organization.id)
    .order('created_at', { ascending: false })
    .or(`phone.eq.${callerPhone},phone.eq.${callerDigits},phone.eq.+${callerDigits}`)
    .limit(1).maybeSingle() as {
      data: { id: string; organization_id: string; full_name: string; phone: string | null; assigned_to: string | null; metadata: Record<string, unknown> | null } | null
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
      source: 'inbound_call',
      status: 'new',
      priority: 'medium',
      metadata: {
        source: 'inbound_call',
        requires_review: true,
        inbound_call_received_at: new Date().toISOString(),
      },
    } as never).select('id, organization_id, branch_id, full_name, phone, assigned_to, metadata').single() as {
      data: typeof existing; error: unknown
    }
    if (error || !data) throw error || new Error('Could not create an inbound caller lead.')
    lead = data
  }
  if (!lead) throw new Error('Inbound caller lead could not be resolved.')

  // Existing customers keep their existing branch. New leads were assigned to
  // the dialed-number mapping or default branch above.
  const leadBranchId = existing ? (await admin.from('leads').select('branch_id').eq('id', lead.id).eq('organization_id', organization.id).maybeSingle() as { data: { branch_id: string | null } | null }).data?.branch_id ?? null : newLeadBranch.id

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
      title: 'Inbound lead assigned to default branch',
      body: `The dialed inbound number ${dialedNumber || '(not provided)'} was not mapped to an active branch. The lead was assigned to the default branch (${newLeadBranch.id}). Please verify the branch mapping.`,
      metadata: { dialed_number: dialedNumber, branch_id: newLeadBranch.id, reason: 'unmapped_inbound_number' },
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
  let busyCallQuery = admin.from('calls').select('agent_id')
    .eq('organization_id', organization.id).in('status', busyCallStatuses)
    .gt('created_at', busyAfter).not('agent_id', 'is', null)
  if (leadBranchId) busyCallQuery = busyCallQuery.eq('branch_id', leadBranchId)
  else busyCallQuery = busyCallQuery.is('branch_id', null)
  const { data: busyCalls, error: busyError } = await busyCallQuery as {
      data: Array<{ agent_id: string | null }> | null; error: unknown
    }
  if (busyError) throw busyError
  const busyAgentIds = new Set((busyCalls || []).map((call) => call.agent_id).filter((id): id is string => Boolean(id)))
  let agent: InboundAgent | null = null
  let shouldSearchBranchFallback = !leadBranchId

  const { data: lastCall, error: lastCallError } = await admin.from('calls')
    .select('agent_id').eq('organization_id', organization.id).eq('lead_id', lead.id)
    .not('agent_id', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle() as {
      data: { agent_id: string | null } | null; error: unknown
    }
  if (lastCallError) throw lastCallError

  if (lastCall?.agent_id) {
    const { data: lastAgent, error: lastAgentError } = await admin.from('profiles')
      .select('id, full_name, phone, routing_priority, branch_id, is_active, is_available')
      .eq('id', lastCall.agent_id).eq('organization_id', organization.id).maybeSingle() as {
        data: InboundAgent | null; error: unknown
      }
    if (lastAgentError) throw lastAgentError
    const sameBranch = Boolean(leadBranchId && lastAgent?.branch_id === leadBranchId)
    if (!lastAgent || !lastAgent.is_active || !lastAgent.phone || !sameBranch) {
      shouldSearchBranchFallback = true
    } else if (!lastAgent.is_available || busyAgentIds.has(lastAgent.id)) {
      // A working agent who is busy/unavailable owns this interaction. Do not
      // unexpectedly send the caller to a different agent.
      shouldSearchBranchFallback = false
    } else {
      agent = lastAgent
    }
  } else {
    shouldSearchBranchFallback = true
  }

  if (!agent && shouldSearchBranchFallback && leadBranchId) {
    const { data: branchAgents, error: branchAgentError } = await admin.from('profiles')
      .select('id, full_name, phone, routing_priority, branch_id, is_active, is_available')
      .eq('organization_id', organization.id).eq('branch_id', leadBranchId)
      .eq('is_active', true).eq('is_available', true).not('phone', 'is', null)
      .order('routing_priority', { ascending: true }) as { data: InboundAgent[] | null; error: unknown }
    if (branchAgentError) throw branchAgentError
    agent = (branchAgents || []).find((candidate) => !busyAgentIds.has(candidate.id)) || null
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
    const { error: assignmentError } = await admin.from('leads').update({
      assigned_to: agent.id,
      assigned_at: new Date().toISOString(),
    } as never).eq('id', lead.id).eq('organization_id', organization.id)
    if (assignmentError) throw assignmentError
    if (lead.assigned_to !== agent.id) {
      const { error: assignmentActivityError } = await admin.from('lead_activities').insert({
        lead_id: lead.id,
        organization_id: organization.id,
        lifecycle_id: lifecycleId,
        performed_by: agent.id,
        type: 'assignment',
        title: `Lead assigned to ${agent.full_name}`,
        metadata: { agent_id: agent.id, source: 'ainvox_inbound' },
      } as never)
      if (assignmentActivityError) console.error('[ainvox-inbound] Could not log lead assignment:', assignmentActivityError)
    }
    const { data: insertedCall, error: callInsertError } = await admin.from('calls').insert({
      organization_id: organization.id,
      lead_id: lead.id,
      agent_id: agent.id,
      lifecycle_id: lifecycleId,
      agent_phone: agent.phone,
      client_phone: callerPhone,
      branch_id: leadBranchId,
      direction: 'inbound',
      status: 'initiated',
      ainvox_uuid: callUuid,
      agent_status: 'initiated',
      client_status: null,
      notes: 'Inbound call bridged to available agent.',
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

  const token = randomUUID()
  const previousMetadata = lead.metadata && typeof lead.metadata === 'object' ? lead.metadata : {}
  const { error: tokenError } = await admin.from('leads').update({
    metadata: { ...previousMetadata, callback_booking_token: token, callback_booking_token_created_at: new Date().toISOString() },
  } as never).eq('id', lead.id).eq('organization_id', organization.id)
  if (tokenError) throw tokenError

  try {
    await enqueueLead(lead.id, false, organization.id, { notifyAfterHours: false })
  } catch (error) {
    console.error('[ainvox-inbound] Could not enqueue inbound lead:', error)
  }
  const bookingLink = appUrl
    ? `${appUrl}/book-call?token=${encodeURIComponent(token)}`
    : 'reply to this message to arrange a callback'
  const welcome = await sendInboundWelcomeWhatsApp(
    lead.phone || callerPhone,
    organization.settings?.office_map_url || organization.settings?.office_address || null,
    bookingLink
  )
  if (!welcome.success) console.error('[ainvox-inbound] WhatsApp welcome failed:', welcome.error)

  const busyMessageUrl = process.env.AINVOX_BUSY_MESSAGE_URL
  if (busyMessageUrl && /^https:\/\//i.test(busyMessageUrl) && appUrl) {
    const responseJson = {
      action: 'play',
      url: busyMessageUrl,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end`,
    }
    console.log('Returning Inbound Flow JSON:', JSON.stringify(responseJson))
    return NextResponse.json(responseJson)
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
