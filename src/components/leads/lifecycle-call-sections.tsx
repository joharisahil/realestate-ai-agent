import {
  CalendarDays, CheckCheck, FileText, Mail, MapPin, MessageCircle,
  Phone, RefreshCw, Sparkles, Target, UserRound,
} from 'lucide-react'
import AiAnalysisReview from '@/components/leads/ai-analysis-review'
import AiReferralCard from '@/components/leads/ai-referral-card'
import LeadFollowupScheduler from '@/components/leads/lead-followup-scheduler'
import MatchingPropertiesSelector from '@/components/leads/matching-properties-selector'
import { findMatchingProperties, type MatchedProperty } from '@/services/ai/matching.service'
import type { CallAnalysis } from '@/services/ai/analysis.service'
import { formatCurrency } from '@/lib/utils'
import type { LifecycleCallSection, LifecycleTimelineActivity } from '@/modules/leads/lifecycle-queries'

type LeadCallContext = {
  id: string
  organization_id: string
  full_name: string
  phone: string | null
  status: string
}

function title(icon: typeof Phone, label: string) {
  const Icon = icon
  return <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Icon className="h-4 w-4 text-blue-600" />{label}</h3>
}

function DateTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</time>
}

function getRequirements(call: Record<string, any>) {
  return (call.requirements_override ?? call.ai_insights?.requirements ?? {}) as CallAnalysis['requirements']
}

async function getCallMatches(section: LifecycleCallSection, organizationId: string): Promise<MatchedProperty[]> {
  const requirements = getRequirements(section.call)
  try {
    const matches = await findMatchingProperties(requirements, organizationId)
    const sentAt = new Map<string, string>()
    for (const share of section.propertiesShared) {
      if (!sentAt.has(share.property_id)) sentAt.set(share.property_id, share.created_at)
    }
    const viewCounts = new Map<string, number>()
    for (const view of section.propertyViews) viewCounts.set(view.property_id, (viewCounts.get(view.property_id) ?? 0) + 1)
    return matches.map(property => ({
      ...property,
      was_sent: sentAt.has(property.id),
      sent_at: sentAt.get(property.id) ?? null,
      view_count: viewCounts.get(property.id) ?? 0,
    }))
  } catch (error) {
    console.error(`Unable to match properties for call ${section.call.id}:`, error)
    return []
  }
}

function Requirements({ call }: { call: Record<string, any> }) {
  const requirements = getRequirements(call)
  const fields: Array<[string, unknown]> = [
    ['Property type', requirements.property_type],
    ['Configuration', requirements.configuration],
    ['Budget', requirements.budget_min != null || requirements.budget_max != null
      ? `${requirements.budget_min != null ? formatCurrency(requirements.budget_min) : 'No minimum'} – ${requirements.budget_max != null ? formatCurrency(requirements.budget_max) : 'No maximum'}`
      : null],
    ['Location', requirements.location],
    ['Timeline', requirements.timeline],
    ['Financing', requirements.financing_needed == null ? null : requirements.financing_needed ? 'Needed' : 'Not needed'],
  ]
  return <dl className="mt-3 grid gap-3 sm:grid-cols-2">{fields.map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 text-sm font-medium text-slate-800">{value == null || value === '' ? 'Not specified' : String(value)}</dd></div>)}</dl>
}

function ReferralReadOnly({ referral }: { referral: Record<string, any> }) {
  return <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50/70 p-4"><h4 className="text-sm font-semibold text-slate-900">AI Detected a Referral</h4><dl className="mt-3 grid gap-3 sm:grid-cols-3"><div><dt className="text-[11px] uppercase text-slate-500">Name</dt><dd className="text-sm text-slate-800">{referral.name || 'Not mentioned'}</dd></div><div><dt className="text-[11px] uppercase text-slate-500">Relation</dt><dd className="text-sm text-slate-800">{referral.relation || 'Not mentioned'}</dd></div><div className="sm:col-span-3"><dt className="text-[11px] uppercase text-slate-500">Requirements</dt><dd className="whitespace-pre-wrap text-sm text-slate-800">{referral.requirements || 'Not mentioned'}</dd></div></dl></div>
}

function ShareHistory({ section }: { section: LifecycleCallSection }) {
  const viewsByProperty = new Map<string, number>()
  for (const view of section.propertyViews) viewsByProperty.set(view.property_id, (viewsByProperty.get(view.property_id) ?? 0) + 1)
  return <section className="mt-5 border-t border-slate-100 pt-4">{title(CheckCheck, 'WhatsApp Sent Properties')}{section.propertiesShared.length ? <ul className="mt-3 space-y-2">{section.propertiesShared.map(share => {
    const propertyViews = section.propertyViews.filter(view => view.property_id === share.property_id)
    return <li key={share.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm"><div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium text-slate-800">{share.property?.title ?? 'Property listing'}</span><span className="text-xs capitalize text-slate-500">{share.status || 'sent'}</span><span className="text-xs text-slate-400">{new Date(share.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>{viewsByProperty.get(share.property_id) ? <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">Viewed {viewsByProperty.get(share.property_id)}×</span> : null}</div>{propertyViews.length > 0 && <p className="mt-1 text-[11px] text-slate-500">Viewed: {propertyViews.map(view => new Date(view.viewed_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })).join(' · ')}</p>}</li>
  })}</ul> : <p className="mt-2 text-sm text-slate-500">No properties were sent during this call interval.</p>}</section>
}

function FollowupHistory({ section }: { section: LifecycleCallSection }) {
  return <section className="mt-5 border-t border-slate-100 pt-4">{title(CalendarDays, 'Follow-ups Created')}{section.followupsCreated.length ? <ul className="mt-3 space-y-2">{section.followupsCreated.map(item => <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="min-w-0 flex-1 capitalize font-medium text-slate-800">{String(item.type).replaceAll('_', ' ')}</span><span className="text-xs capitalize text-slate-500">{item.status}</span><span className="text-xs text-slate-600">Due {new Date(item.due_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span></li>)}</ul> : <p className="mt-2 text-sm text-slate-500">No follow-ups were created during this call interval.</p>}</section>
}

const ACTIVITY_ICONS: Record<string, typeof FileText> = {
  call: Phone,
  follow_up_set: CalendarDays,
  whatsapp: MessageCircle,
  property_view: MapPin,
  referral: Sparkles,
  status_change: RefreshCw,
  assignment: UserRound,
  email: Mail,
  note: FileText,
  site_visit: MapPin,
}

function ActivityTimeline({ activities, readOnly }: { activities: LifecycleTimelineActivity[]; readOnly: boolean }) {
  return <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-4">
    <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><FileText className="h-4 w-4 text-blue-600" />Activity Timeline</h2>
    <p className="mt-1 text-xs text-slate-500">{readOnly ? 'Lifecycle history' : 'Current lifecycle'} · {activities.length} activities</p>
    {activities.length ? <ol className="mt-4 max-h-[75vh] space-y-4 overflow-y-auto pr-1">{activities.map(activity => {
      const Icon = ACTIVITY_ICONS[activity.type] ?? FileText
      return <li key={activity.id} className="flex gap-2.5">
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><Icon className="h-3.5 w-3.5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold leading-5 text-slate-900">{activity.title}</p>
          {activity.body && <p className="mt-0.5 whitespace-pre-wrap text-[11px] leading-4 text-slate-600">{activity.body}</p>}
          <div className="mt-1 flex flex-wrap gap-x-2 text-[10px] text-slate-400"><time>{new Date(activity.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</time><span>· {activity.agent_name || (activity.type === 'property_view' ? 'Client' : 'System')}</span></div>
        </div>
      </li>
    })}</ol> : <p className="mt-4 text-sm text-slate-500">No activity recorded in this lifecycle.</p>}
  </aside>
}

export default async function LifecycleCallSections({
  lead,
  sections,
  readOnly = false,
  availableProperties = [],
  activities = [],
}: {
  lead: LeadCallContext
  sections: LifecycleCallSection[]
  readOnly?: boolean
  availableProperties?: Array<{ id: string; title: string; location: string }>
  activities?: LifecycleTimelineActivity[]
}) {
  const displaySections = [...sections].reverse()
  const allMatches = await Promise.all(displaySections.map(section => getCallMatches(section, lead.organization_id)))

  return <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
    <div className="min-w-0 space-y-5">{displaySections.length ? displaySections.map((section, index) => {
    const { call } = section
    const isLatest = index === 0
    const analysis = call.ai_insights as CallAnalysis | null
    const requirements = getRequirements(call)
    const matches = allMatches[index]
    const matchProperties = matches.map(property => {
      const share = section.propertiesShared.find(item => item.property_id === property.id)
      const viewCount = section.propertyViews.filter(view => view.property_id === property.id).length
      return { ...property, was_sent: Boolean(share), sent_at: share?.created_at ?? null, view_count: viewCount }
    })
    const intent = analysis?.intent
    const score = analysis?.lead_score
    return <article id={isLatest ? 'latest-call-section' : undefined} key={call.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-slate-900">{call.direction === 'inbound' ? 'Inbound call' : 'Outbound call'}</h2>{isLatest && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">Latest call</span>}</div>
          <p className="mt-1 text-xs text-slate-500"><DateTime value={call.created_at} /> · {call.agent?.full_name || 'Agent not recorded'} · {call.duration != null ? `${call.duration}s` : 'Duration unavailable'} · {call.status}</p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium capitalize text-slate-700">{call.direction || 'call'}</span>
      </header>

      {call.recording_url && <section className="mt-4">{title(Phone, 'Call Recording')}<audio controls preload="none" className="mt-2 h-10 w-full" src={call.recording_url}>Your browser does not support audio playback.</audio></section>}

      <section className="mt-5">{title(Sparkles, 'AI Call Summary')}
        {analysis ? <>
          <p className="mt-3 text-sm leading-6 text-slate-700">{analysis.summary}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Buying intent</p><p className="mt-1 text-sm font-semibold text-slate-900">{intent || 'Unknown'}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Lead score</p><p className="mt-1 text-sm font-semibold text-slate-900">{score ? `${score.score}/100 · ${score.category}` : 'Not available'}</p></div>
          </div>
          <div className="mt-3"><p className="text-xs font-semibold text-slate-500">Objections</p>{analysis.objections?.length ? <ul className="mt-2 flex flex-wrap gap-2">{analysis.objections.map((item, i) => <li key={`${item}-${i}`} className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">{item}</li>)}</ul> : <p className="mt-1 text-sm text-slate-500">No objections identified.</p>}</div>
          {analysis.recommended_next_action && <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/60 p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-blue-700">Recommended next action</p><p className="mt-1 text-sm text-slate-800">{analysis.recommended_next_action}</p></div>}
        </> : <p className="mt-2 text-sm text-slate-500">AI analysis is not available for this call yet.</p>}
      </section>

      {isLatest && !readOnly && analysis && !call.ai_approved && <AiAnalysisReview callId={call.id} leadStatus={lead.status} requirements={requirements} />}
      {call.referral && (isLatest && !readOnly
        ? <AiReferralCard callId={call.id} referral={call.referral} />
        : <ReferralReadOnly referral={call.referral} />)}

      <section className="mt-5 border-t border-slate-100 pt-4">{title(Target, 'Customer Requirements')}<Requirements call={call} /></section>

      <section className="mt-5 border-t border-slate-100 pt-4">{title(MapPin, 'Matching Properties')}
        {matchProperties.length ? isLatest && !readOnly ? <div className="mt-3"><MatchingPropertiesSelector leadId={lead.id} properties={matchProperties} /></div> : <ul className="mt-3 grid gap-2 sm:grid-cols-2">{matchProperties.map(property => <li key={property.id} className="rounded-lg border border-slate-200 p-3"><p className="text-sm font-semibold text-slate-900">{property.title}</p><p className="mt-1 text-xs text-slate-500">{property.location} · {formatCurrency(property.price)}</p>{property.match_score > 0 && <p className="mt-1 text-xs font-medium text-emerald-700">{property.match_score}% match</p>}</li>)}</ul> : <p className="mt-2 text-sm text-slate-500">No matching properties available for this call.</p>}
      </section>

      <ShareHistory section={section} />
      <FollowupHistory section={section} />

      {isLatest && !readOnly && <div className="mt-5 border-t border-slate-100 pt-4"><LeadFollowupScheduler leadId={lead.id} currentStatus={lead.status} properties={availableProperties} /></div>}
    </article>
    }) : <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No calls are recorded in this lifecycle yet.</div>}</div>
    <ActivityTimeline activities={activities} readOnly={readOnly} />
  </div>
}
