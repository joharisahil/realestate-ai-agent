'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  createFollowUpSchema,
  completeFollowUpSchema,
  snoozeFollowUpSchema,
  type CreateFollowUpInput,
  type CompleteFollowUpInput,
  type SnoozeFollowUpInput,
} from './schemas'
import type { ActionResult } from '@/types'
import { revertLeadStatusAfterSiteVisitCancellation } from '@/services/site-visit-status.service'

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
): Promise<ActionResult<{ id: string }> | { success: false; error: string; warning: true; existingDueAt: string }> {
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

  const dueDate = new Date(data.due_at)
  if (Number.isNaN(dueDate.getTime())) return { success: false, error: 'Choose a valid follow-up date and time.' }
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(dueDate)
  const nextDay = new Date(`${day}T00:00:00Z`)
  nextDay.setUTCDate(nextDay.getUTCDate() + 1)
  const nextDayKey = nextDay.toISOString().slice(0, 10)
  const dayStart = new Date(`${day}T00:00:00+05:30`).toISOString()
  const dayEnd = new Date(`${nextDayKey}T00:00:00+05:30`).toISOString()
  const { data: sameDayPending, error: duplicateLookupError } = await supabase.from('followups')
    .select('id, due_at, type').eq('organization_id', profile.organization_id).eq('lead_id', data.lead_id)
    .eq('status', 'pending').gte('due_at', dayStart).lt('due_at', dayEnd)
    .order('due_at', { ascending: true }) as { data: Array<{ id: string; due_at: string; type: string }> | null; error: unknown }
  if (duplicateLookupError) {
    console.error('Could not check same-day follow-ups:', duplicateLookupError)
    return { success: false, error: 'Could not check for an existing follow-up.' }
  }
  if (sameDayPending?.length && !data.duplicate_behavior) {
    const existing = sameDayPending[0]
    return {
      success: false,
      error: `You already have a pending follow-up at ${new Date(existing.due_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}. Replace it or keep both?`,
      warning: true,
      existingDueAt: existing.due_at,
    }
  }
  let replacedSiteVisit = false
  if (sameDayPending?.length && data.duplicate_behavior === 'replace') {
    const { error: replaceError } = await supabase.from('followups').update({ status: 'cancelled', resolution_required: false } as never)
      .eq('organization_id', profile.organization_id).eq('lead_id', data.lead_id).eq('status', 'pending')
      .gte('due_at', dayStart).lt('due_at', dayEnd)
    if (replaceError) {
      console.error('Could not replace existing same-day follow-ups:', replaceError)
      return { success: false, error: 'Could not replace the existing follow-up.' }
    }
    replacedSiteVisit = sameDayPending.some(item => item.type === 'site_visit')
    const existingIds = sameDayPending.map(item => item.id)
    await (supabase as any).from('call_queue').update({ status: 'failed' })
      .eq('organization_id', profile.organization_id).in('related_followup_id', existingIds).eq('status', 'pending')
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

  if (replacedSiteVisit && data.type !== 'site_visit') {
    try {
      await revertLeadStatusAfterSiteVisitCancellation(createAdminClient(), data.lead_id, profile.organization_id, profile.id)
    } catch (statusError) {
      console.error('Replaced site visit but lead status could not be reverted:', statusError)
    }
  }

  if (data.type === 'site_visit') {
    const { error: statusError } = await supabase.from('leads').update({ status: 'site_visit_scheduled' } as never)
      .eq('id', data.lead_id).eq('organization_id', profile.organization_id)
    if (statusError) console.error('Site visit follow-up created but lead status could not be updated:', statusError)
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
  revalidatePath('/call-board')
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
  const { id, outcome_notes, outcome, gps_photo_data_url, gps_latitude, gps_longitude } = parsed.data

  // Get followup to retrieve lead_id and type
  const { data: followup } = await supabase
    .from('followups')
    .select('id, lead_id, organization_id, type, notes, due_at')
    .eq('id', id).eq('organization_id', profile.organization_id)
    .single() as { data: { lead_id: string; type: string; notes: string | null; due_at: string } | null }

  if (!followup) return { success: false, error: 'Follow-up not found' }

  let visitorStatus: string | null = null
  let photoPath: string | null = null
  if (followup.type === 'site_visit') {
    const admin = supabase as any
    const { data: visitorLogs, error: visitorError } = await admin.from('visitor_logs')
      .select('*')
      .eq('organization_id', profile.organization_id)
      .eq('lead_id', followup.lead_id)
      .order('created_at', { ascending: false })
    const dateKey = (value: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(value))
    if (visitorError) {
      console.error('Could not check site visit status:', visitorError)
      return { success: false, error: 'Could not verify the visitor check-in. Please try again.' }
    }
    const matchingVisitor = (visitorLogs || []).find((row: Record<string, any>) => {
      if (row.followup_id === id) return true
      const rowTime = row.scheduled_at || row.visit_at || row.check_in_time || row.created_at
      return typeof rowTime === 'string' && !Number.isNaN(Date.parse(rowTime)) && dateKey(rowTime) === dateKey(followup.due_at)
    })
    visitorStatus = matchingVisitor?.status || null
    if (outcome === 'no_show') {
      if (visitorStatus === 'visited') return { success: false, error: 'This visit is already marked as visited and cannot be changed to no-show.' }
      if (visitorStatus !== 'no_show') {
        if (matchingVisitor?.status === 'expected' && matchingVisitor.id) {
          const { error: noShowError } = await admin.from('visitor_logs').update({ status: 'no_show' })
            .eq('id', matchingVisitor.id).eq('organization_id', profile.organization_id).eq('status', 'expected')
          if (noShowError) {
            console.error('Could not mark site visit as no-show:', noShowError)
            return { success: false, error: 'Could not mark this site visit as a no-show.' }
          }
        } else if (!matchingVisitor) {
          let { error: insertError } = await admin.from('visitor_logs').insert({
            organization_id: profile.organization_id,
            lead_id: followup.lead_id,
            status: 'no_show',
            agent_id: profile.id,
          })
          if (insertError && /column .*agent_id|agent_id.*does not exist|PGRST204/i.test(insertError.message || '')) {
            const { error: fallbackError } = await admin.from('visitor_logs').insert({
              organization_id: profile.organization_id,
              lead_id: followup.lead_id,
              status: 'no_show',
            })
            insertError = fallbackError
          }
          if (insertError) {
            console.error('Could not create no-show visitor record:', insertError)
            return { success: false, error: 'Could not mark this site visit as a no-show.' }
          }
        } else return { success: false, error: 'This visitor record cannot be changed to no-show.' }
      }
    } else {
      if (visitorStatus === 'no_show') return { success: false, error: 'This visit is marked as a no-show. Use the no-show outcome instead.' }
      if (visitorStatus !== 'visited') return { success: false, error: 'Mark the visitor as visited in Reception before completing this site visit.' }
      if (!gps_photo_data_url || gps_latitude == null || gps_longitude == null) {
        return { success: false, error: 'A GPS-tagged site photo is required to complete a visited site visit.' }
      }
      const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(gps_photo_data_url)
      if (!match) return { success: false, error: 'Upload a valid JPG, PNG, or WebP image.' }
      const bucketName = 'site-visit-photos'
      try {
        const adminClient = createAdminClient()
        const { data: buckets, error: listError } = await adminClient.storage.listBuckets()
        if (listError) throw listError
        if (!buckets?.some(bucket => bucket.name === bucketName)) {
          const { error: bucketError } = await adminClient.storage.createBucket(bucketName, { public: false })
          if (bucketError && !bucketError.message.toLowerCase().includes('already exists')) throw bucketError
        }
        const extension = match[1] === 'jpeg' ? 'jpg' : match[1]
        photoPath = `${profile.organization_id}/${followup.lead_id}/${id}/${Date.now()}.${extension}`
        const { error: uploadError } = await adminClient.storage.from(bucketName).upload(photoPath, Buffer.from(match[2], 'base64'), {
          contentType: `image/${match[1] === 'jpg' ? 'jpeg' : match[1]}`,
          upsert: false,
        })
        if (uploadError) throw uploadError
      } catch (uploadError) {
        console.error('Could not save site visit photo:', uploadError)
        return { success: false, error: 'Could not save the site visit photo. Please retry.' }
      }
    }
  }

  const completionNotes = followup.type === 'site_visit' && outcome === 'no_show'
    ? [outcome_notes, 'Site visit marked as no-show.'].filter(Boolean).join('\n')
    : outcome_notes
  const finalNotes = completionNotes
    ? `${followup.notes ? `${followup.notes}\n` : ''}Outcome: ${completionNotes}`
    : followup.notes

  const { error } = await supabase
    .from('followups')
    .update({
      status: 'completed',
      completed_at: new Date().toISOString(),
      completed_by: profile.id,
      notes: finalNotes,
      resolution_required: false,
    } as never)
    .eq('id', id)

  if (error) {
    console.error('Failed to complete follow-up:', error)
    return { success: false, error: 'Failed to update follow-up' }
  }

  if (followup.type === 'call') {
    const { error: queueError } = await (supabase as any).from('call_queue').update({ status: 'completed' })
      .eq('organization_id', profile.organization_id).eq('related_followup_id', id).eq('status', 'pending')
    if (queueError) console.error('Follow-up completed, but its pending queue item could not be closed:', queueError)
  }

  // Sync lead next_follow_up date
  await syncLeadNextFollowUp(supabase, followup.lead_id)

  // Log activity
  await supabase.from('lead_activities').insert({
    lead_id: followup.lead_id,
    organization_id: profile.organization_id,
    performed_by: profile.id,
    type: followup.type === 'site_visit' ? 'site_visit' : followup.type === 'call' ? 'call' : 'note',
    title: followup.type === 'site_visit' && outcome === 'no_show' ? 'Site visit marked as no-show' : `Follow-up completed (${followup.type})`,
    body: completionNotes || 'Marked as completed.',
    metadata: photoPath
      ? { gps_photo_path: photoPath, gps_latitude, gps_longitude, visitor_status: visitorStatus }
      : { visitor_status: outcome === 'no_show' ? 'no_show' : visitorStatus },
  } as never)

  revalidatePath('/followups')
  revalidatePath('/call-board')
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
    .select('lead_id, type, due_at, organization_id')
    .eq('id', id)
    .eq('organization_id', profile.organization_id)
    .single() as { data: { lead_id: string; type: string; due_at: string } | null }

  if (!followup) return { success: false, error: 'Follow-up not found' }

  const { error } = await supabase
    .from('followups')
    .delete()
    .eq('id', id)
    .eq('organization_id', profile.organization_id)

  if (error) {
    console.error('Failed to delete follow-up:', error)
    return { success: false, error: 'Failed to cancel follow-up' }
  }

  if (followup.type === 'site_visit') {
    try {
      await revertLeadStatusAfterSiteVisitCancellation(createAdminClient(), followup.lead_id, profile.organization_id, profile.id)
    } catch (statusError) {
      console.error('Site visit was deleted but lead status could not be reverted:', statusError)
    }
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
