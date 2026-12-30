'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createLeadSchema, type CreateLeadInput } from '@/modules/leads/schemas'
import { LeadAssignmentService } from '@/services/lead-assignment.service'
import { CallService } from '@/services/call.service'
import { enqueueLead } from '@/services/queue.service'
import type { ActionResult } from '@/types'
import { normalizeIndiaPhone } from '@/lib/phone'

export type WalkInActionType = 'lead_only' | 'auto_call'

type VisitorStatusInput = { id?: string; leadId: string; followupId?: string | null; agentId?: string | null }

async function getReceptionActionContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'You must be signed in to update visitor status.' as const }
  const { data: profile } = await supabase.from('profiles').select('id, organization_id, role_id, branch_id').eq('id', user.id).maybeSingle() as {
    data: { id: string; organization_id: string; role_id: string | null; branch_id: string | null } | null
  }
  if (!profile) return { error: 'Your user profile could not be found.' as const }
  const { data: role } = profile.role_id
    ? await supabase.from('roles').select('permissions').eq('id', profile.role_id).maybeSingle() as { data: { permissions: Record<string, boolean> } | null }
    : { data: null }
  if (!role?.permissions?.can_view_reception) return { error: 'You do not have permission to update visitor status.' as const }
  return { supabase, profile }
}

async function updateVisitorStatus(input: VisitorStatusInput, status: 'visited' | 'no_show') {
  if (!input?.leadId) return { success: false as const, error: 'A lead is required.' }
  const context = await getReceptionActionContext()
  if ('error' in context) return { success: false as const, error: context.error }
  const { supabase, profile } = context
  const admin = supabase as any
  const { data: lead } = await supabase.from('leads').select('id')
    .eq('id', input.leadId).eq('organization_id', profile.organization_id).maybeSingle()
  if (!lead) return { success: false as const, error: 'Lead not found in your organization.' }

  let visitorLogId: string | undefined
  if (input.id) {
    const { data: visitor } = await admin.from('visitor_logs').select('id')
      .eq('id', input.id).eq('lead_id', input.leadId).eq('organization_id', profile.organization_id).eq('status', 'expected').maybeSingle()
    if (!visitor) return { success: false as const, error: 'This visitor was already checked in or marked as no-show.' }
    const { data: updatedRows, error: updateError } = await admin.from('visitor_logs').update({
      status,
      ...(status === 'visited' ? { check_in_time: new Date().toISOString() } : {}),
    }).eq('id', input.id).eq('organization_id', profile.organization_id).eq('status', 'expected').select('id')
    if (updateError) {
      console.error('Failed to update visitor log:', updateError)
      return { success: false as const, error: 'Could not update the visitor record.' }
    }
    visitorLogId = updatedRows?.[0]?.id
    if (!visitorLogId) return { success: false as const, error: 'This visitor was already checked in or marked as no-show.' }
  }

  if (!visitorLogId) {
    // Expected visitors sourced from followups may not have a visitor_logs row yet.
    const { data: assignedAgent } = input.agentId
      ? await supabase.from('profiles').select('id').eq('id', input.agentId).eq('organization_id', profile.organization_id).maybeSingle() as { data: { id: string } | null }
      : { data: null }
    const insertPayload: Record<string, unknown> = {
      organization_id: profile.organization_id,
      lead_id: input.leadId,
      status,
      ...(assignedAgent ? { agent_id: assignedAgent.id } : {}),
      ...(status === 'visited' ? { check_in_time: new Date().toISOString() } : {}),
    }
    let { data: inserted, error: insertError } = await admin.from('visitor_logs').insert(insertPayload).select('id').single()
    if (insertError && assignedAgent && /column .*agent_id|agent_id.*does not exist|PGRST204/i.test(insertError.message || '')) {
      const { data: fallbackInserted, error: fallbackError } = await admin.from('visitor_logs').insert({
        organization_id: profile.organization_id,
        lead_id: input.leadId,
        status,
        ...(status === 'visited' ? { check_in_time: new Date().toISOString() } : {}),
      }).select('id').single()
      inserted = fallbackInserted
      insertError = fallbackError
    }
    if (insertError) {
      console.error('Failed to create visitor log:', insertError)
      return { success: false as const, error: 'Could not create a visitor record for this scheduled visit.' }
    }
    visitorLogId = inserted?.id
  }

  const title = status === 'visited' ? 'Visitor marked as visited' : 'Visitor marked as no-show'
  const { error: activityError } = await supabase.from('lead_activities').insert({
    lead_id: input.leadId,
    organization_id: profile.organization_id,
    performed_by: profile.id,
    type: 'site_visit',
    title,
    body: status === 'visited' ? 'Reception checked in the client.' : 'Reception marked the scheduled visit as a no-show.',
    metadata: { visitor_log_id: visitorLogId, followup_id: input.followupId || null, status },
  } as never)
  if (activityError) console.error('Visitor status updated, but activity logging failed:', activityError)

  revalidatePath('/reception')
  revalidatePath('/followups')
  revalidatePath(`/leads/${input.leadId}`)
  return { success: true as const, message: title }
}

export async function markVisitorVisited(input: VisitorStatusInput) {
  return updateVisitorStatus(input, 'visited')
}

export async function markVisitorNoShow(input: VisitorStatusInput) {
  return updateVisitorStatus(input, 'no_show')
}

export async function createWalkInLead(
  input: CreateLeadInput,
  actionType: WalkInActionType
): Promise<ActionResult<{ id: string }>> {
  const parsed = createLeadSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Please check the lead details.' }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'You must be signed in to add a walk-in lead.' }

  const { data: profile } = await supabase.from('profiles').select('id, organization_id, role_id, branch_id').eq('id', user.id).single() as {
    data: { id: string; organization_id: string; role_id: string | null; branch_id: string | null } | null
  }
  if (!profile) return { success: false, error: 'Your user profile could not be found.' }
  const { data: role } = profile.role_id
    ? await supabase.from('roles').select('permissions').eq('id', profile.role_id).single() as { data: { permissions: Record<string, boolean> } | null }
    : { data: null }
  if (!role?.permissions?.can_view_reception) return { success: false, error: 'You do not have permission to create reception leads.' }

  const data = parsed.data
  const normalizedPhone = normalizeIndiaPhone(data.phone)
  const normalizedAlternatePhone = data.alternate_phone ? normalizeIndiaPhone(data.alternate_phone) : ''
  const { data: existingLead, error: duplicateLookupError } = await supabase.from('leads')
    .select('id, full_name, assigned_to, interested_in, budget_min, budget_max, location_preference, branch_id')
    .eq('organization_id', profile.organization_id)
    .eq('phone', normalizedPhone)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle() as { data: { id: string; full_name: string; assigned_to: string | null; interested_in: string | null; budget_min: number | null; budget_max: number | null; location_preference: string | null; branch_id: string | null } | null; error: { message: string } | null }
  if (duplicateLookupError) return { success: false, error: 'Could not check for an existing lead. Please try again.' }

  if (existingLead) {
    const assignedTo = existingLead.assigned_to || await LeadAssignmentService.selectAgent(profile.organization_id, existingLead.branch_id || profile.branch_id)
    const previousRequirements = {
      interested_in: existingLead.interested_in,
      budget_min: existingLead.budget_min,
      budget_max: existingLead.budget_max,
      location_preference: existingLead.location_preference,
    }
    const newRequirements = {
      interested_in: data.interested_in || existingLead.interested_in,
      budget_min: data.budget_min ?? existingLead.budget_min,
      budget_max: data.budget_max ?? existingLead.budget_max,
      location_preference: data.location_preference || existingLead.location_preference,
    }
    const { error: updateError } = await supabase.from('leads').update({
      full_name: data.full_name,
      email: data.email || undefined,
      alternate_phone: normalizedAlternatePhone || undefined,
      interested_in: newRequirements.interested_in,
      budget_min: newRequirements.budget_min,
      budget_max: newRequirements.budget_max,
      location_preference: newRequirements.location_preference,
      status: data.interested_in || data.budget_min != null || data.budget_max != null || data.location_preference ? 'interested' : 'new',
      ...(assignedTo ? { assigned_to: assignedTo, assigned_at: new Date().toISOString() } : {}),
    } as never).eq('id', existingLead.id).eq('organization_id', profile.organization_id)
    if (updateError) return { success: false, error: 'Could not update the existing lead.' }

    const { error: activityError } = await supabase.from('lead_activities').insert({
      lead_id: existingLead.id,
      organization_id: profile.organization_id,
      performed_by: profile.id,
      type: 'note',
      title: 'Returning Customer',
      body: `Customer returned via reception. Previous requirements: ${JSON.stringify(previousRequirements)}. New requirements: ${JSON.stringify(newRequirements)}.`,
      metadata: { source: 'reception', previous_requirements: previousRequirements, new_requirements: newRequirements },
    } as never)
    if (activityError) console.error('Returning walk-in lead updated, but activity logging failed:', activityError)

    const message = 'Existing lead found! Added to their history instead of creating a new lead.'
    if (actionType === 'auto_call') {
      try {
        const callStarted = await CallService.triggerAgentCall(existingLead.id)
        if (!callStarted) console.error('Returning walk-in lead was updated, but Ainvox could not be started.')
      } catch (callError) {
        console.error('Returning walk-in lead was updated, but Ainvox could not be started:', callError)
      }
    } else {
      try {
        await enqueueLead(existingLead.id, data.priority_call || data.priority === 'hot', profile.organization_id)
      } catch (queueError) {
        console.error('Returning walk-in lead updated but could not be queued:', queueError)
      }
    }

    revalidatePath('/reception')
    revalidatePath('/leads')
    revalidatePath(`/leads/${existingLead.id}`)
    return { success: true, data: { id: existingLead.id }, message }
  }

  const assignedTo = await LeadAssignmentService.selectAgent(profile.organization_id, profile.branch_id)
  const { data: lead, error } = await supabase.from('leads').insert({
    organization_id: profile.organization_id,
    branch_id: profile.branch_id,
    full_name: data.full_name,
    phone: normalizedPhone,
    email: data.email || null,
    alternate_phone: normalizedAlternatePhone || null,
    source: 'manual',
    status: data.status,
    priority: data.priority,
    interested_in: data.interested_in || null,
    budget_min: data.budget_min ?? null,
    budget_max: data.budget_max ?? null,
    location_preference: data.location_preference || null,
    notes: data.notes || null,
    assigned_to: assignedTo,
    assigned_at: assignedTo ? new Date().toISOString() : null,
  } as never).select('id').single() as { data: { id: string } | null; error: { message: string } | null }

  if (error || !lead) {
    console.error('Walk-in lead creation failed:', error)
    return { success: false, error: 'Could not add the lead. Please try again.' }
  }

  let lifecycleId: string | null = null
  try {
    lifecycleId = await LeadAssignmentService.initializeLeadLifecycle(lead.id, profile.organization_id, profile.id)
  } catch (lifecycleError) {
    console.error('Walk-in lead was created but its initial lifecycle could not be initialized:', lifecycleError)
  }

  const { error: activityError } = await supabase.from('lead_activities').insert({
    lead_id: lead.id,
    organization_id: profile.organization_id,
    lifecycle_id: lifecycleId,
    performed_by: profile.id,
    type: 'note',
    title: 'Walk-in lead created',
    body: data.notes || null,
    metadata: { source: 'walk_in', assigned_to: assignedTo },
  } as never)
  if (activityError) console.error('Walk-in lead activity logging failed:', activityError)

  let message = 'Lead added successfully.'
  if (actionType === 'auto_call') {
    let callStarted = false
    try {
      callStarted = await CallService.triggerAgentCall(lead.id)
    } catch (callError) {
      console.error('Walk-in lead was saved, but Ainvox could not be started:', callError)
    }
    message = callStarted
      ? 'Lead added. Calling agent now...'
      : 'Lead added, but the call could not be started. Check the agent assignment and phone number.'
  } else {
    try {
      await enqueueLead(lead.id, data.priority_call || data.priority === 'hot', profile.organization_id)
      message = 'Lead added to the call queue.'
    } catch (queueError) {
      console.error('Walk-in lead was saved but could not be queued:', queueError)
      message = 'Lead added successfully, but could not be added to the call queue.'
    }
  }

  revalidatePath('/reception')
  revalidatePath('/leads')
  return { success: true, data: { id: lead.id }, message }
}

