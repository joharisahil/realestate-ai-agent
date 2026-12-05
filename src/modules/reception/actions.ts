'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createLeadSchema, type CreateLeadInput } from '@/modules/leads/schemas'
import { LeadAssignmentService } from '@/services/lead-assignment.service'
import { CallService } from '@/services/call.service'
import { enqueueLead } from '@/services/queue.service'
import type { ActionResult } from '@/types'

export type WalkInActionType = 'lead_only' | 'auto_call'

export async function createWalkInLead(
  input: CreateLeadInput,
  actionType: WalkInActionType
): Promise<ActionResult<{ id: string }>> {
  const parsed = createLeadSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Please check the lead details.' }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'You must be signed in to add a walk-in lead.' }

  const { data: profile } = await supabase.from('profiles').select('id, organization_id, role_id').eq('id', user.id).single()
  if (!profile) return { success: false, error: 'Your user profile could not be found.' }
  const { data: role } = await supabase.from('roles').select('permissions').eq('id', profile.role_id).single() as { data: { permissions: Record<string, boolean> } | null }
  if (!role?.permissions?.can_view_reception) return { success: false, error: 'You do not have permission to create reception leads.' }

  const data = parsed.data
  const assignedTo = await LeadAssignmentService.selectAgent(profile.organization_id)
  const { data: lead, error } = await supabase.from('leads').insert({
    organization_id: profile.organization_id,
    full_name: data.full_name,
    phone: data.phone,
    email: data.email || null,
    alternate_phone: data.alternate_phone || null,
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

  const { error: activityError } = await supabase.from('lead_activities').insert({
    lead_id: lead.id,
    organization_id: profile.organization_id,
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

