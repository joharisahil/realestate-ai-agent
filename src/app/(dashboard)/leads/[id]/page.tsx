import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, CalendarDays, History, Mail, MessageCircle, Phone, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { StatusBadge, PriorityBadge, SourceBadge } from '@/components/leads/lead-badges'
import LeadStatusUpdater from '@/components/leads/lead-status-updater'
import LeadAgentAssignment from '@/components/leads/lead-agent-assignment'
import LeadNoteForm from '@/components/leads/lead-note-form'
import LifecycleActionButtons from '@/components/leads/lifecycle-action-buttons'
import LifecycleCallSections from '@/components/leads/lifecycle-call-sections'
import { getActiveLifecycle, getLatestLifecycle, getPreviousLifecycle, getLifecycleWithCallSections } from '@/modules/leads/lifecycle-queries'
import { checkLifecycleTriggerForLead } from '@/services/lead-lifecycle.service'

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
  assigned_to: string | null
  created_at: string
  profiles: { id: string; full_name: string; email?: string; avatar_url?: string | null; phone?: string } | null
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
    supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
      .then(({ data }) => data as { role: string } | null),
    supabase.from('profiles').select('id, full_name').eq('organization_id', lead.organization_id).eq('is_active', true).order('full_name')
      .then(({ data }) => data as Array<{ id: string; full_name: string }> | null),
    getActiveLifecycle(id),
    checkLifecycleTriggerForLead(id),
  ])
  const lifecycle = activeLifecycle || await getLatestLifecycle(id)
  const lifecycleId = lifecycle?.id ?? lead.lifecycle_id
  const [lifecycleData, previousLifecycle, availableProperties] = await Promise.all([
    lifecycleId ? getLifecycleWithCallSections(lifecycleId) : Promise.resolve(null),
    lifecycle ? getPreviousLifecycle(id, lifecycle.lifecycle_number) : Promise.resolve(null),
    (supabase as any).from('properties').select('id, title, location')
      .eq('organization_id', lead.organization_id).eq('availability', 'available')
      .order('created_at', { ascending: false }).limit(100)
      .then((result: { data: Array<{ id: string; title: string; location: string }> | null }) => result.data ?? []),
  ])
  const canManageAssignment = viewer?.role === 'admin' || viewer?.role === 'sales_manager'
  const displayedAgentId = lead.assigned_to || lifecycleData?.calls.at(-1)?.call.agent_id || null
  const assignedAgent = lead.profiles || lifecycleData?.calls.at(-1)?.call.agent || null
  const latestCall = lifecycleData?.calls.at(-1)?.call

  return (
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
          <a href={lead.phone ? `https://wa.me/${lead.phone.replace(/\D/g, '')}` : undefined} target="_blank" rel="noreferrer" aria-disabled={!lead.phone} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 aria-disabled:pointer-events-none aria-disabled:opacity-50"><MessageCircle className="h-4 w-4" />WhatsApp</a>
          <a href="#schedule-follow-up" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><CalendarDays className="h-4 w-4" />Follow-up</a>
          <Link href={`/leads/${id}/history`} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><History className="h-4 w-4" />View Full History</Link>
        </div>
      </header>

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
  )
}
