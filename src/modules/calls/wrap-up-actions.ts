'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { findMatchingProperties, type MatchedProperty } from '@/services/ai/matching.service'

export type WrapUpPendingAction = {
  id: string
  actionType: 'queue' | 'followup'
  pendingActionType: 'call' | 'whatsapp' | 'site_visit' | 'reminder'
  title: string
  notes: string | null
  dueAt: string | null
  relatedFollowupId: string | null
  status: string
}

export type PostCallWrapUp = {
  id: string
  lead_id: string
  organization_id: string
  agent_id: string | null
  status: string
  ai_approved: boolean | null
  wrap_up_status: 'pending' | 'completed' | 'skipped' | null
  wrap_up_agent_id: string | null
  pending?: boolean
  recording_url: string | null
  ai_insights: Record<string, unknown> | null
  requirements_override: Record<string, unknown> | null
  transcript: string | null
  created_at: string
  lead: {
    id: string
    full_name: string
    phone: string | null
    interested_in: string | null
    budget_min: number | null
    budget_max: number | null
    status: string
  } | null
}

async function getViewer() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await (supabase as any).from('profiles')
    .select('id, organization_id').eq('id', user.id).maybeSingle()
  return profile ? { id: user.id, organizationId: String(profile.organization_id) } : null
}

export async function getWrapUpPropertiesAction(callId: string, requirements: Record<string, unknown> | null) {
  const viewer = await getViewer()
  if (!viewer) return { success: false as const, error: 'Not authenticated.' }
  const admin = createAdminClient() as any
  const { data: call, error: callError } = await admin.from('calls')
    .select('id, lead_id, wrap_up_status, leads:lead_id(id, branch_id)')
    .eq('id', callId).eq('organization_id', viewer.organizationId)
    .eq('wrap_up_agent_id', viewer.id).maybeSingle()
  if (callError || !call || call.wrap_up_status === 'skipped') {
    return { success: false as const, error: 'This call is not available for wrap-up.' }
  }
  const lead = Array.isArray(call.leads) ? call.leads[0] : call.leads
  if (!lead) return { success: false as const, error: 'Lead not found.' }

  try {
    const allMatches = await findMatchingProperties(requirements, viewer.organizationId)
    let inventoryQuery = admin.from('properties')
      .select('id, title, location, address, type, price, bedrooms, bathrooms, furnishing, availability, amenities, description, created_at')
      .eq('organization_id', viewer.organizationId).eq('availability', 'available')
    if (lead.branch_id) inventoryQuery = inventoryQuery.eq('branch_id', lead.branch_id)
    const { data: inventory, error: inventoryError } = await inventoryQuery.order('created_at', { ascending: false })
    if (inventoryError) throw inventoryError

    const branchIds = new Set((inventory || []).map((row: { id: string }) => String(row.id)))
    const topMatches = allMatches
      .filter((property) => branchIds.has(property.id) && property.match_score > 0)
      .sort((a, b) => b.match_score - a.match_score)
    const topIds = new Set(topMatches.map((property) => property.id))
    const otherProperties = (inventory || []).filter((property: { id: string }) => !topIds.has(String(property.id)))
      .map((property: Omit<MatchedProperty, 'match_score' | 'match_reason'>) => ({ ...property }))
    return { success: true as const, data: { topMatches, otherProperties } }
  } catch (error) {
    console.error('Could not load wrap-up property matches:', error)
    return { success: false as const, error: 'Could not load available properties.' }
  }
}

function normalizePendingActions(rows: Array<Record<string, any>>): WrapUpPendingAction[] {
  return rows.flatMap((row) => {
    const source = String(row.action_type || row.source_type || row.entity_type || row.action_source || row.kind || row.source || (row.type === 'queue' ? 'queue' : '')).toLowerCase()
    const actionType = /queue/.test(source) || row.queue_id || row.call_queue_id || row.call_queue_item_id || row.queue_item_id || (row.related_followup_id && !row.followup_id) ? 'queue' : 'followup'
    if (actionType === 'queue' && row.related_followup_id) return []
    const id = actionType === 'queue'
      ? row.action_id || row.entity_id || row.queue_id || row.call_queue_id || row.call_queue_item_id || row.queue_item_id || row.id
      : row.action_id || row.entity_id || row.followup_id || row.id
    if (!id) return []
    const status = String(row.status || 'pending')
    if (['completed', 'cancelled', 'failed'].includes(status)) return []
    const rawType = String(row.followup_type || row.type || '')
    const pendingActionType: WrapUpPendingAction['pendingActionType'] = actionType === 'queue'
      ? 'call'
      : (['call', 'whatsapp', 'site_visit', 'reminder'].includes(rawType) ? rawType as WrapUpPendingAction['pendingActionType'] : 'reminder')
    return [{
      id: String(id),
      actionType,
      pendingActionType,
      title: String(row.title || (actionType === 'queue' ? 'Call queued' : `${rawType || 'Follow-up'} follow-up`)),
      notes: row.notes == null ? null : String(row.notes),
      dueAt: row.due_at || row.scheduled_at || row.next_at ? String(row.due_at || row.scheduled_at || row.next_at) : null,
      relatedFollowupId: row.related_followup_id ? String(row.related_followup_id) : null,
      status,
    }]
  })
}

export async function getPendingPostCallWrapUpsAction() {
  const viewer = await getViewer()
  if (!viewer) return { success: false as const, error: 'Not authenticated.' }
  const admin = createAdminClient() as any
  const { data, error } = await admin.from('calls')
    .select('id, lead_id, organization_id, status, wrap_up_status, wrap_up_agent_id, created_at, leads:lead_id(id, full_name, phone)')
    .eq('organization_id', viewer.organizationId)
    .in('status', ['completed', 'failed'])
    .eq('wrap_up_agent_id', viewer.id)
    .eq('wrap_up_status', 'pending')
    .order('created_at', { ascending: false })
  if (error) {
    console.error('Could not load pending post-call wrap-ups:', error)
    return { success: false as const, error: 'Could not load pending call wrap-ups.' }
  }
  return { success: true as const, data: (data || []).map((row: any) => ({
    id: String(row.id),
    leadId: String(row.lead_id),
    leadName: row.leads?.full_name || 'Lead',
    leadPhone: row.leads?.phone || null,
    createdAt: String(row.created_at),
  })) }
}

export async function getPostCallWrapUpDetailsAction(callId: string) {
  const viewer = await getViewer()
  if (!viewer) return { success: false as const, error: 'Not authenticated.' }
  const admin = createAdminClient() as any
  const { data, error } = await admin.from('calls')
    .select('id, lead_id, organization_id, agent_id, status, ai_approved, wrap_up_status, wrap_up_agent_id, recording_url, ai_insights, requirements_override, transcript, created_at, leads:lead_id(id, full_name, phone, interested_in, budget_min, budget_max, status)')
    .eq('id', callId).eq('organization_id', viewer.organizationId)
    .eq('wrap_up_agent_id', viewer.id).maybeSingle()
  if (error) {
    console.error('Could not load post-call wrap-up details:', error)
    return { success: false as const, error: 'Could not load this call.' }
  }
  if (!data) return { success: false as const, error: 'This call is no longer waiting for your wrap-up.' }
  const lead = Array.isArray(data.leads) ? data.leads[0] : data.leads
  const pending = ['completed', 'failed'].includes(data.status) && data.wrap_up_status === 'pending'
  return { success: true as const, data: { ...data, lead, pending } as PostCallWrapUp }
}

export async function getWrapUpPendingActionsAction(leadId: string) {
  const viewer = await getViewer()
  if (!viewer) return { success: false as const, error: 'Not authenticated.' }
  const admin = createAdminClient() as any
  const { data, error } = await admin.from('pending_actions').select('*')
    .eq('lead_id', leadId).eq('organization_id', viewer.organizationId).eq('status', 'pending')
  if (error) {
    console.error('Could not load pending actions for wrap-up:', error)
    return { success: false as const, error: 'Could not load pending actions.' }
  }
  return { success: true as const, data: normalizePendingActions((data || []) as Array<Record<string, any>>) }
}

export async function savePostCallWrapUpAction(input: {
  callId: string
  fullName: string
  phone: string
  requirements_override: Record<string, unknown>
  ai_approved: true
  wrap_up_status: 'completed'
  leadStatus: string
  acknowledgedActionIds: string[]
}) {
  const viewer = await getViewer()
  if (!viewer) return { success: false as const, error: 'Not authenticated.' }
  const fullName = input.fullName.trim()
  const phone = input.phone.trim()
  if (fullName.length < 2 || fullName.length > 120) return { success: false as const, error: 'Enter a valid lead name.' }
  if (phone && !/^\+?[0-9 ()-]{8,24}$/.test(phone)) return { success: false as const, error: 'Enter a valid phone number.' }
  const budgetMin = input.requirements_override.budget_min
  const budgetMax = input.requirements_override.budget_max
  if (budgetMin !== null && budgetMin !== undefined && (typeof budgetMin !== 'number' || !Number.isFinite(budgetMin) || budgetMin < 0)) return { success: false as const, error: 'Enter a valid minimum budget.' }
  if (budgetMax !== null && budgetMax !== undefined && (typeof budgetMax !== 'number' || !Number.isFinite(budgetMax) || budgetMax < 0)) return { success: false as const, error: 'Enter a valid maximum budget.' }
  if (typeof budgetMin === 'number' && typeof budgetMax === 'number' && budgetMin > budgetMax) return { success: false as const, error: 'Minimum budget cannot exceed maximum budget.' }
  const allowedStatuses = ['new', 'contacted', 'interested', 'site_visit_scheduled', 'site_visit_done', 'negotiation', 'converted', 'lost', 'junk']
  if (!allowedStatuses.includes(input.leadStatus)) return { success: false as const, error: 'Select a valid lead status.' }
  if (input.ai_approved !== true || input.wrap_up_status !== 'completed') return { success: false as const, error: 'Invalid wrap-up approval state.' }

  const admin = createAdminClient() as any
  const { data: call, error: callError } = await admin.from('calls').select('id, lead_id, wrap_up_status, ai_insights, ai_approved')
    .eq('id', input.callId).eq('organization_id', viewer.organizationId).eq('status', 'completed')
    .eq('wrap_up_agent_id', viewer.id).maybeSingle()
  if (callError || !call) return { success: false as const, error: 'This call is no longer waiting for your wrap-up.' }
  if (call.wrap_up_status !== 'pending' && call.wrap_up_status !== 'completed') return { success: false as const, error: 'This call is no longer waiting for your wrap-up.' }
  if (!call.ai_approved && call.ai_insights == null) return { success: false as const, error: 'AI analysis is not ready for review.' }

  const { data: pendingRows, error: pendingError } = await admin.from('pending_actions').select('*')
    .eq('lead_id', call.lead_id).eq('organization_id', viewer.organizationId).eq('status', 'pending')
  if (pendingError) return { success: false as const, error: 'Could not verify pending actions. Try again.' }
  const pendingActions = normalizePendingActions((pendingRows || []) as Array<Record<string, any>>)
  const acknowledged = new Set(input.acknowledgedActionIds || [])
  if (pendingActions.some((action) => !acknowledged.has(action.id))) {
    return { success: false as const, error: 'Resolve or acknowledge all pending actions before submitting wrap-up.' }
  }

  if (input.leadStatus === 'site_visit_scheduled') {
    const { data: pendingSiteVisit, error: siteVisitError } = await admin.from('followups').select('id')
      .eq('lead_id', call.lead_id).eq('organization_id', viewer.organizationId)
      .eq('type', 'site_visit').eq('status', 'pending').limit(1).maybeSingle()
    if (siteVisitError) return { success: false as const, error: 'Could not verify the pending site visit.' }
    if (!pendingSiteVisit) return { success: false as const, error: 'Please schedule a site visit follow-up before setting this status.' }
  }

  const config = typeof input.requirements_override.configuration === 'string' ? input.requirements_override.configuration.trim() : ''
  const { data: leadForSave, error: leadMetadataError } = await admin.from('leads').select('metadata')
    .eq('id', call.lead_id).eq('organization_id', viewer.organizationId).maybeSingle() as {
      data: { metadata: Record<string, unknown> | null } | null; error: unknown
    }
  if (leadMetadataError || !leadForSave) return { success: false as const, error: 'Could not load lead metadata.' }
  const leadMetadata = leadForSave.metadata && typeof leadForSave.metadata === 'object' ? leadForSave.metadata : {}
  const updatedMetadata = leadMetadata.call_not_picked === true
    ? { ...leadMetadata, call_not_picked: false, call_not_picked_cleared_at: new Date().toISOString(), call_not_picked_cleared_by_call_id: call.id }
    : leadMetadata
  const { error: leadError } = await admin.from('leads').update({
    full_name: fullName,
    phone: phone || null,
    interested_in: config || null,
    budget_min: budgetMin ?? null,
    budget_max: budgetMax ?? null,
    status: input.leadStatus,
    metadata: updatedMetadata,
  }).eq('id', call.lead_id).eq('organization_id', viewer.organizationId)
  if (leadError) {
    console.error('Could not save lead fields from call wrap-up:', leadError)
    return { success: false as const, error: 'Could not save lead details.' }
  }

  const { error: wrapUpError } = await admin.from('calls').update({
    requirements_override: input.requirements_override,
    ai_approved: true,
    wrap_up_status: 'completed',
  })
    .eq('id', call.id).eq('organization_id', viewer.organizationId)
    .eq('wrap_up_agent_id', viewer.id)
  if (wrapUpError) {
    console.error('Lead was saved but call wrap-up could not be completed:', wrapUpError)
    return { success: false as const, error: 'Lead was saved, but wrap-up could not be marked complete.' }
  }
  revalidatePath(`/leads/${call.lead_id}`)
  revalidatePath('/leads')
  return { success: true as const, data: { leadId: String(call.lead_id) }, message: 'Wrap-up saved.' }
}

export async function skipPostCallWrapUpAction(callId: string) {
  const viewer = await getViewer()
  if (!viewer) return { success: false as const, error: 'Not authenticated.' }
  const admin = createAdminClient() as any
  const { data, error } = await admin.from('calls').update({ wrap_up_status: 'skipped' })
    .eq('id', callId).eq('organization_id', viewer.organizationId).in('status', ['completed', 'failed'])
    .eq('wrap_up_agent_id', viewer.id).eq('wrap_up_status', 'pending').select('id').maybeSingle()
  if (error || !data) return { success: false as const, error: 'This call is no longer waiting for your wrap-up.' }
  return { success: true as const, data: undefined, message: 'Wrap-up skipped.' }
}

export async function scheduleInvalidNumberFollowupAction(callId: string, dueAtInput?: string) {
  const viewer = await getViewer()
  if (!viewer) return { success: false as const, error: 'Not authenticated.' }
  const dueAt = dueAtInput ? new Date(dueAtInput) : new Date(Date.now() + 15 * 60 * 1000)
  if (!Number.isFinite(dueAt.getTime()) || dueAt.getTime() <= Date.now()) {
    return { success: false as const, error: 'Choose a follow-up time in the future.' }
  }

  const admin = createAdminClient() as any
  const { data: call, error: callError } = await admin.from('calls')
    .select('id, lead_id, organization_id, branch_id, agent_id, status, wrap_up_status, wrap_up_agent_id, ai_insights')
    .eq('id', callId).eq('organization_id', viewer.organizationId)
    .eq('wrap_up_agent_id', viewer.id).eq('wrap_up_status', 'pending').maybeSingle()
  if (callError || !call || !['completed', 'failed'].includes(call.status)) {
    return { success: false as const, error: 'This call is no longer waiting for your wrap-up.' }
  }
  const outcome = String(call.ai_insights?.outcome || '')
  if (!['invalid_number', 'client_unreachable'].includes(outcome)) {
    return { success: false as const, error: 'This call does not need an invalid-number callback.' }
  }

  const { data: lead, error: leadError } = await admin.from('leads')
    .select('full_name, phone').eq('id', call.lead_id).eq('organization_id', viewer.organizationId).maybeSingle()
  if (leadError || !lead) return { success: false as const, error: 'Could not load the lead for this callback.' }

  const marker = `post_call_invalid:${call.id}`
  const { data: existingFollowup, error: followupLookupError } = await admin.from('followups')
    .select('id').eq('lead_id', call.lead_id).eq('organization_id', viewer.organizationId)
    .eq('status', 'pending').ilike('notes', `%${marker}%`).limit(1).maybeSingle()
  if (followupLookupError) return { success: false as const, error: 'Could not check for an existing callback.' }
  if (!existingFollowup) {
    const { error: followupError } = await admin.from('followups').insert({
      organization_id: viewer.organizationId,
      branch_id: call.branch_id,
      lead_id: call.lead_id,
      assigned_to: call.agent_id || viewer.id,
      type: 'call',
      status: 'pending',
      due_at: dueAt.toISOString(),
      notes: `Call Back: retry after client number failure. ${marker}`,
    })
    if (followupError) return { success: false as const, error: 'Could not schedule the callback.' }
  }

  const { data: latestActivity } = await admin.from('lead_activities').select('id, metadata')
    .eq('lead_id', call.lead_id).eq('organization_id', viewer.organizationId)
    .eq('title', 'Call Failed — Invalid / Unreachable Client Number')
    .eq('metadata->>call_id', call.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
  const localDueAt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
  }).format(dueAt)
  if (latestActivity) {
    const metadata = latestActivity.metadata && typeof latestActivity.metadata === 'object' ? latestActivity.metadata : {}
    await admin.from('lead_activities').update({
      body: `Outbound bridge answered by the agent, but client ${lead.phone || 'number unavailable'} could not be connected (Reason: ${String(call.ai_insights?.ainvox_reason || outcome)}). Action: follow-up scheduled for ${localDueAt}.`,
      metadata: { ...metadata, followup_scheduled_at: dueAt.toISOString(), wrap_up_action: 'followup_scheduled' },
    }).eq('id', latestActivity.id)
  }

  const { error: wrapUpError } = await admin.from('calls').update({ wrap_up_status: 'completed' })
    .eq('id', call.id).eq('organization_id', viewer.organizationId)
    .eq('wrap_up_agent_id', viewer.id).eq('wrap_up_status', 'pending')
  if (wrapUpError) return { success: false as const, error: 'Callback was scheduled, but wrap-up could not be completed.' }

  revalidatePath(`/leads/${call.lead_id}`)
  revalidatePath('/leads')
  return { success: true as const, data: { leadId: String(call.lead_id), dueAt: dueAt.toISOString() }, message: 'Call Back follow-up scheduled.' }
}
