/** Reverts a lead's visit status only after its last pending site visit is cancelled. */
export async function revertLeadStatusAfterSiteVisitCancellation(
  db: any,
  leadId: string,
  organizationId: string,
  performedBy: string | null
) {
  const { data: lead, error: leadError } = await db.from('leads').select('status')
    .eq('id', leadId).eq('organization_id', organizationId).maybeSingle()
  if (leadError) throw leadError
  if (!lead || lead.status !== 'site_visit_scheduled') return false

  const { data: pendingVisits, error: followupError } = await db.from('followups').select('id')
    .eq('lead_id', leadId).eq('organization_id', organizationId)
    .eq('type', 'site_visit').eq('status', 'pending').limit(1)
  if (followupError) throw followupError
  if (pendingVisits?.length) return false

  const { data: updatedLead, error: updateError } = await db.from('leads').update({ status: 'interested' })
    .eq('id', leadId).eq('organization_id', organizationId).eq('status', 'site_visit_scheduled')
    .select('id').maybeSingle()
  if (updateError) throw updateError
  if (!updatedLead) return false

  const { error: activityError } = await db.from('lead_activities').insert({
    lead_id: leadId,
    organization_id: organizationId,
    performed_by: performedBy,
    type: 'status_change',
    title: 'Site visit cancelled. Status reverted.',
    body: 'Lead status changed from Site Visit Scheduled to Interested because no pending site visit remains.',
    metadata: { previous_status: 'site_visit_scheduled', status: 'interested', reason: 'site_visit_cancelled' },
  })
  if (activityError) console.error('Lead status reverted but site visit cancellation activity could not be saved:', activityError)
  return true
}
