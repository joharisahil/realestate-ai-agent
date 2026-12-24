'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { revertLeadStatusAfterSiteVisitCancellation } from '@/services/site-visit-status.service'

export type PendingActionOperation = 'complete' | 'reschedule' | 'cancel'
export type PendingActionKind = 'queue' | 'followup'

export async function resolvePendingAction(input: {
  leadId: string
  actionId: string
  actionType: PendingActionKind
  operation: PendingActionOperation
  dueAt?: string
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false as const, error: 'Not authenticated.' }

  const { data: profile } = await supabase.from('profiles').select('id, organization_id').eq('id', user.id).maybeSingle() as {
    data: { id: string; organization_id: string } | null
  }
  if (!profile) return { success: false as const, error: 'User profile not found.' }

  const { data: lead } = await (supabase as any).from('leads').select('id, lifecycle_id').eq('id', input.leadId)
    .eq('organization_id', profile.organization_id).maybeSingle()
  if (!lead) return { success: false as const, error: 'Lead not found in your organization.' }

  if (input.operation === 'reschedule') {
    const date = input.dueAt ? new Date(input.dueAt) : null
    if (!date || Number.isNaN(date.getTime())) return { success: false as const, error: 'Choose a valid date and time.' }
  }

  const table = input.actionType === 'queue' ? 'call_queue' : 'followups'
  // The call_queue RLS update policy is admin-only. Authorization and organization
  // ownership were checked above, so use the service client for these scoped writes.
  const admin = createAdminClient() as any
  const actionLookup = admin.from(table).select('*')
    .eq('id', input.actionId).eq('lead_id', input.leadId).eq('organization_id', profile.organization_id)
  const { data: row, error: lookupError } = await actionLookup.maybeSingle()
  if (lookupError) {
    console.error('Could not verify pending action:', lookupError)
    return { success: false as const, error: 'Could not load this pending action.' }
  }
  if (!row) {
    return {
      success: true as const,
      alreadyResolved: true,
      message: 'This action was already resolved.',
      resolvedActions: [{ id: input.actionId, actionType: input.actionType }],
    }
  }

  const terminalStatuses = input.actionType === 'queue'
    ? ['completed', 'failed', 'cancelled']
    : ['completed', 'cancelled', 'failed']
  const alreadyTerminal = terminalStatuses.includes(row.status)
  if (alreadyTerminal && input.operation === 'reschedule') {
    return {
      success: true as const,
      alreadyResolved: true,
      message: 'This action was already resolved.',
      resolvedActions: [{ id: row.id, actionType: input.actionType }],
    }
  }
  const effectiveOperation: PendingActionOperation = alreadyTerminal
    ? (row.status === 'completed' ? 'complete' : 'cancel')
    : input.operation
  const actionId = input.actionId
  const relatedFollowupId = input.actionType === 'queue' ? row.related_followup_id ?? null : null
  if (input.actionType === 'queue' && effectiveOperation === 'cancel') {
    console.log('Cancelling queue item:', actionId, 'and linked followup:', relatedFollowupId)
  }

  const update: Record<string, unknown> = effectiveOperation === 'complete'
    ? { status: 'completed', ...(input.actionType === 'followup' ? { resolution_required: false } : {}) }
    : effectiveOperation === 'reschedule'
      ? {
          [input.actionType === 'queue' ? 'scheduled_at' : 'due_at']: new Date(input.dueAt!).toISOString(),
          ...(input.actionType === 'followup' ? { resolution_required: false, ...(row.status === 'missed' ? { status: 'pending' } : {}) } : {}),
        }
      : { status: 'cancelled', ...(input.actionType === 'followup' ? { resolution_required: false } : {}) }

  let updated = alreadyTerminal ? { id: row.id } : null
  if (!alreadyTerminal) {
    let actionUpdate = admin.from(table).update(update)
      .eq('id', row.id).eq('organization_id', profile.organization_id)
    actionUpdate = input.actionType === 'queue'
      ? actionUpdate.eq('status', 'pending')
      : actionUpdate.in('status', ['pending', 'missed'])
    const { data, error: updateError } = await actionUpdate.select('id').maybeSingle()
    if (updateError) {
      console.error('Could not resolve pending action:', updateError)
      return { success: false as const, error: 'Could not update this action. Please try again.' }
    }
    updated = data
  }
  if (!updated) {
    return {
      success: true as const,
      alreadyResolved: true,
      message: 'This action was already resolved.',
      resolvedActions: [{ id: row.id, actionType: input.actionType }],
    }
  }

  const linkedResolution: 'completed' | 'cancelled' = effectiveOperation === 'complete' ? 'completed' : 'cancelled'
  const resolvedActions: Array<{ id: string; actionType: 'queue' | 'followup' }> = [
    { id: row.id, actionType: input.actionType },
  ]

  if (input.actionType === 'queue' && relatedFollowupId && effectiveOperation !== 'reschedule') {
    const followupStatus = linkedResolution
    const { error: followupError } = await admin.from('followups').update({
      status: followupStatus,
      ...(followupStatus === 'completed' ? { completed_at: new Date().toISOString(), completed_by: profile.id } : {}),
      resolution_required: false,
    }).eq('id', relatedFollowupId).eq('lead_id', input.leadId).eq('organization_id', profile.organization_id)
      .in('status', ['pending', 'missed'])
    if (followupError) {
      console.error('Queue item was resolved, but its linked follow-up could not be updated:', followupError)
      return { success: false as const, error: 'Queue item was updated, but its linked follow-up could not be updated.' }
    }
    resolvedActions.push({ id: relatedFollowupId, actionType: 'followup' })
  }

  if (input.actionType === 'followup' && effectiveOperation !== 'reschedule') {
    const { data: linkedQueueRows, error: queueLookupError } = await admin.from('call_queue').select('id')
      .eq('lead_id', input.leadId).eq('organization_id', profile.organization_id)
      .eq('related_followup_id', row.id)
    if (queueLookupError) {
      console.error('Follow-up was resolved, but its linked queue item could not be loaded:', queueLookupError)
      return { success: false as const, error: 'Follow-up was updated, but its linked queue item could not be loaded.' }
    }
    if (linkedQueueRows?.length) {
      const queueStatus = linkedResolution === 'completed' ? 'completed' : 'cancelled'
      const { error: queueUpdateError } = await admin.from('call_queue').update({ status: queueStatus })
        .eq('lead_id', input.leadId).eq('organization_id', profile.organization_id)
        .eq('related_followup_id', row.id).eq('status', 'pending')
      if (queueUpdateError) {
        console.error('Follow-up was resolved, but its linked queue item could not be updated:', queueUpdateError)
        return { success: false as const, error: 'Follow-up was updated, but its linked queue item could not be updated.' }
      }
      resolvedActions.push(...linkedQueueRows.map((linked: { id: string }) => ({ id: linked.id, actionType: 'queue' as const })))
    }
  }

  if (input.actionType === 'followup' && effectiveOperation === 'cancel' && row.type === 'site_visit') {
    try {
      await revertLeadStatusAfterSiteVisitCancellation(admin, input.leadId, profile.organization_id, profile.id)
    } catch (statusError) {
      console.error('Site visit was cancelled but lead status could not be reverted:', statusError)
    }
  }

  if ((input.actionType === 'followup' || (input.actionType === 'queue' && relatedFollowupId)) && effectiveOperation !== 'reschedule') {
    const { data: nextFollowup } = await admin.from('followups').select('due_at')
      .eq('lead_id', input.leadId).eq('organization_id', profile.organization_id).eq('status', 'pending')
      .order('due_at', { ascending: true }).limit(1).maybeSingle()
    await admin.from('leads').update({ next_follow_up: nextFollowup?.due_at ?? null })
      .eq('id', input.leadId).eq('organization_id', profile.organization_id)
  }

  if (!alreadyTerminal) {
    const operationTitle = effectiveOperation === 'complete' ? 'completed' : effectiveOperation === 'cancel' ? 'cancelled' : 'rescheduled'
    const { error: activityError } = await supabase.from('lead_activities').insert({
      lead_id: input.leadId,
      organization_id: profile.organization_id,
      lifecycle_id: lead.lifecycle_id,
      performed_by: profile.id,
      type: input.actionType === 'queue' ? 'call' : 'follow_up_set',
      title: `Pending ${input.actionType} action ${operationTitle}`,
      body: effectiveOperation === 'reschedule' ? `Rescheduled for ${new Date(input.dueAt!).toLocaleString()}` : null,
      metadata: { action_id: input.actionId, action_type: input.actionType, operation: effectiveOperation },
    } as never)
    if (activityError) console.error('Pending action updated, but activity logging failed:', activityError)
  }

  revalidatePath('/followups')
  revalidatePath('/call-board')
  revalidatePath('/leads')
  revalidatePath(`/leads/${input.leadId}`)
  const operationTitle = effectiveOperation === 'complete' ? 'completed' : effectiveOperation === 'cancel' ? 'cancelled' : 'rescheduled'
  return {
    success: true as const,
    alreadyResolved: alreadyTerminal,
    resolvedActions,
    message: alreadyTerminal ? 'This action was already resolved.' : `Pending action ${operationTitle}.`,
  }
}
