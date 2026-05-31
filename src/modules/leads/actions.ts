'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { CallService } from '@/services/call.service'
import { NotificationService } from '@/services/notification.service'
import {
  createLeadSchema,
  updateLeadStatusSchema,
  addLeadNoteSchema,
  type CreateLeadInput,
  type UpdateLeadStatusInput,
  type AddLeadNoteInput,
} from './schemas'
import type { ActionResult } from '@/types'

// ─────────────────────────────────────────────────────────────────────────────
// GET CURRENT USER'S ORG + PROFILE
// ─────────────────────────────────────────────────────────────────────────────
async function getContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string } | null }

  return profile ? { supabase, user, profile } : null
}

// ─────────────────────────────────────────────────────────────────────────────
import { LeadAssignmentService } from '@/services/lead-assignment.service'

// ─────────────────────────────────────────────────────────────────────────────
// AUTO-ASSIGN: Centralized Lead Assignment Engine (Round-robin / Least-busy)
// ─────────────────────────────────────────────────────────────────────────────
export async function autoAssignAgent(organizationId: string): Promise<string | null> {
  return LeadAssignmentService.selectAgent(organizationId)
}

// ─────────────────────────────────────────────────────────────────────────────
// CREATE LEAD
// ─────────────────────────────────────────────────────────────────────────────
export async function createLeadAction(input: CreateLeadInput): Promise<ActionResult<{ id: string }>> {
  const parsed = createLeadSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed',
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile } = ctx
  const data = parsed.data

  // Auto-assign an agent
  const assignedTo = await autoAssignAgent(profile.organization_id)

  const insertData = {
    organization_id: profile.organization_id,
    full_name: data.full_name,
    phone: data.phone,
    email: data.email || null,
    alternate_phone: data.alternate_phone || null,
    source: data.source,
    status: data.status,
    priority: data.priority,
    interested_in: data.interested_in || null,
    budget_min: data.budget_min || null,
    budget_max: data.budget_max || null,
    location_preference: data.location_preference || null,
    notes: data.notes || null,
    assigned_to: assignedTo,
    assigned_at: assignedTo ? new Date().toISOString() : null,
  }

  const { data: lead, error } = await ctx.supabase
    .from('leads')
    .insert(insertData as never)
    .select('id')
    .single() as { data: { id: string } | null; error: Error | null }

  if (error || !lead) {
    return { success: false, error: 'Failed to create lead. Please try again.' }
  }

  // Log activity
  await ctx.supabase.from('lead_activities').insert({
    lead_id: lead.id,
    organization_id: profile.organization_id,
    performed_by: profile.id,
    type: 'note',
    title: 'Lead created',
    body: data.notes || null,
    metadata: { source: data.source, assigned_to: assignedTo },
  } as never)

  revalidatePath('/leads')

  // Trigger instant outbound agent-prospect call bridge in the background
  if (lead.id) {
    CallService.triggerAgentCall(lead.id).catch((err) =>
      console.error('Failed to trigger instant agent call bridge:', err)
    )

    // Trigger realtime notification to the assigned agent
    if (assignedTo) {
      NotificationService.sendNotification({
        organizationId: profile.organization_id,
        userId: assignedTo,
        type: 'lead_assigned',
        title: 'New Lead Assigned 👤',
        body: `${data.full_name} is now assigned to you. Source: ${data.source.toUpperCase()}.`,
        data: { lead_id: lead.id },
      }).catch((err) => console.error('Failed to dispatch lead assignment notification:', err))
    }
  }

  return { success: true, data: { id: lead.id }, message: 'Lead created successfully!' }
}

// ─────────────────────────────────────────────────────────────────────────────
// UPDATE LEAD STATUS
// ─────────────────────────────────────────────────────────────────────────────
export async function updateLeadStatusAction(
  input: UpdateLeadStatusInput
): Promise<ActionResult> {
  const parsed = updateLeadStatusSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: 'Invalid input' }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  // Get old status for activity log
  const { data: oldLead } = await ctx.supabase
    .from('leads')
    .select('status')
    .eq('id', parsed.data.id)
    .single() as { data: { status: string } | null }

  const { error } = await ctx.supabase
    .from('leads')
    .update({ status: parsed.data.status } as never)
    .eq('id', parsed.data.id)

  if (error) return { success: false, error: 'Failed to update status' }

  // Log activity
  await ctx.supabase.from('lead_activities').insert({
    lead_id: parsed.data.id,
    organization_id: ctx.profile.organization_id,
    performed_by: ctx.profile.id,
    type: 'status_change',
    title: `Status changed to ${parsed.data.status}`,
    body: `Previous status: ${oldLead?.status ?? 'unknown'}`,
  } as never)

  revalidatePath('/leads')
  revalidatePath(`/leads/${parsed.data.id}`)
  return { success: true, data: undefined }
}

// ─────────────────────────────────────────────────────────────────────────────
// ADD NOTE TO LEAD
// ─────────────────────────────────────────────────────────────────────────────
export async function addLeadNoteAction(input: AddLeadNoteInput): Promise<ActionResult> {
  const parsed = addLeadNoteSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: 'Note cannot be empty' }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { error } = await ctx.supabase.from('lead_activities').insert({
    lead_id: parsed.data.lead_id,
    organization_id: ctx.profile.organization_id,
    performed_by: ctx.profile.id,
    type: 'note',
    title: 'Note added',
    body: parsed.data.body,
  } as never)

  if (error) return { success: false, error: 'Failed to add note' }

  revalidatePath(`/leads/${parsed.data.lead_id}`)
  return { success: true, data: undefined, message: 'Note added' }
}
