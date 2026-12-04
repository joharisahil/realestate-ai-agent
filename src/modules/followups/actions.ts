'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import {
  createFollowUpSchema,
  completeFollowUpSchema,
  snoozeFollowUpSchema,
  type CreateFollowUpInput,
  type CompleteFollowUpInput,
  type SnoozeFollowUpInput,
} from './schemas'
import type { ActionResult } from '@/types'

// Helper to get authenticated context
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

// Helper to recalculate a lead's next_follow_up timestamp
async function syncLeadNextFollowUp(supabase: any, leadId: string) {
  // Find the earliest pending follow-up for this lead
  const { data: nextFollowUp } = await supabase
    .from('followups')
    .select('due_at')
    .eq('lead_id', leadId)
    .eq('status', 'pending')
    .order('due_at', { ascending: true })
    .limit(1)
    .maybeSingle() as { data: { due_at: string } | null }

  const nextDate = nextFollowUp ? nextFollowUp.due_at : null

  await supabase
    .from('leads')
    .update({ next_follow_up: nextDate } as never)
    .eq('id', leadId)
}

// ─── CREATE FOLLOW-UP ────────────────────────────────────────────────────────
export async function createFollowUpAction(
  input: CreateFollowUpInput
): Promise<ActionResult<{ id: string }>> {
  const parsed = createFollowUpSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed',
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile, supabase } = ctx
  const data = parsed.data

  if (data.type === 'site_visit' && !data.property_id) {
    return { success: false, error: 'Select a property for the site visit.' }
  }
  if (data.type === 'site_visit' && data.property_id) {
    const { data: property, error: propertyError } = await supabase.from('properties')
      .select('id').eq('id', data.property_id).eq('organization_id', profile.organization_id).maybeSingle() as {
        data: { id: string } | null; error: unknown
      }
    if (propertyError) throw propertyError
    if (!property) return { success: false, error: 'Selected property was not found in your organization.' }
  }

  const insertData = {
    organization_id: profile.organization_id,
    lead_id: data.lead_id,
    due_at: new Date(data.due_at).toISOString(),
    type: data.type,
    property_id: data.type === 'site_visit' ? data.property_id ?? null : null,
    notes: data.notes || null,
    assigned_to: data.assigned_to || profile.id,
    status: 'pending',
  }

  const { data: followup, error } = await supabase
    .from('followups')
    .insert(insertData as never)
    .select('id')
    .single() as { data: { id: string } | null; error: any }

  if (error || !followup) {
    console.error('Failed to create follow-up:', error)
    return { success: false, error: 'Failed to schedule follow-up.' }
  }

  // Recalculate next follow-up for the lead
  await syncLeadNextFollowUp(supabase, data.lead_id)

  // Log activity
  await supabase.from('lead_activities').insert({
    lead_id: data.lead_id,
    organization_id: profile.organization_id,
    performed_by: profile.id,
    type: 'follow_up_set',
    title: `Follow-up scheduled (${data.type})`,
    body: `Scheduled for ${new Date(data.due_at).toLocaleString()}${data.notes ? `\nNotes: ${data.notes}` : ''}`,
  } as never)

  revalidatePath('/followups')
  revalidatePath('/dashboard')
  revalidatePath(`/leads/${data.lead_id}`)
  return { success: true, data: { id: followup.id }, message: 'Follow-up scheduled successfully!' }
}

// ─── COMPLETE FOLLOW-UP ──────────────────────────────────────────────────────
export async function completeFollowUpAction(
  input: CompleteFollowUpInput
): Promise<ActionResult> {
  const parsed = completeFollowUpSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: 'Invalid input' }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile, supabase } = ctx
  const { id, outcome_notes } = parsed.data

  // Get followup to retrieve lead_id and type
  const { data: followup } = await supabase
    .from('followups')
    .select('lead_id, type, notes')
    .eq('id', id)
    .single() as { data: { lead_id: string; type: string; notes: string | null } | null }

  if (!followup) return { success: false, error: 'Follow-up not found' }

  const finalNotes = outcome_notes
    ? `${followup.notes ? `${followup.notes}\n` : ''}Outcome: ${outcome_notes}`
    : followup.notes

  const { error } = await supabase
    .from('followups')
    .update({
      status: 'completed',
      completed_at: new Date().toISOString(),
      completed_by: profile.id,
      notes: finalNotes,
    } as never)
    .eq('id', id)

  if (error) {
    console.error('Failed to complete follow-up:', error)
    return { success: false, error: 'Failed to update follow-up' }
  }

  // Sync lead next_follow_up date
  await syncLeadNextFollowUp(supabase, followup.lead_id)

  // Log activity
  await supabase.from('lead_activities').insert({
    lead_id: followup.lead_id,
    organization_id: profile.organization_id,
    performed_by: profile.id,
    type: followup.type === 'site_visit' ? 'site_visit' : followup.type === 'call' ? 'call' : 'note',
    title: `Follow-up completed (${followup.type})`,
    body: outcome_notes || 'Marked as completed.',
  } as never)

  revalidatePath('/followups')
  revalidatePath('/dashboard')
  revalidatePath(`/leads/${followup.lead_id}`)
  return { success: true, data: undefined, message: 'Follow-up marked as completed!' }
}

// ─── SNOOZE/RESCHEDULE FOLLOW-UP ──────────────────────────────────────────────
export async function snoozeFollowUpAction(
  input: SnoozeFollowUpInput
): Promise<ActionResult> {
  const parsed = snoozeFollowUpSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: 'Invalid due date' }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile, supabase } = ctx
  const { id, due_at } = parsed.data

  // Fetch follow-up
  const { data: followup } = await supabase
    .from('followups')
    .select('lead_id, due_at, type')
    .eq('id', id)
    .single() as { data: { lead_id: string; due_at: string; type: string } | null }

  if (!followup) return { success: false, error: 'Follow-up not found' }

  const { error } = await supabase
    .from('followups')
    .update({
      due_at: new Date(due_at).toISOString(),
    } as never)
    .eq('id', id)

  if (error) {
    console.error('Failed to snooze follow-up:', error)
    return { success: false, error: 'Failed to reschedule follow-up' }
  }

  // Sync lead next_follow_up date
  await syncLeadNextFollowUp(supabase, followup.lead_id)

  // Log activity
  await supabase.from('lead_activities').insert({
    lead_id: followup.lead_id,
    organization_id: profile.organization_id,
    performed_by: profile.id,
    type: 'follow_up_set',
    title: 'Follow-up rescheduled',
    body: `Rescheduled from ${new Date(followup.due_at).toLocaleString()} to ${new Date(due_at).toLocaleString()}`,
  } as never)

  revalidatePath('/followups')
  revalidatePath('/dashboard')
  revalidatePath(`/leads/${followup.lead_id}`)
  return { success: true, data: undefined, message: 'Follow-up rescheduled!' }
}

// ─── DELETE FOLLOW-UP ────────────────────────────────────────────────────────
export async function deleteFollowUpAction(id: string): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile, supabase } = ctx

  // Fetch follow-up to log activity
  const { data: followup } = await supabase
    .from('followups')
    .select('lead_id, type, due_at')
    .eq('id', id)
    .single() as { data: { lead_id: string; type: string; due_at: string } | null }

  if (!followup) return { success: false, error: 'Follow-up not found' }

  const { error } = await supabase
    .from('followups')
    .delete()
    .eq('id', id)

  if (error) {
    console.error('Failed to delete follow-up:', error)
    return { success: false, error: 'Failed to cancel follow-up' }
  }

  // Sync lead next_follow_up date
  await syncLeadNextFollowUp(supabase, followup.lead_id)

  // Log activity
  await supabase.from('lead_activities').insert({
    lead_id: followup.lead_id,
    organization_id: profile.organization_id,
    performed_by: profile.id,
    type: 'note',
    title: 'Follow-up cancelled',
    body: `Follow-up originally set for ${new Date(followup.due_at).toLocaleString()} was cancelled.`,
  } as never)

  revalidatePath('/followups')
  revalidatePath('/dashboard')
  revalidatePath(`/leads/${followup.lead_id}`)
  return { success: true, data: undefined, message: 'Follow-up cancelled successfully.' }
}
