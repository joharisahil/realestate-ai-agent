import { createAdminClient } from '@/lib/supabase/admin'

export type LifecycleTriggerResult =
  | { shouldStartNew: true; reason: 'auto_status_change' | 'inactivity_30_days'; suggestManual?: boolean; daysInactive?: number }
  | { shouldStartNew: false }

const FINAL_LEAD_STATUSES = new Set(['converted', 'lost', 'junk'])

export async function ensureInitialLifecycle(leadId: string, organizationId: string, startedBy?: string | null) {
  const admin: any = createAdminClient()
  const { data: lead, error: leadError } = await admin.from('leads')
    .select('id, lifecycle_id, assigned_to')
    .eq('id', leadId).eq('organization_id', organizationId).maybeSingle()
  if (leadError) throw leadError
  if (!lead) throw new Error('Lead not found while initializing its lifecycle.')
  if (lead.lifecycle_id) return lead.lifecycle_id as string

  const { data: latest, error: lifecycleError } = await admin.from('lead_lifecycles')
    .select('id, lifecycle_number')
    .eq('lead_id', leadId).eq('organization_id', organizationId)
    .order('lifecycle_number', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (lifecycleError) throw lifecycleError
  if (latest) {
    const { error } = await admin.from('leads').update({ lifecycle_id: latest.id })
      .eq('id', leadId).eq('organization_id', organizationId)
    if (error) throw error
    return latest.id as string
  }

  const { data: lifecycle, error: insertError } = await admin.from('lead_lifecycles').insert({
    lead_id: leadId,
    organization_id: organizationId,
    lifecycle_number: 1,
    status: 'active',
    started_by: startedBy || lead.assigned_to || null,
  }).select('id').single()
  if (insertError) throw insertError
  const { error: updateError } = await admin.from('leads').update({ lifecycle_id: lifecycle.id })
    .eq('id', leadId).eq('organization_id', organizationId)
  if (updateError) throw updateError
  return lifecycle.id as string
}

export async function checkLifecycleTriggerForLead(leadId: string): Promise<LifecycleTriggerResult> {
  const admin: any = createAdminClient()
  const { data: lead, error: leadError } = await admin.from('leads')
    .select('id, organization_id, status, lifecycle_id, created_at')
    .eq('id', leadId).maybeSingle()
  if (leadError) throw leadError
  if (!lead) throw new Error('Lead not found while checking lifecycle trigger.')

  if (lead.lifecycle_id) {
    const { data: currentLifecycle, error: currentLifecycleError } = await admin.from('lead_lifecycles')
      .select('id, lifecycle_number, status')
      .eq('id', lead.lifecycle_id)
      .maybeSingle()
    if (currentLifecycleError) throw currentLifecycleError
    if (!currentLifecycle) throw new Error('Lead points to a lifecycle that no longer exists.')
  }

  if (FINAL_LEAD_STATUSES.has(String(lead.status))) {
    return { shouldStartNew: true, reason: 'auto_status_change' }
  }

  const { data: latestActivity, error: activityError } = await admin.from('lead_activities')
    .select('created_at')
    .eq('lead_id', leadId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (activityError) throw activityError

  const lastActivityAt = latestActivity?.created_at || lead.created_at
  const lastActivityTime = lastActivityAt ? new Date(lastActivityAt).getTime() : Number.NaN
  const inactiveForThirtyDays = Number.isFinite(lastActivityTime) &&
    Date.now() - lastActivityTime >= 30 * 24 * 60 * 60 * 1000
  if (inactiveForThirtyDays) {
    return {
      shouldStartNew: true,
      reason: 'inactivity_30_days',
      suggestManual: true,
      daysInactive: Math.floor((Date.now() - lastActivityTime) / (24 * 60 * 60 * 1000)),
    }
  }
  return { shouldStartNew: false }
}

export async function startNewLifecycleForLead(leadId: string, triggerReason: string, actorId?: string | null) {
  const admin: any = createAdminClient()
  const { data: lead, error: leadError } = await admin.from('leads')
    .select('id, organization_id, lifecycle_id, status, assigned_to')
    .eq('id', leadId).maybeSingle()
  if (leadError) throw leadError
  if (!lead) throw new Error('Lead not found while starting a lifecycle.')

  await ensureInitialLifecycle(lead.id, lead.organization_id, actorId || lead.assigned_to)
  const { data: lifecycles, error: lifecycleError } = await admin.from('lead_lifecycles')
    .select('id, lifecycle_number, status')
    .eq('lead_id', leadId).eq('organization_id', lead.organization_id)
    .order('lifecycle_number', { ascending: false })
  if (lifecycleError) throw lifecycleError

  const current = (lifecycles || []).find((item: { id: string; status: string }) => item.status === 'active')
  const nextNumber = Math.max(0, ...(lifecycles || []).map((item: { lifecycle_number: number }) => Number(item.lifecycle_number) || 0)) + 1
  const now = new Date().toISOString()
  if (current) {
    const closedStatus = FINAL_LEAD_STATUSES.has(String(lead.status)) ? String(lead.status) : 'closed'
    const { error } = await admin.from('lead_lifecycles')
      .update({ status: closedStatus, end_date: now })
      .eq('id', current.id).eq('organization_id', lead.organization_id)
    if (error) throw error
  }

  const performerId = actorId || lead.assigned_to || null
  const { data: nextLifecycle, error: insertError } = await admin.from('lead_lifecycles').insert({
    lead_id: lead.id,
    organization_id: lead.organization_id,
    lifecycle_number: nextNumber,
    status: 'active',
    started_by: performerId,
  }).select('id').single()
  if (insertError) throw insertError

  const { error: leadUpdateError } = await admin.from('leads').update({ lifecycle_id: nextLifecycle.id })
    .eq('id', lead.id).eq('organization_id', lead.organization_id)
  if (leadUpdateError) throw leadUpdateError

  const { error: activityError } = await admin.from('lead_activities').insert({
    lead_id: lead.id,
    organization_id: lead.organization_id,
    lifecycle_id: nextLifecycle.id,
    performed_by: performerId,
    type: 'note',
    title: `New lifecycle started (trigger: ${triggerReason})`,
    body: `Lifecycle #${nextNumber} started.`,
    metadata: { lifecycle_number: nextNumber, trigger_reason: triggerReason },
  })
  if (activityError) throw activityError
  return nextLifecycle.id as string
}

export async function revertLifecycleForLead(leadId: string, actorId?: string | null) {
  const admin: any = createAdminClient()
  const { data: lead, error: leadError } = await admin.from('leads')
    .select('id, organization_id, lifecycle_id, assigned_to')
    .eq('id', leadId).maybeSingle()
  if (leadError) throw leadError
  if (!lead) throw new Error('Lead not found while reverting lifecycle.')

  const { data: lifecycles, error: lifecycleError } = await admin.from('lead_lifecycles')
    .select('id, lifecycle_number, status')
    .eq('lead_id', leadId).eq('organization_id', lead.organization_id)
    .order('lifecycle_number', { ascending: false })
  if (lifecycleError) throw lifecycleError
  const current = (lifecycles || []).find((item: { id: string; status: string }) => item.id === lead.lifecycle_id)
    || (lifecycles || []).find((item: { status: string }) => item.status === 'active')
  const previous = (lifecycles || []).find((item: { id: string; status: string }) => item.id !== current?.id && item.status !== 'active')
  if (!current || !previous) throw new Error('There is no previous lifecycle to restore.')

  for (const table of ['calls', 'lead_activities', 'followups', 'property_shares', 'property_views']) {
    const { error } = await admin.from(table).update({ lifecycle_id: previous.id })
      .eq('lifecycle_id', current.id).eq('organization_id', lead.organization_id)
    if (error) throw error
  }

  const { error: deleteError } = await admin.from('lead_lifecycles').delete()
    .eq('id', current.id).eq('organization_id', lead.organization_id)
  if (deleteError) throw deleteError
  const { error: restoreError } = await admin.from('lead_lifecycles').update({ status: 'active', end_date: null })
    .eq('id', previous.id).eq('organization_id', lead.organization_id)
  if (restoreError) throw restoreError
  const { error: leadUpdateError } = await admin.from('leads').update({ lifecycle_id: previous.id })
    .eq('id', lead.id).eq('organization_id', lead.organization_id)
  if (leadUpdateError) throw leadUpdateError

  const { error: activityError } = await admin.from('lead_activities').insert({
    lead_id: lead.id,
    organization_id: lead.organization_id,
    lifecycle_id: previous.id,
    performed_by: actorId || lead.assigned_to || null,
    type: 'note',
    title: 'Lifecycle reverted',
    body: `Restored lifecycle #${previous.lifecycle_number}.`,
    metadata: { restored_lifecycle_id: previous.id, removed_lifecycle_id: current.id },
  })
  if (activityError) throw activityError
  return previous.id as string
}
