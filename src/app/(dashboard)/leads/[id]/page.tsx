import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { AlertTriangle, ArrowLeft, CalendarDays, History, Mail, MessageCircle, Phone, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { StatusBadge, PriorityBadge, SourceBadge } from '@/components/leads/lead-badges'
import LeadStatusUpdater from '@/components/leads/lead-status-updater'
import LeadAgentAssignment from '@/components/leads/lead-agent-assignment'
import LeadBranchTransfer from '@/components/leads/lead-branch-transfer'
import LeadNoteForm from '@/components/leads/lead-note-form'
import LifecycleActionButtons from '@/components/leads/lifecycle-action-buttons'
import LifecycleCallSections from '@/components/leads/lifecycle-call-sections'
import PendingActionsResolver, { GuardedWhatsAppButton, type PendingAction } from '@/components/leads/pending-actions-resolver'
import { getActiveLifecycle, getLatestLifecycle, getPreviousLifecycle, getLifecycleWithCallSections } from '@/modules/leads/lifecycle-queries'
import { checkLifecycleTriggerForLead } from '@/services/lead-lifecycle.service'
import { isManagerLike } from '@/lib/permissions'
import { getBranchesForOrg } from '@/modules/branches/queries'

type LeadDetailRow = {
  id: string
  organization_id: string
  full_name: string
  phone: string | null
  email: string | null
  source: string
  status: string
  priority: string
  lifecycle_id: string | null
  branch_id: string | null
  assigned_to: string | null
  created_at: string
  profiles: { id: string; full_name: string; email?: string; avatar_url?: string | null; phone?: string } | null
}

function normalizePendingActions(rows: Array<Record<string, any>>): PendingAction[] {
  return rows.flatMap(row => {
    const source = String(row.action_type || row.source_type || row.entity_type || row.action_source || row.kind || row.source || (row.type === 'queue' ? 'queue' : '')).toLowerCase()
    const actionType = /queue/.test(source) || row.queue_id || row.call_queue_id || row.call_queue_item_id || row.queue_item_id || (row.related_followup_id && !row.followup_id) ? 'queue' : 'followup'
    if (actionType === 'queue' && row.related_followup_id) return []
    const idValue = actionType === 'queue'
      ? row.action_id || row.entity_id || row.queue_id || row.call_queue_id || row.call_queue_item_id || row.queue_item_id || row.id
      : row.action_id || row.entity_id || row.followup_id || row.id
    if (!idValue) return []
    const status = String(row.status || 'pending')
    if (['completed', 'cancelled', 'failed'].includes(status)) return []
    const dueAt = row.due_at || row.scheduled_at || row.next_at || null
    const fallbackType = actionType === 'queue' ? 'Call queued' : `${String(row.type || 'Follow-up').replaceAll('_', ' ')} follow-up`
    const rawPendingType = String(row.followup_type || row.type || '')
    const pendingActionType: PendingAction['pendingActionType'] = actionType === 'queue'
      ? 'call'
      : (['call', 'whatsapp', 'site_visit', 'reminder'].includes(rawPendingType) ? rawPendingType as PendingAction['pendingActionType'] : 'reminder')
    return [{
      id: String(idValue),
      actionType,
      pendingActionType,
      title: String(row.title || fallbackType),
      notes: row.notes ? String(row.notes) : null,
      dueAt: dueAt ? String(dueAt) : null,
      relatedFollowupId: row.related_followup_id ? String(row.related_followup_id) : null,
      status,
    }]
  })
}

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: lead } = await supabase.from('leads')
    .select('*, profiles:assigned_to ( id, full_name, email, avatar_url, phone )')
    .eq('id', id)
    .maybeSingle() as { data: LeadDetailRow | null }
  if (!lead) notFound()

  const [viewer, agents, activeLifecycle, trigger] = await Promise.all([
    supabase.from('profiles').select('role, role_id').eq('id', user.id).maybeSingle()
      .then(async ({ data }) => {
        const profile = data as { role: string; role_id: string | null } | null
        if (!profile?.role_id) return profile
        const { data: role } = await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
        const profileRole = (profile.role || '').toLowerCase()
        return { ...profile, role: profileRole === 'superadmin' ? 'superadmin' : role?.role_key || profile.role }
      }),
    supabase.from('profiles').select('id, full_name').eq('organization_id', lead.organization_id).eq('is_active', true).eq('branch_id', lead.branch_id || '00000000-0000-0000-0000-000000000000').order('full_name')
      .then(({ data }) => data as Array<{ id: string; full_name: string }> | null),
    getActiveLifecycle(id),
    checkLifecycleTriggerForLead(id),
  ])
  const lifecycle = activeLifecycle || await getLatestLifecycle(id)
  const lifecycleId = lifecycle?.id ?? lead.lifecycle_id
  let pendingFollowupQuery = (supabase as any).from('followups')
    .select('id, type, due_at')
    .eq('lead_id', lead.id)
    .eq('organization_id', lead.organization_id)
    .eq('status', 'pending')
  if (lifecycleId) pendingFollowupQuery = pendingFollowupQuery.eq('lifecycle_id', lifecycleId)
  const [lifecycleData, previousLifecycle, availableProperties, pendingActionsResult] = await Promise.all([
    lifecycleId ? getLifecycleWithCallSections(lifecycleId) : Promise.resolve(null),
    lifecycle ? getPreviousLifecycle(id, lifecycle.lifecycle_number) : Promise.resolve(null),
    (supabase as any).from('properties').select('id, title, location')
      .eq('organization_id', lead.organization_id).eq('availability', 'available')
      .order('created_at', { ascending: false }).limit(100)
      .then((result: { data: Array<{ id: string; title: string; location: string }> | null }) => result.data ?? []),
    (supabase as any).from('pending_actions').select('*')
      .eq('lead_id', lead.id).eq('organization_id', lead.organization_id).eq('status', 'pending'),
  ])
  if (pendingActionsResult.error) console.error('Could not load pending actions for lead:', pendingActionsResult.error)
  const normalizedPendingActions = normalizePendingActions((pendingActionsResult.data ?? []) as Array<Record<string, any>>)
  const pendingFollowupIds = normalizedPendingActions.filter(action => action.actionType === 'followup').map(action => action.id)
  let pendingActions = normalizedPendingActions
  if (pendingFollowupIds.length) {
    const { data: followupSuggestions, error: suggestionLookupError } = await (supabase as any).from('followups')
      .select('id, notes, due_at, ai_suggested_action, ai_suggestion_reason, ai_suggestion_hash')
      .eq('lead_id', lead.id)
      .eq('organization_id', lead.organization_id)
      .in('id', pendingFollowupIds) as {
        data: Array<{ id: string; notes: string | null; due_at: string; ai_suggested_action: string | null; ai_suggestion_reason: string | null; ai_suggestion_hash: string | null }> | null
        error: unknown
      }
    if (suggestionLookupError) console.error('Could not load cached follow-up suggestions:', suggestionLookupError)
    const followupById = new Map((followupSuggestions ?? []).map(item => [item.id, item]))
    pendingActions = normalizedPendingActions.map(action => {
      const followup = followupById.get(action.id)
      if (!followup) return action
      const suggestedAction = ['remove', 'modify', 'reschedule', 'keep'].includes(followup.ai_suggested_action || '')
        ? followup.ai_suggested_action as PendingAction['aiSuggestedAction']
        : null
      return {
        ...action,
        notes: followup.notes,
        dueAt: followup.due_at,
        aiSuggestedAction: suggestedAction,
        aiSuggestionReason: followup.ai_suggestion_reason,
        aiSuggestionHash: followup.ai_suggestion_hash,
      }
    })
  }
  const { data: pendingFollowup, error: pendingFollowupError } = await pendingFollowupQuery
    .order('due_at', { ascending: true, nullsFirst: false })
    .limit(1)
    .maybeSingle() as {
      data: { id: string; type: string; due_at: string | null } | null
      error: unknown
    }
  if (pendingFollowupError) console.error('Could not load pending lead follow-up:', pendingFollowupError)
  const canManageAssignment = isManagerLike(viewer?.role)
  const isSuperadmin = (viewer?.role || '').toLowerCase() === 'superadmin'
  const branches = isSuperadmin ? await getBranchesForOrg(lead.organization_id) : []
  const displayedAgentId = lead.assigned_to || lifecycleData?.calls.at(-1)?.call.agent_id || null
  const assignedAgent = lead.profiles || lifecycleData?.calls.at(-1)?.call.agent || null
  const latestCall = lifecycleData?.calls.at(-1)?.call
  const latestInsights = latestCall?.ai_insights && typeof latestCall.ai_insights === 'object'
    ? latestCall.ai_insights as Record<string, any>
    : {}
  const callBrief = {
    lastCallId: latestCall?.id || null,
    summary: typeof latestInsights.summary === 'string' ? latestInsights.summary : null,
    transcript: typeof latestCall?.transcript === 'string' ? latestCall.transcript : null,
    requirements: (latestCall?.requirements_override || latestInsights.requirements || null) as Record<string, unknown> | null,
  }

  return (
    <PendingActionsResolver leadId={lead.id} leadStatus={lead.status} actions={pendingActions} callBrief={callBrief}>
    <div className="mx-auto w-full max-w-[1500px] space-y-6 pb-8">
      <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-start gap-3">
          <Link href="/leads" aria-label="Back to leads" className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-semibold text-slate-900 sm:text-2xl">{lead.full_name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
              {lead.phone && <a href={`tel:${lead.phone}`} className="inline-flex items-center gap-1.5 hover:text-blue-700"><Phone className="h-3.5 w-3.5" />{lead.phone}</a>}
              {lead.email && <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 hover:text-blue-700"><Mail className="h-3.5 w-3.5" />{lead.email}</a>}
              <SourceBadge source={lead.source} />
              {lifecycle && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">Lifecycle #{lifecycle.lifecycle_number}</span>}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2"><StatusBadge status={lead.status as never} /><PriorityBadge priority={lead.priority as never} /><LeadStatusUpdater leadId={lead.id} currentStatus={lead.status} /></div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
          <a href={lead.phone ? `tel:${lead.phone}` : undefined} aria-disabled={!lead.phone} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 aria-disabled:pointer-events-none aria-disabled:opacity-50"><Phone className="h-4 w-4" />Call</a>
          {lead.phone ? <GuardedWhatsAppButton href={`https://wa.me/${lead.phone.replace(/\D/g, '')}`} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"><MessageCircle className="h-4 w-4" />WhatsApp</GuardedWhatsAppButton> : <button disabled className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 opacity-50"><MessageCircle className="h-4 w-4" />WhatsApp</button>}
          <a href="#schedule-follow-up" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><CalendarDays className="h-4 w-4" />Follow-up</a>
          <Link href={`/leads/${id}/history`} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><History className="h-4 w-4" />View Full History</Link>
        </div>
      </header>

      {pendingFollowup && <aside role="status" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <p className="text-sm font-medium">⚠️ Pending follow-up: {pendingFollowup.type.replaceAll('_', ' ')} scheduled for {pendingFollowup.due_at ? new Date(pendingFollowup.due_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : 'a time to be determined'}. Review after this call.</p>
      </aside>}

      {lifecycle && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-slate-900">Lifecycle #{lifecycle.lifecycle_number}</h2><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium capitalize text-slate-700">{lifecycle.status}</span></div>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                <span>Started {new Date(lifecycle.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' })}</span>
                <span className="inline-flex items-center gap-1"><UserRound className="h-3.5 w-3.5" />Assigned agent: {assignedAgent?.full_name || 'No agent assigned'}</span>
              </div>
            </div>
            {canManageAssignment && <LeadAgentAssignment leadId={lead.id} currentAgentId={displayedAgentId} agents={agents || []} />}
            {isSuperadmin && <LeadBranchTransfer leadId={lead.id} currentBranchId={lead.branch_id} branches={branches.map(({ id, name }) => ({ id, name }))} />}
          </div>
          {trigger.shouldStartNew && trigger.suggestManual && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="mb-3 text-xs text-amber-900">No activity for {trigger.daysInactive ?? 30} days. Start a new lifecycle or revert to the previous one.</p><LifecycleActionButtons leadId={id} canRevert={Boolean(previousLifecycle)} /></div>}
        </section>
      )}

      {lifecycleData && <LifecycleCallSections lead={lead} sections={lifecycleData.calls} activities={lifecycleData.activities} availableProperties={availableProperties} />}
      {!lifecycleData && <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No lifecycle or calls are recorded for this lead yet.</div>}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Add Note</h2>
        <div className="mt-4"><LeadNoteForm leadId={lead.id} /></div>
      </section>
    </div>
    </PendingActionsResolver>
  )
}
