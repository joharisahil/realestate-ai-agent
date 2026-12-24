import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { AlertTriangle, ArrowLeft, CalendarClock, Home, MapPin, Sparkles, Target } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { findMatchingProperties, type MatchedProperty } from '@/services/ai/matching.service'
import type { CallAnalysis } from '@/services/ai/analysis.service'
import PreCallActions from '@/components/leads/pre-call-actions'
import { formatCurrency } from '@/lib/utils'

type LeadBrief = {
  id: string
  organization_id: string
  full_name: string
  phone: string | null
  status: string
  lifecycle_id: string | null
  interested_in: string | null
  budget_min: number | null
  budget_max: number | null
  location_preference: string | null
  assigned_to: string | null
}

function displayDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '—'
}

export default async function LeadPreCallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: lead } = await (supabase as any).from('leads')
    .select('id, organization_id, full_name, phone, status, lifecycle_id, interested_in, budget_min, budget_max, location_preference, assigned_to')
    .eq('id', id)
    .maybeSingle() as { data: LeadBrief | null }
  if (!lead) notFound()

  let lifecycleId = lead.lifecycle_id
  if (!lifecycleId) {
    const { data: lifecycle } = await (supabase as any).from('lead_lifecycles')
      .select('id').eq('lead_id', id).eq('status', 'active')
      .order('lifecycle_number', { ascending: false }).limit(1).maybeSingle()
    lifecycleId = lifecycle?.id ?? null
  }

  let latestCallQuery = (supabase as any).from('calls')
    .select('id, created_at, duration, status, recording_url, ai_insights, requirements_override')
    .eq('lead_id', id)
    .eq('organization_id', lead.organization_id)
  let followupsQuery = (supabase as any).from('followups')
    .select('id, type, status, due_at, created_at, notes')
    .eq('lead_id', id)
    .eq('organization_id', lead.organization_id)
  if (lifecycleId) {
    latestCallQuery = latestCallQuery.eq('lifecycle_id', lifecycleId)
    followupsQuery = followupsQuery.eq('lifecycle_id', lifecycleId)
  }
  let nextFollowupQuery = (supabase as any).from('followups').select('id, type, status, due_at, notes')
    .eq('lead_id', id).eq('organization_id', lead.organization_id)
    .eq('status', 'pending').gte('due_at', new Date().toISOString())
  if (lifecycleId) nextFollowupQuery = nextFollowupQuery.eq('lifecycle_id', lifecycleId)

  let inboundActivityQuery = (supabase as any).from('lead_activities').select('id')
    .eq('lead_id', id).eq('organization_id', lead.organization_id)
    .eq('type', 'call').like('title', 'Inbound call received from %')
  let pendingFollowupsQuery = (supabase as any).from('followups')
    .select('id', { count: 'exact', head: true })
    .eq('lead_id', id).eq('organization_id', lead.organization_id).eq('status', 'pending')
  if (lifecycleId) {
    inboundActivityQuery = inboundActivityQuery.eq('lifecycle_id', lifecycleId)
    pendingFollowupsQuery = pendingFollowupsQuery.eq('lifecycle_id', lifecycleId)
  }

  const [callResult, lastFollowupResult, nextFollowupResult, inboundActivityResult, pendingFollowupsResult] = await Promise.all([
    latestCallQuery.order('created_at', { ascending: false }).limit(1).maybeSingle(),
    followupsQuery.order('created_at', { ascending: false }).limit(1).maybeSingle(),
    nextFollowupQuery.order('due_at', { ascending: true }).limit(1).maybeSingle(),
    inboundActivityQuery.limit(1).maybeSingle(),
    pendingFollowupsQuery,
  ])
  const call = callResult.data as { id: string; created_at: string; duration: number | null; status: string; recording_url: string | null; ai_insights: CallAnalysis | null; requirements_override: Record<string, unknown> | null } | null
  const lastFollowup = lastFollowupResult.data as { id: string; type: string; status: string; due_at: string; created_at: string; notes: string | null } | null
  const nextFollowup = nextFollowupResult.data as { id: string; type: string; status: string; due_at: string; notes: string | null } | null
  const showInboundFollowupBanner = Boolean(inboundActivityResult.data && (pendingFollowupsResult.count ?? 0) > 0)
  const requirements = (call?.requirements_override ?? call?.ai_insights?.requirements ?? {
    property_type: lead.interested_in,
    configuration: lead.interested_in,
    budget_min: lead.budget_min,
    budget_max: lead.budget_max,
    location: lead.location_preference,
    timeline: null,
    financing_needed: null,
  }) as CallAnalysis['requirements']
  let suggestions: MatchedProperty[] = []
  try {
    suggestions = (await findMatchingProperties(requirements, lead.organization_id)).slice(0, 2)
  } catch (error) {
    console.error('Could not load pre-call property suggestions:', error)
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-3"><Link href="/call-board" aria-label="Back to call board" className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" /></Link><div><p className="text-xs text-slate-500">Pre-Call Brief</p><h1 className="text-xl font-semibold text-slate-900">{lead.full_name}</h1><p className="mt-1 text-sm text-slate-500">{lead.phone || 'No phone number'} · {lead.status}</p></div></div>
        <Link href={`/leads/${id}`} className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">View Complete Details</Link>
      </header>

      <PreCallActions leadId={lead.id} phone={lead.phone} />

      {showInboundFollowupBanner && <aside role="status" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <p className="text-sm font-medium">Client called inbound. Existing follow-up(s) are still pending. Review and complete or reschedule.</p>
      </aside>}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Target className="h-4 w-4 text-blue-600" />Requirements</h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <Requirement label="Property type" value={requirements.property_type} />
            <Requirement label="Configuration" value={requirements.configuration} />
            <Requirement label="Budget" value={requirements.budget_min != null || requirements.budget_max != null ? `${requirements.budget_min != null ? formatCurrency(requirements.budget_min) : 'No minimum'} – ${requirements.budget_max != null ? formatCurrency(requirements.budget_max) : 'No maximum'}` : null} />
            <Requirement label="Location" value={requirements.location} />
            <Requirement label="Timeline" value={requirements.timeline} />
          </dl>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Sparkles className="h-4 w-4 text-blue-600" />Last Call Summary</h2>
          {call?.ai_insights?.summary ? <><p className="mt-3 text-sm leading-6 text-slate-700">{call.ai_insights.summary}</p><p className="mt-3 text-xs text-slate-500">{displayDate(call.created_at)}{call.duration != null ? ` · ${call.duration}s` : ''}</p></> : <p className="mt-3 text-sm text-slate-500">No analyzed call is available in this lifecycle.</p>}
        </section>
        <FollowupCard title="Last Follow-up" followup={lastFollowup} />
        <FollowupCard title="Next Follow-up" followup={nextFollowup} />
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Home className="h-4 w-4 text-blue-600" />Suggested Properties</h2>
        {suggestions.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2">{suggestions.map(property => <article key={property.id} className="rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-900">{property.title}</h3><p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5" />{property.location}</p><p className="mt-3 text-sm font-semibold text-slate-900">{formatCurrency(property.price)}</p><p className="mt-1 text-xs text-emerald-700">{property.match_score}% match</p></article>)}</div> : <p className="mt-3 text-sm text-slate-500">No property matches are available right now.</p>}
      </section>
    </div>
  )
}

function Requirement({ label, value }: { label: string; value: unknown }) {
  return <div><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 font-medium text-slate-800">{value == null || value === '' ? 'Not specified' : String(value)}</dd></div>
}

function FollowupCard({ title, followup }: { title: string; followup: { type: string; status: string; due_at: string; notes: string | null } | null }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><CalendarClock className="h-4 w-4 text-blue-600" />{title}</h2>{followup ? <div className="mt-3"><p className="text-sm font-medium capitalize text-slate-900">{followup.type.replaceAll('_', ' ')} · {followup.status}</p><p className="mt-1 text-xs text-slate-500">Due {displayDate(followup.due_at)}</p>{followup.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{followup.notes}</p>}</div> : <p className="mt-3 text-sm text-slate-500">No follow-up scheduled.</p>}</section>
}
