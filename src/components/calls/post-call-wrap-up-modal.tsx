'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, CheckCircle2, LoaderCircle, RefreshCw, Send, X } from 'lucide-react'
import PendingActionsResolver, { type PendingAction } from '@/components/leads/pending-actions-resolver'
import { sendPropertiesToLead } from '@/modules/leads/actions'
import {
  getPostCallWrapUpDetailsAction,
  getWrapUpPendingActionsAction,
  getWrapUpPropertiesAction,
  scheduleInvalidNumberFollowupAction,
  savePostCallWrapUpAction,
  skipPostCallWrapUpAction,
  type PostCallWrapUp,
} from '@/modules/calls/wrap-up-actions'

type PropertyCard = {
  id: string
  title: string
  location: string
  price: number
  availability: string
  match_score?: number
  match_reason?: string
}
type PropertyLists = { topMatches: PropertyCard[]; otherProperties: PropertyCard[] }
type SaveMode = 'close' | 'stay' | 'navigate'

const STATUS_OPTIONS = [
  ['new', 'New'], ['contacted', 'Contacted'], ['interested', 'Interested'],
  ['site_visit_scheduled', 'Site Visit Scheduled'], ['site_visit_done', 'Site Visit Done'],
  ['negotiation', 'Negotiation'], ['converted', 'Converted'], ['lost', 'Lost'], ['junk', 'Junk'],
] as const

function readString(value: unknown, fallback = '') { return typeof value === 'string' ? value : fallback }
function readBudget(value: unknown, fallback: number | null) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return fallback
}
function prefillBudget(source: Record<string, unknown>, key: 'budget_min' | 'budget_max', fallback: number | null) {
  if (!Object.prototype.hasOwnProperty.call(source, key)) return fallback
  const value = source[key]
  if (value === null || value === '') return null
  return readBudget(value, null)
}
function numericInput(value: string) {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
function requirementsFrom(call: PostCallWrapUp | null): Record<string, unknown> {
  if (!call) return {}
  const insights = call.ai_insights || {}
  const aiRequirements = insights.requirements && typeof insights.requirements === 'object'
    ? insights.requirements as Record<string, unknown>
    : {}
  return call.requirements_override || aiRequirements
}
function normalizeForCompare(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (['budget_min', 'budget_max'].includes(key.toLowerCase())) {
      return trimmed === '' ? null : (Number.isFinite(Number(trimmed)) ? Number(trimmed) : trimmed)
    }
    return ['configuration', 'property_type', 'status', 'intent'].includes(key.toLowerCase()) ? trimmed.toLocaleLowerCase() : trimmed
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value === null || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.map(item => normalizeForCompare(item))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([childKey, childValue]) => [childKey, normalizeForCompare(childValue, childKey)]))
  }
  return value ?? null
}
function sameRequirements(a: Record<string, unknown>, b: Record<string, unknown>) {
  return JSON.stringify(normalizeForCompare(a)) === JSON.stringify(normalizeForCompare(b))
}
function toLocalDateTimeInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export default function PostCallWrapUpModal({ callId, onFinish }: { callId: string; onFinish: () => void }) {
  const router = useRouter()
  const [call, setCall] = useState<PostCallWrapUp | null>(null)
  const [loadError, setLoadError] = useState('')
  const [pendingActions, setPendingActions] = useState<PendingAction[]>([])
  const [pendingLoading, setPendingLoading] = useState(true)
  const [pendingError, setPendingError] = useState('')
  const [acknowledgedIds, setAcknowledgedIds] = useState<string[]>([])
  const [resolverOpenToken, setResolverOpenToken] = useState(0)
  const [saving, setSaving] = useState(false)
  const [refreshingMatches, setRefreshingMatches] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [configuration, setConfiguration] = useState('')
  const [location, setLocation] = useState('')
  const [budgetMin, setBudgetMin] = useState('')
  const [budgetMax, setBudgetMax] = useState('')
  const [leadStatus, setLeadStatus] = useState('new')
  const [retryDueAt, setRetryDueAt] = useState(() => toLocalDateTimeInput(new Date(Date.now() + 15 * 60 * 1000)))
  const [initialized, setInitialized] = useState(false)
  const [reviewInitialized, setReviewInitialized] = useState(false)
  const [finished, setFinished] = useState(false)
  const [propertyLists, setPropertyLists] = useState<PropertyLists>({ topMatches: [], otherProperties: [] })
  const [propertiesLoaded, setPropertiesLoaded] = useState(false)
  const [propertiesError, setPropertiesError] = useState('')
  const [selectedPropertyIds, setSelectedPropertyIds] = useState<string[]>([])
  const [highlightProperties, setHighlightProperties] = useState(false)
  const propertiesRef = useRef<HTMLElement>(null)
  const keepOpenAfterSave = useRef(false)
  const sourceRequirementsRef = useRef<Record<string, unknown>>({})

  const refreshPendingActions = useCallback(async () => {
    if (!call?.lead_id) return
    const result = await getWrapUpPendingActionsAction(call.lead_id)
    if (!result.success) {
      setPendingError(result.error)
      setPendingLoading(false)
      return
    }
    setPendingError('')
    setPendingActions(result.data as PendingAction[])
    setPendingLoading(false)
  }, [call?.lead_id])

  const currentRequirements = useMemo(() => ({
    ...requirementsFrom(call),
    configuration: configuration.trim() || null,
    location: location.trim() || null,
    budget_min: numericInput(budgetMin),
    budget_max: numericInput(budgetMax),
  }), [call, configuration, location, budgetMin, budgetMax])
  const approved = call?.ai_approved === true

  const loadMatches = useCallback(async (requirements: Record<string, unknown>, preserveSelection = false) => {
    if (!call) return false
    setRefreshingMatches(true)
    setPropertiesError('')
    const result = await getWrapUpPropertiesAction(call.id, requirements)
    setRefreshingMatches(false)
    setPropertiesLoaded(true)
    if (!result.success) {
      setPropertiesError(result.error)
      return false
    }
    const data = result.data as PropertyLists
    setPropertyLists(data)
    if (preserveSelection) {
      const ids = new Set([...data.topMatches, ...data.otherProperties].map(property => property.id))
      setSelectedPropertyIds(previous => previous.filter(id => ids.has(id)))
    }
    return true
  }, [call])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const result = await getPostCallWrapUpDetailsAction(callId)
      if (cancelled) return
      if (!result.success) {
        setLoadError(result.error)
        return
      }
      const detail = result.data as PostCallWrapUp & { pending?: boolean }
      if (!keepOpenAfterSave.current && (finished || detail.pending === false || (detail.wrap_up_status && detail.wrap_up_status !== 'pending'))) {
        onFinish()
        return
      }
      setLoadError('')
      setCall(detail)
      const lead = detail.lead
      if (!initialized && lead) {
        setName(lead.full_name || '')
        setPhone(lead.phone || '')
        setLeadStatus(lead.status || 'new')
        setInitialized(true)
      }
      const hasReviewSource = detail.ai_insights != null || detail.requirements_override != null || detail.ai_approved === true
      if (!reviewInitialized && lead && hasReviewSource) {
        const source = detail.requirements_override || requirementsFrom(detail)
        const initialConfiguration = readString(source.configuration, lead.interested_in || '')
        const initialLocation = readString(source.location)
        const initialBudgetMin = prefillBudget(source, 'budget_min', lead.budget_min)
        const initialBudgetMax = prefillBudget(source, 'budget_max', lead.budget_max)
        sourceRequirementsRef.current = {
          ...source,
          configuration: initialConfiguration.trim() || null,
          location: initialLocation.trim() || null,
          budget_min: initialBudgetMin,
          budget_max: initialBudgetMax,
        }
        setConfiguration(initialConfiguration)
        setLocation(initialLocation)
        setBudgetMin(String(initialBudgetMin ?? ''))
        setBudgetMax(String(initialBudgetMax ?? ''))
        setReviewInitialized(true)
      }
    }
    void load()
    const interval = setInterval(() => { void load() }, 5000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [callId, initialized, reviewInitialized, finished, onFinish])

  useEffect(() => {
    if (!call?.lead_id) return
    setPendingLoading(true)
    void refreshPendingActions()
  }, [call?.lead_id, refreshPendingActions])

  useEffect(() => {
    if (!call || propertiesLoaded || propertiesError) return
    const outcome = String(call.ai_insights?.outcome || '')
    if (['invalid_number', 'client_unreachable'].includes(outcome)) return
    if (call.ai_insights || call.requirements_override) void loadMatches(requirementsFrom(call))
  }, [call, propertiesLoaded, propertiesError, loadMatches])

  const insights = call?.ai_insights || null
  const invalidOutcome = String(insights?.outcome || '')
  const invalidClientCall = ['invalid_number', 'client_unreachable'].includes(invalidOutcome)
  const ainvoxReason = readString(insights?.ainvox_reason, readString(insights?.ainvox_status, 'Client leg could not connect.'))
  const blockedActions = pendingActions.filter(action => !acknowledgedIds.includes(action.id))
  const gateClear = !pendingLoading && !pendingError && blockedActions.length === 0
  const canApprove = !invalidClientCall && (approved || insights !== null)

  function snapshotRequirements() {
    return {
      ...requirementsFrom(call),
      configuration: configuration.trim() || null,
      location: location.trim() || null,
      budget_min: numericInput(budgetMin),
      budget_max: numericInput(budgetMax),
    }
  }

  async function saveReview(mode: SaveMode) {
    if (!call || !gateClear || saving || !canApprove) return false
    setSaving(true)
    setError('')
    const snapshot = snapshotRequirements()
    const changed = !sameRequirements(snapshot, sourceRequirementsRef.current)
    try {
      const result = await savePostCallWrapUpAction({
        callId,
        fullName: name,
        phone,
        requirements_override: snapshot,
        ai_approved: true,
        wrap_up_status: 'completed',
        leadStatus: approved ? call.lead?.status || leadStatus : leadStatus,
        acknowledgedActionIds: acknowledgedIds,
      })
      if (!result.success) {
        setError(result.error)
        void refreshPendingActions()
        return false
      }
      setCall(previous => previous ? {
        ...previous,
        ai_approved: true,
        wrap_up_status: 'completed',
        requirements_override: snapshot,
        lead: previous.lead ? {
          ...previous.lead,
          full_name: name.trim(),
          phone: phone.trim() || null,
          interested_in: readString(snapshot.configuration) || null,
          budget_min: typeof snapshot.budget_min === 'number' ? snapshot.budget_min : null,
          budget_max: typeof snapshot.budget_max === 'number' ? snapshot.budget_max : null,
          status: approved ? previous.lead.status : leadStatus,
        } : null,
      } : previous)
      sourceRequirementsRef.current = snapshot
      if (changed) await loadMatches(snapshot, true)
      if (mode === 'stay') {
        keepOpenAfterSave.current = true
        setNotice('Requirements saved and approved. Select properties to send.')
        return true
      }
      setFinished(true)
      onFinish()
      if (mode === 'navigate') router.push(`/leads/${result.data.leadId}`)
      return true
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save call wrap-up.')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function skip() {
    if (saving) return
    setSaving(true)
    setError('')
    const result = await skipPostCallWrapUpAction(callId)
    setSaving(false)
    if (!result.success) {
      if (/already|not.*pending|completed|skipped/i.test(result.error)) {
        setFinished(true)
        onFinish()
        return
      }
      setError(result.error)
      return
    }
    setFinished(true)
    onFinish()
  }

  async function scheduleInvalidRetry() {
    if (!call || !invalidClientCall || saving || !gateClear) return
    setSaving(true)
    setError('')
    try {
      const result = await scheduleInvalidNumberFollowupAction(callId, retryDueAt)
      if (!result.success) {
        setError(result.error)
        return
      }
      setFinished(true)
      onFinish()
      setNotice(result.message || 'Call Back follow-up scheduled.')
    } catch (scheduleError) {
      setError(scheduleError instanceof Error ? scheduleError.message : 'Could not schedule the callback.')
    } finally {
      setSaving(false)
    }
  }

  async function sendSelectedProperties() {
    if (!call || sending || saving || !gateClear) return
    if (!selectedPropertyIds.length) {
      setHighlightProperties(true)
      propertiesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      window.setTimeout(() => setHighlightProperties(false), 1400)
      return
    }
    setSending(true)
    setError('')
    keepOpenAfterSave.current = true
    const saved = await saveReview('stay')
    if (!saved) {
      keepOpenAfterSave.current = false
      setSending(false)
      return
    }
    const result = await sendPropertiesToLead(call.lead_id, selectedPropertyIds)
    setSending(false)
    if (!result.success) {
      setError(result.error)
      return
    }
    setSelectedPropertyIds([])
    setNotice(`${result.data.sharedCount} ${result.data.sharedCount === 1 ? 'property' : 'properties'} sent via WhatsApp.`)
  }

  const callBrief = {
    lastCallId: null,
    summary: readString(insights?.summary) || null,
    transcript: call?.transcript || null,
    requirements: call?.requirements_override || (insights?.requirements as Record<string, unknown> | undefined) || null,
  }

  function propertyCard(property: PropertyCard) {
    const checked = selectedPropertyIds.includes(property.id)
    return (
      <label key={property.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${checked ? 'border-blue-400 bg-blue-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
        <input type="checkbox" checked={checked} onChange={event => setSelectedPropertyIds(previous => event.target.checked ? [...previous, property.id] : previous.filter(id => id !== property.id))} className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900">{property.title}</span>
          <span className="mt-0.5 block text-xs text-slate-500">{property.location} · ₹{Number(property.price).toLocaleString('en-IN')}</span>
          <span className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-600">
            {property.match_score !== undefined && <span className="font-semibold text-blue-700">{property.match_score}% match</span>}
            <span>{property.availability}</span>
          </span>
        </span>
      </label>
    )
  }

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-6" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="wrap-up-title" className="flex max-h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">Post-call wrap-up</p>
            <h2 id="wrap-up-title" className="mt-1 text-lg font-semibold text-slate-900">{call?.lead?.full_name || 'Call details'}</h2>
            <p className="mt-1 text-xs text-slate-500">Review this call and complete any pending actions before submitting.</p>
          </div>
          <button type="button" disabled={saving || sending} onClick={() => void skip()} aria-label="Skip wrap-up" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="h-5 w-5" /></button>
        </header>

        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[1.15fr_.85fr] sm:p-5">
          <div className="space-y-4">
            {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{loadError}</p>}
            {invalidClientCall && <section className="rounded-xl border-2 border-rose-300 bg-rose-50 p-4" role="alert"><h3 className="text-sm font-bold text-rose-900">Call Not Connected — Invalid / Unreachable Client Number</h3><p className="mt-1 text-sm text-rose-800">Client number: {call?.lead?.phone || 'Unavailable'}</p><p className="mt-1 text-xs text-rose-700">Ainvox reason: {ainvoxReason}</p></section>}
            {invalidClientCall && <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">No conversation recorded (client leg failed).</p>}
            {!invalidClientCall && call?.recording_url && <section className="rounded-xl border border-slate-200 bg-slate-50 p-4"><h3 className="mb-2 text-sm font-semibold text-slate-800">Call recording</h3><audio controls preload="none" className="w-full"><source src={call.recording_url} />Your browser does not support audio playback.</audio></section>}

            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-slate-900">Lead details</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-600">Name<input value={name} onChange={event => setName(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900" /></label>
                <label className="text-xs font-medium text-slate-600">Phone<input type="tel" value={phone} onChange={event => setPhone(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900" /></label>
              </div>
            </section>

            {!invalidClientCall && <section className={`rounded-xl border p-4 ${approved ? 'border-emerald-200 bg-emerald-50/50' : 'border-amber-200 bg-white'}`}>
              <div className="flex items-start justify-between gap-3">
                <div><h3 className="text-sm font-semibold text-slate-900">{approved ? 'AI analysis approved' : 'AI analysis pending review'}</h3><p className="mt-1 text-xs text-slate-500">{approved ? 'Approved requirements are shown read-only.' : 'Verify the extracted requirements and lead status.'}</p></div>
                {approved && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
              </div>
              {!insights && !approved ? <p className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">AI analysis pending... This modal checks for results without starting another analysis.</p> : (
                <>
                  {insights && <div className="mt-3 rounded-lg bg-slate-50 p-3"><p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{readString(insights.summary, 'No summary provided.')}</p><div className="mt-2 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-blue-50 px-2.5 py-1 font-medium text-blue-700">Intent: {readString(insights.intent, 'Unknown')}</span>{(insights.lead_score as Record<string, unknown> | undefined)?.score !== undefined && <span className="rounded-full bg-white px-2.5 py-1 font-medium text-slate-700">Score: {String((insights.lead_score as Record<string, unknown>).score)}/100</span>}</div></div>}
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-medium text-slate-600">Configuration<input disabled={approved} value={configuration} onChange={event => setConfiguration(event.target.value)} placeholder="e.g. 3BHK" className="mt-1 block h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 disabled:bg-slate-100" /></label>
                    <label className="text-xs font-medium text-slate-600">Location<input disabled={approved} value={location} onChange={event => setLocation(event.target.value)} placeholder="Preferred location" className="mt-1 block h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 disabled:bg-slate-100" /></label>
                    <label className="text-xs font-medium text-slate-600">Budget Min<input disabled={approved} type="number" min="0" value={budgetMin} onChange={event => setBudgetMin(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 disabled:bg-slate-100" /></label>
                    <label className="text-xs font-medium text-slate-600">Budget Max<input disabled={approved} type="number" min="0" value={budgetMax} onChange={event => setBudgetMax(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 disabled:bg-slate-100" /></label>
                    <label className="text-xs font-medium text-slate-600 sm:col-span-2">Lead status after approval<select disabled={approved} value={leadStatus} onChange={event => setLeadStatus(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-100">{STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                  </div>
                </>
              )}
            </section>}

            {!invalidClientCall && <section ref={propertiesRef} className={`scroll-mt-5 rounded-xl border bg-white p-4 transition-shadow ${highlightProperties ? 'border-amber-400 shadow-lg ring-2 ring-amber-200' : 'border-slate-200'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-slate-900">Properties</h3><p className="mt-1 text-xs text-slate-500">Matches use the current form requirements.</p></div><button type="button" disabled={refreshingMatches || !call} onClick={() => void loadMatches(currentRequirements, true)} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${refreshingMatches ? 'animate-spin' : ''}`} />Refresh matches</button></div>
              {propertiesError && <p role="alert" className="mt-3 text-xs text-red-700">{propertiesError}</p>}
              {refreshingMatches && !propertyLists.topMatches.length && !propertyLists.otherProperties.length && <p className="mt-3 text-xs text-slate-500">Loading available properties…</p>}
              <div className="mt-4 space-y-4">
                <div><h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Top Matches</h4>{propertyLists.topMatches.length ? <div className="space-y-2">{propertyLists.topMatches.map(propertyCard)}</div> : <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">No properties currently match these requirements.</p>}</div>
                <div><h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Other Available Properties</h4>{propertyLists.otherProperties.length ? <div className="space-y-2">{propertyLists.otherProperties.map(propertyCard)}</div> : <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">No other available properties.</p>}</div>
              </div>
              <button type="button" disabled={sending || saving || !gateClear || !canApprove} onClick={() => void sendSelectedProperties()} className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"><Send className="h-4 w-4" />{sending ? 'Sending…' : 'Send Properties'}</button>
            </section>}
          </div>

          <aside className="space-y-4">
            {pendingActions.length > 0 && <div className={`rounded-xl border p-4 ${blockedActions.length ? 'border-amber-300 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}><p className={`flex items-start gap-2 text-sm font-medium ${blockedActions.length ? 'text-amber-950' : 'text-emerald-900'}`}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{blockedActions.length ? 'Pending actions need resolution before submitting.' : 'Pending actions are resolved or acknowledged.'}</p><button type="button" onClick={() => setResolverOpenToken(value => value + 1)} className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100">Resolve Pending Actions</button></div>}
            {pendingError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{pendingError} Wrap-up remains blocked until pending actions can be verified.</p>}
            {pendingLoading && <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">Checking pending actions…</p>}
            {!pendingActions.length && !pendingLoading && <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800"><CheckCircle2 className="mr-1 inline h-4 w-4" />No pending actions for this lead.</p>}
            {!invalidClientCall && <div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-semibold text-slate-900">Transcript</h3><p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-slate-600">{call?.transcript || 'No transcript available.'}</p></div>}
            {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          </aside>
        </div>

        {call?.lead && <PendingActionsResolver leadId={call.lead.id} leadStatus={call.lead.status} actions={pendingActions} callBrief={callBrief} openToken={resolverOpenToken} hideBanner onContinue={ids => { setAcknowledgedIds(ids); void refreshPendingActions() }} onClose={() => { void refreshPendingActions() }}><span className="hidden" /></PendingActionsResolver>}

        <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
          <button type="button" disabled={saving || sending} onClick={() => void skip()} className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Close (Skip)</button>
          {invalidClientCall ? <>
            <label className="text-xs font-medium text-slate-600">Try again at<input type="datetime-local" value={retryDueAt} min={toLocalDateTimeInput(new Date())} onChange={event => setRetryDueAt(event.target.value)} className="mt-1 block h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900" /></label>
            <button type="button" disabled={saving || sending || !gateClear} onClick={() => void scheduleInvalidRetry()} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Schedule Follow-up (Try Again)</button>
          </> : <>
            <button type="button" disabled={saving || sending || !gateClear || !canApprove} onClick={() => void saveReview('navigate')} className="h-10 rounded-lg border border-blue-200 bg-blue-50 px-4 text-sm font-semibold text-blue-800 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50">Schedule Follow-up</button>
            <button type="button" disabled={saving || sending || !gateClear || !canApprove} onClick={() => void saveReview('close')} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}{approved ? 'Close Wrap-Up' : 'Save & Close'}</button>
          </>}
        </footer>
      </section>
    </div>
  )
}
