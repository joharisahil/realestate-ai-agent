import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import {
  AlertCircle, ArrowLeft, Building2, CalendarDays, Check, CheckCheck,
  CircleX, Clock, FileText, Home, Mail, MapPin, MessageCircle,
  MessageSquare, Phone, RefreshCw, Send, Sparkles, Target, UserRound,
} from 'lucide-react'
import { StatusBadge, PriorityBadge, SourceBadge } from '@/components/leads/lead-badges'
import LeadStatusUpdater from '@/components/leads/lead-status-updater'
import LeadNoteForm from '@/components/leads/lead-note-form'
import LeadFollowups from '@/components/leads/lead-followups'
import LeadAiTabs from '@/components/leads/lead-ai-tabs'
import AiAnalysisReview from '@/components/leads/ai-analysis-review'
import AiReferralCard from '@/components/leads/ai-referral-card'
import MatchingPropertiesSelector from '@/components/leads/matching-properties-selector'
import LeadFollowupScheduler from '@/components/leads/lead-followup-scheduler'
import { findMatchingProperties, type MatchedProperty } from '@/services/ai/matching.service'
import type { CallAnalysis } from '@/services/ai/analysis.service'
import { getFollowUpsForLead } from '@/modules/followups/queries'
import { formatCurrency, formatRelative, getInitials } from '@/lib/utils'

interface LeadDetailPageProps {
  params: Promise<{ id: string }>
}

type LeadRow = {
  id: string
  organization_id: string
  full_name: string
  phone: string | null
  email: string | null
  alternate_phone: string | null
  source: string
  status: string
  priority: string
  interested_in: string | null
  budget_min: number | null
  budget_max: number | null
  location_preference: string | null
  notes: string | null
  created_at: string
  assigned_to: string | null
  profiles: { id: string; full_name: string; email?: string; avatar_url?: string | null; phone?: string } | null
}

type ActivityRow = {
  id: string
  type: string
  title: string
  body: string | null
  created_at: string
  call_duration: number | null
  call_status: string | null
  metadata: Record<string, unknown> | null
  profiles: { full_name: string; avatar_url?: string | null } | null
}

type CallAiRow = {
  id: string
  created_at: string
  transcript: string | null
  ai_insights: CallAnalysis | null
  ai_approved: boolean
  requirements_override: Record<string, unknown> | null
  recording_url: string | null
  referral: { name: string | null; relation: string | null; requirements: string | null; phone?: string | null } | null
}

type PropertyShareRow = {
  id: string
  property_id: string
  message_id: string | null
  status: 'sent' | 'delivered' | 'read' | 'failed'
  created_at: string
}

type PropertyViewRow = { id: string; property_id: string; viewed_at: string }

function CardTitle({ icon: Icon, children }: { icon: typeof Sparkles; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
      <Icon className="h-4 w-4 text-blue-600" aria-hidden="true" />
      {children}
    </h2>
  )
}

function inquiryOrdinal(value: number) {
  const remainder100 = value % 100
  const suffix = remainder100 >= 11 && remainder100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[value % 10] || 'th'
  return `${value}${suffix}`
}

function AiLoadingSkeleton() {
  return (
    <div className="mt-4 space-y-3" aria-label="AI analysis is processing" role="status">
      <span className="sr-only">AI analysis is processing</span>
      <div className="h-3 w-11/12 animate-pulse rounded bg-slate-200" />
      <div className="h-3 w-4/5 animate-pulse rounded bg-slate-200" />
      <div className="h-3 w-2/3 animate-pulse rounded bg-slate-200" />
      <div className="flex gap-2 pt-2">
        <div className="h-7 w-20 animate-pulse rounded-full bg-slate-100" />
        <div className="h-7 w-24 animate-pulse rounded-full bg-slate-100" />
      </div>
    </div>
  )
}

const TIMELINE_ICONS: Record<string, typeof FileText> = {
  note: FileText,
  call: Phone,
  whatsapp: MessageCircle,
  email: Mail,
  site_visit: Home,
  status_change: RefreshCw,
  assignment: UserRound,
  follow_up_set: CalendarDays,
}

export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: lead } = await supabase
    .from('leads')
    .select('*, profiles:assigned_to ( id, full_name, email, avatar_url, phone )')
    .eq('id', id)
    .single() as { data: LeadRow | null }

  if (!lead) notFound()

  const [activitiesResult, followups, latestCallResult, sharesResult, visitPropertiesResult, returningActivitiesResult, propertyViewsResult] = await Promise.all([
    supabase
      .from('lead_activities')
      .select('id, type, title, body, created_at, call_duration, call_status, metadata, profiles:performed_by ( full_name, avatar_url )')
      .eq('lead_id', id)
      .order('created_at', { ascending: false })
      .limit(30),
    getFollowUpsForLead(id),
    supabase
      .from('calls')
      .select('id, created_at, transcript, ai_insights, ai_approved, requirements_override, recording_url, referral')
      .eq('lead_id', id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('property_shares')
      .select('id, property_id, message_id, status, created_at')
      .eq('lead_id', id)
      .eq('organization_id', lead.organization_id)
      .order('created_at', { ascending: false }),
    supabase
      .from('properties')
      .select('id, title, location')
      .eq('organization_id', lead.organization_id)
      .eq('availability', 'available')
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('lead_activities')
      .select('created_at', { count: 'exact' })
      .eq('lead_id', id)
      .eq('organization_id', lead.organization_id)
      .eq('title', 'Returning Customer')
      .order('created_at', { ascending: false })
      .limit(1),
    supabase
      .from('property_views')
      .select('id, property_id, viewed_at')
      .eq('lead_id', id)
      .eq('organization_id', lead.organization_id)
      .order('viewed_at', { ascending: false }),
  ])

  const activities = activitiesResult.data as ActivityRow[] | null
  const latestCall = latestCallResult.data as CallAiRow | null
  const propertyShares = (sharesResult.data ?? []) as PropertyShareRow[]
  const propertyViews = (propertyViewsResult.data ?? []) as PropertyViewRow[]
  const visitProperties = (visitPropertiesResult.data ?? []) as Array<{ id: string; title: string; location: string }>
  const returningInquiryCount = returningActivitiesResult.count ?? 0
  const latestInquiryAt = returningActivitiesResult.data?.[0]?.created_at ?? null
  const analysis = latestCall?.ai_insights ?? null
  const reviewRequirements = (latestCall?.requirements_override ?? analysis?.requirements ?? {}) as CallAnalysis['requirements']
  const displayAnalysis = analysis ? { ...analysis, requirements: reviewRequirements } : null
  const agent = lead.profiles
  let currentMatches: MatchedProperty[] = []
  try {
    currentMatches = await findMatchingProperties(reviewRequirements, lead.organization_id)
  } catch (error) {
    console.error('Unable to load matching properties for lead detail:', error)
  }

  const sharedPropertyIds = Array.from(new Set(propertyShares.map(share => share.property_id)))
  const { data: sharedProperties } = sharedPropertyIds.length
    ? await supabase.from('properties')
      .select('id, title, location, address, type, price, bedrooms, bathrooms, furnishing, availability, amenities, description, created_at')
      .eq('organization_id', lead.organization_id)
      .in('id', sharedPropertyIds) as { data: Array<Omit<MatchedProperty, 'match_score' | 'match_reason' | 'was_sent' | 'sent_at'>> | null }
    : { data: [] as Array<Omit<MatchedProperty, 'match_score' | 'match_reason' | 'was_sent' | 'sent_at'>> }
  const sharedPropertyById = new Map((sharedProperties ?? []).map(property => [property.id, property]))
  const sentAtByPropertyId = new Map<string, string>()
  for (const share of propertyShares) {
    if (!sentAtByPropertyId.has(share.property_id)) sentAtByPropertyId.set(share.property_id, share.created_at)
  }
  const viewCountByPropertyId = new Map<string, number>()
  for (const view of propertyViews) viewCountByPropertyId.set(view.property_id, (viewCountByPropertyId.get(view.property_id) ?? 0) + 1)
  const matchingPropertiesById = new Map<string, MatchedProperty>(
    currentMatches.map(property => [property.id, {
      ...property,
      was_sent: sentAtByPropertyId.has(property.id),
      sent_at: sentAtByPropertyId.get(property.id) ?? null,
      view_count: viewCountByPropertyId.get(property.id) ?? 0,
    }])
  )
  for (const [propertyId, property] of sharedPropertyById) {
    if (!matchingPropertiesById.has(propertyId)) {
      matchingPropertiesById.set(propertyId, {
        ...property,
        match_score: 0,
        match_reason: 'Previously shared with this lead.',
        was_sent: true,
        sent_at: sentAtByPropertyId.get(propertyId) ?? null,
        view_count: viewCountByPropertyId.get(propertyId) ?? 0,
      })
    }
  }
  const matchingProperties = Array.from(matchingPropertiesById.values())
  const propertyById = new Map(matchingProperties.map(property => [property.id, property]))
  const timelineActivities: ActivityRow[] = [
    ...(activities ?? []).filter(activity => activity.metadata?.property_view !== true),
    ...propertyViews.map(view => {
      const propertyTitle = propertyById.get(view.property_id)?.title ?? 'shared property'
      return {
        id: `property-view-${view.id}`,
        type: 'note',
        title: `Property viewed by client: ${propertyTitle}`,
        body: 'The client opened the trackable property page.',
        created_at: view.viewed_at,
        call_duration: null,
        call_status: null,
        metadata: { property_id: view.property_id, property_view: true },
        profiles: null,
      }
    }),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  const score = analysis?.lead_score.score ?? null
  const scoreColor = analysis?.lead_score.category === 'Hot'
    ? '#ef4444'
    : analysis?.lead_score.category === 'Warm' ? '#f59e0b' : '#22c55e'
  const scoreDegrees = score === null ? 0 : score * 3.6
  const isAiProcessing = Boolean(latestCall?.recording_url && !analysis)

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 pb-8">
      <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-start gap-3">
          <Link href="/leads" aria-label="Back to leads" className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-900">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-semibold text-slate-900 sm:text-2xl">{lead.full_name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
              {lead.phone && <a href={`tel:${lead.phone}`} className="inline-flex items-center gap-1.5 hover:text-blue-700"><Phone className="h-3.5 w-3.5" />{lead.phone}</a>}
              {lead.email && <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 hover:text-blue-700"><Mail className="h-3.5 w-3.5" />{lead.email}</a>}
              <SourceBadge source={lead.source} />
              <span className="text-xs">First inquiry {new Date(lead.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}</span>
              {returningInquiryCount > 0 && latestInquiryAt && <span className="text-xs">Latest inquiry {new Date(latestInquiryAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}</span>}
              {returningInquiryCount > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Returning Customer ({inquiryOrdinal(returningInquiryCount + 1)} Inquiry)</span>}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge status={lead.status as never} />
              <PriorityBadge priority={lead.priority as never} />
              <LeadStatusUpdater leadId={lead.id} currentStatus={lead.status} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:flex sm:shrink-0 sm:items-center">
          <a href={lead.phone ? `tel:${lead.phone}` : undefined} aria-disabled={!lead.phone} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-700 aria-disabled:pointer-events-none aria-disabled:opacity-50">
            <Phone className="h-4 w-4" />Call
          </a>
          <a href={lead.phone ? `https://wa.me/${lead.phone.replace(/\D/g, '')}` : undefined} target="_blank" rel="noreferrer" aria-disabled={!lead.phone} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 aria-disabled:pointer-events-none aria-disabled:opacity-50">
            <MessageCircle className="h-4 w-4" />WhatsApp
          </a>
          <a href="#follow-ups" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50">
            <CalendarDays className="h-4 w-4" />Follow-up
          </a>
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-5 lg:col-span-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <CardTitle icon={Sparkles}>AI Call Summary</CardTitle>
              {analysis && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium capitalize text-blue-700">{analysis.intent} intent</span>}
            </div>
            {analysis ? (
              <>
                <p className="mt-3 text-sm leading-6 text-slate-700">{analysis.summary}</p>
                <div className="mt-4">
                  <p className="mb-2 text-xs font-semibold text-slate-500">Objections</p>
                  {analysis.objections.length ? (
                    <div className="flex flex-wrap gap-2">
                      {analysis.objections.map((objection, index) => <span key={`${objection}-${index}`} className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">{objection}</span>)}
                    </div>
                  ) : <p className="text-sm text-slate-500">No objections identified.</p>}
                </div>
              </>
            ) : isAiProcessing ? <AiLoadingSkeleton /> : (
              <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><AlertCircle className="h-4 w-4" />AI analysis is not available yet.</p>
            )}
            {latestCall && !latestCall.ai_approved && (
              analysis ? (
                <AiAnalysisReview callId={latestCall.id} leadStatus={lead.status} requirements={reviewRequirements} />
              ) : (
                <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4" role="status">
                  <h3 className="text-sm font-semibold text-amber-950">AI analysis pending review</h3>
                  <p className="mt-1 text-xs text-amber-900">Please verify requirements and approve after AI processing completes.</p>
                </div>
              )
            )}
            {latestCall?.referral && <AiReferralCard callId={latestCall.id} referral={latestCall.referral} />}
          </section>

          <LeadAiTabs analysis={displayAnalysis} transcript={latestCall?.transcript ?? null} />

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={Target}>Customer Requirements</CardTitle>
            {analysis ? (
              <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">
                {[
                  ['Property type', reviewRequirements.property_type],
                  ['Configuration', reviewRequirements.configuration],
                  ['Budget range', reviewRequirements.budget_min != null || reviewRequirements.budget_max != null
                    ? `${reviewRequirements.budget_min != null ? formatCurrency(reviewRequirements.budget_min) : 'No minimum'} – ${reviewRequirements.budget_max != null ? formatCurrency(reviewRequirements.budget_max) : 'No maximum'}`
                    : null],
                  ['Location', reviewRequirements.location],
                  ['Timeline', reviewRequirements.timeline],
                  ['Financing needed', reviewRequirements.financing_needed == null ? null : reviewRequirements.financing_needed ? 'Yes' : 'No'],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-slate-500">{label}</dt>
                    <dd className="mt-1 text-sm font-medium text-slate-800">{value || 'Not specified'}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-3 text-sm text-slate-500">Customer requirements will appear when call analysis is available.</p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="matching-properties-heading">
            <div className="mb-4 flex items-center justify-between gap-3">
              <CardTitle icon={Building2}>Matching Properties</CardTitle>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{matchingProperties.length} available</span>
            </div>
            <MatchingPropertiesSelector leadId={lead.id} properties={matchingProperties} />
          </section>

          {latestCall?.ai_approved && <LeadFollowupScheduler leadId={lead.id} currentStatus={lead.status} properties={visitProperties} />}

          <div id="follow-ups" className="scroll-mt-6">
            <LeadFollowups leadId={lead.id} followups={followups} properties={visitProperties} />
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={MessageSquare}>Add Note</CardTitle>
            <div className="mt-4"><LeadNoteForm leadId={lead.id} /></div>
          </section>
        </div>

        <aside className="min-w-0 space-y-5 lg:col-span-1">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={Target}>Lead Score</CardTitle>
            {analysis ? (
              <div className="mt-5 flex items-center gap-4">
                <div className="grid h-24 w-24 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${scoreColor} ${scoreDegrees}deg, #e2e8f0 ${scoreDegrees}deg)` }}>
                  <div className="grid h-[76px] w-[76px] place-items-center rounded-full bg-white">
                    <div className="text-center"><p className="text-2xl font-bold text-slate-900">{score}</p><p className="text-[10px] text-slate-500">out of 100</p></div>
                  </div>
                </div>
                <div>
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${analysis.lead_score.category === 'Hot' ? 'bg-rose-50 text-rose-700' : analysis.lead_score.category === 'Warm' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>{analysis.lead_score.category}</span>
                  <p className="mt-2 text-xs leading-5 text-slate-500">{analysis.lead_score.reason}</p>
                </div>
              </div>
            ) : isAiProcessing ? (
              <div className="mt-5 flex items-center gap-4 animate-pulse"><div className="h-24 w-24 rounded-full bg-slate-200" /><div className="flex-1 space-y-2"><div className="h-5 w-16 rounded-full bg-slate-200" /><div className="h-3 w-full rounded bg-slate-100" /></div></div>
            ) : <p className="mt-3 text-sm text-slate-500">No AI score available.</p>}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <CardTitle icon={Phone}>Call Recording</CardTitle>
            {latestCall?.recording_url ? (
              <audio controls preload="none" className="mt-4 h-10 w-full" src={latestCall.recording_url}>Your browser does not support audio playback.</audio>
            ) : <p className="mt-3 text-sm text-slate-500">No call recording available.</p>}
            {latestCall && <p className="mt-2 text-xs text-slate-400">Call from {formatRelative(latestCall.created_at)}</p>}
          </section>

          {agent && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <CardTitle icon={UserRound}>Assigned Agent</CardTitle>
              <div className="mt-4 flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700">{getInitials(agent.full_name)}</div>
                <div className="min-w-0"><p className="truncate text-sm font-medium text-slate-900">{agent.full_name}</p>{agent.phone && <p className="text-xs text-slate-500">{agent.phone}</p>}</div>
              </div>
            </section>
          )}

          {(lead.interested_in || lead.budget_min != null || lead.budget_max != null || lead.location_preference) && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <CardTitle icon={Home}>Existing Preferences</CardTitle>
              <div className="mt-3 space-y-2 text-sm text-slate-700">
                {lead.interested_in && <p>{lead.interested_in}</p>}
                {(lead.budget_min != null || lead.budget_max != null) && <p>{lead.budget_min != null ? formatCurrency(lead.budget_min) : 'No minimum'} – {lead.budget_max != null ? formatCurrency(lead.budget_max) : 'No maximum'}</p>}
                {lead.location_preference && <p className="flex items-center gap-1.5 text-slate-600"><MapPin className="h-3.5 w-3.5" />{lead.location_preference}</p>}
              </div>
            </section>
          )}

          {lead.notes && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <CardTitle icon={FileText}>Initial Notes</CardTitle>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{lead.notes}</p>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-2">
              <CardTitle icon={Send}>Shared Properties</CardTitle>
              <span className="text-xs text-slate-400">{propertyShares.length} sent</span>
            </div>
            {propertyShares.length ? (
              <ul className="space-y-3">
                {propertyShares.map(share => {
                  const property = sharedPropertyById.get(share.property_id)
                  const StatusIcon = share.status === 'read' ? CheckCheck : share.status === 'failed' ? CircleX : share.status === 'sent' ? Check : CheckCheck
                  const statusColor = share.status === 'read' ? 'text-blue-600' : share.status === 'failed' ? 'text-rose-600' : share.status === 'delivered' ? 'text-slate-500' : 'text-slate-400'
                  return (
                    <li key={share.id} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                      <div className={`mt-0.5 ${statusColor}`} aria-label={`Message ${share.status}`} title={`Message ${share.status}`}>
                        {share.status === 'sent' ? <Clock className="h-4 w-4" /> : <StatusIcon className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">{property?.title ?? 'Property listing'}</p>
                        {property && <p className="mt-0.5 truncate text-xs text-slate-500">{property.location} · {formatCurrency(property.price)}</p>}
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className={`text-xs font-medium capitalize ${statusColor}`}>{share.status}</span>
                          <time className="text-[10px] text-slate-400">{formatRelative(share.created_at)}</time>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : <p className="text-sm text-slate-500">No properties have been shared on WhatsApp yet.</p>}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-2">
              <CardTitle icon={Clock}>Activity Timeline</CardTitle>
              <span className="text-xs text-slate-400">Latest {timelineActivities.length}</span>
            </div>
            {timelineActivities.length ? (
              <ol className="space-y-4">
                {timelineActivities.map(activity => {
                  const TimelineIcon = TIMELINE_ICONS[activity.type] ?? FileText
                  const isCallFailure = activity.type === 'call' && activity.title.startsWith('Call Failed:')
                  return (
                    <li key={activity.id} className="relative flex gap-3">
                      <div className={`relative z-10 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${isCallFailure ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500'}`}>
                        {isCallFailure ? <AlertCircle className="h-4 w-4" /> : <TimelineIcon className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className={`text-sm font-medium ${isCallFailure ? 'text-rose-800' : 'text-slate-900'}`}>{activity.title}</p>
                          {isCallFailure && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700">Action required</span>}
                        </div>
                        {activity.body && <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-600">{activity.body}</p>}
                        {activity.type === 'call' && typeof activity.metadata?.recording_url === 'string' && (
                          <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                            <p className="mb-1.5 text-[11px] font-medium text-slate-600">Call recording</p>
                            <audio controls preload="none" className="h-9 w-full" src={activity.metadata.recording_url}>Your browser does not support audio playback.</audio>
                          </div>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                          {activity.profiles?.full_name && <span>{activity.profiles.full_name}</span>}
                          <time dateTime={activity.created_at} title={formatRelative(activity.created_at)}>{new Date(activity.created_at).toLocaleString()}</time>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ol>
            ) : <p className="text-sm text-slate-500">No activity recorded yet.</p>}
          </section>
        </aside>
      </div>
    </div>
  )
}
