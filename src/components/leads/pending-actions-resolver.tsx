'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { BellRing, Bot, CalendarClock, Check, ClipboardCheck, ListTodo, LoaderCircle, PhoneCall, RefreshCw, X } from 'lucide-react'
import { resolvePendingAction, type PendingActionKind, type PendingActionOperation } from '@/modules/leads/pending-actions'

export type PendingAction = {
  id: string
  actionType: PendingActionKind
  pendingActionType: 'call' | 'whatsapp' | 'site_visit' | 'reminder'
  title: string
  notes?: string | null
  dueAt: string | null
  relatedFollowupId: string | null
  status: string
  aiSuggestedAction?: Suggestion['action'] | null
  aiSuggestionReason?: string | null
  aiSuggestionHash?: string | null
}

type CallBrief = { lastCallId: string | null; summary: string | null; transcript: string | null; requirements: Record<string, unknown> | null }
type Suggestion = { action: 'remove' | 'modify' | 'reschedule' | 'keep'; reason: string; suggestedDate?: string | null; suggestedMessage?: string | null }
type SuggestionState = { loading: boolean; data?: Suggestion; error?: string }
type ResolverContextValue = { guard: (action: () => void | Promise<void>) => void }
const ResolverContext = createContext<ResolverContextValue | null>(null)

export function usePendingActionsGuard() {
  return useContext(ResolverContext)?.guard ?? ((action: () => void | Promise<void>) => { void action() })
}

export function GuardedWhatsAppButton({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  const guard = usePendingActionsGuard()
  return <button type="button" onClick={() => guard(() => window.location.assign(href))} className={className}>{children}</button>
}

function toLocalDateTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

function readableValue(value: unknown) {
  if (value === null || value === undefined || value === '') return 'Not specified'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}

function isOutsideBusinessHours(value: string | null) {
  if (!value) return false
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return false
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  const partValue = (type: string) => Number(parts.find(part => part.type === type)?.value)
  const minute = partValue('hour') * 60 + partValue('minute')
  return minute < 9 * 60 || minute >= 18 * 60
}

export default function PendingActionsResolver({
  leadId,
  leadStatus,
  actions,
  callBrief,
  children,
  openToken,
  hideBanner = false,
  onContinue,
  onClose,
}: {
  leadId: string
  leadStatus: string
  actions: PendingAction[]
  callBrief: CallBrief
  children: ReactNode
  openToken?: number
  hideBanner?: boolean
  onContinue?: (acknowledgedIds: string[]) => void
  onClose?: () => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState(actions)
  const [acknowledged, setAcknowledged] = useState<string[]>([])
  const [rescheduleId, setRescheduleId] = useState<string | null>(null)
  const [rescheduleAt, setRescheduleAt] = useState('')
  const [busyOperations, setBusyOperations] = useState<Record<string, PendingActionOperation>>({})
  const [error, setError] = useState('')
  const [suggestions, setSuggestions] = useState<Record<string, SuggestionState>>({})
  const nextAction = useRef<(() => void | Promise<void>) | null>(null)
  const requestedSuggestions = useRef(new Set<string>())
  const itemsRef = useRef(items)
  itemsRef.current = items
  const unresolved = useMemo(() => items.filter(item =>
    !acknowledged.includes(item.id) && !['completed', 'cancelled', 'failed'].includes(item.status)
  ), [items, acknowledged])

  useEffect(() => {
    setItems(actions)
    setAcknowledged([])
    setSuggestions(Object.fromEntries(actions.flatMap(action =>
      action.aiSuggestionHash && action.aiSuggestedAction && action.aiSuggestionReason
        ? [[action.id, { loading: false, data: { action: action.aiSuggestedAction, reason: action.aiSuggestionReason } }]]
        : []
    )))
  }, [actions])

  useEffect(() => {
    if (openToken === undefined || openToken === 0) return
    setError('')
    setOpen(true)
  }, [openToken])

  function openResolver() {
    setError('')
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const pending = itemsRef.current.filter(item => {
      const requestKey = `${item.id}:${callBrief.lastCallId || 'no-call'}`
      return item.actionType === 'followup' && !item.aiSuggestionHash && Boolean(callBrief.lastCallId) &&
        !requestedSuggestions.current.has(requestKey) && !['completed', 'cancelled', 'failed'].includes(item.status)
    })
    if (!pending.length) return

    for (const action of pending) requestedSuggestions.current.add(`${action.id}:${callBrief.lastCallId}`)
    setSuggestions(current => ({
      ...current,
      ...Object.fromEntries(pending.map(action => [action.id, { loading: true }])),
    }))

    void Promise.all(pending.map(async action => {
      try {
        const response = await fetch('/api/ai/suggest-followup-action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            followupId: action.id,
            lastCallId: callBrief.lastCallId,
          }),
        })
        if (!response.ok) throw new Error('Suggestion request failed')
        const data = await response.json() as Suggestion & { hash?: string }
        return [action.id, { loading: false, data }] as const
      } catch {
        return [action.id, { loading: false, error: 'AI suggestion unavailable. Please resolve manually.' }] as const
      }
    })).then(results => {
      if (!cancelled) {
        setSuggestions(current => ({ ...current, ...Object.fromEntries(results) }))
        const resultById = new Map(results.map(([id, state]) => [id, state] as const))
        setItems(current => current.map(item => {
          const resultState = resultById.get(item.id)
          const suggestion = resultState && 'data' in resultState
            ? resultState.data as Suggestion & { hash?: string }
            : undefined
          return suggestion ? {
            ...item,
            aiSuggestedAction: suggestion.action,
            aiSuggestionReason: suggestion.reason,
            aiSuggestionHash: suggestion.hash || item.aiSuggestionHash,
          } : item
        }))
      }
    })

    return () => { cancelled = true }
  }, [open, leadId, callBrief.lastCallId, items])

  async function refreshSuggestion(action: PendingAction) {
    if (!callBrief.lastCallId || action.actionType !== 'followup') return
    setSuggestions(current => ({ ...current, [action.id]: { loading: true } }))
    try {
      const response = await fetch('/api/ai/suggest-followup-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followupId: action.id, lastCallId: callBrief.lastCallId, force: true }),
      })
      if (!response.ok) throw new Error('Suggestion request failed')
      const data = await response.json() as Suggestion & { hash?: string }
      setSuggestions(current => ({ ...current, [action.id]: { loading: false, data } }))
      setItems(current => current.map(item => item.id === action.id ? {
        ...item,
        aiSuggestedAction: data.action,
        aiSuggestionReason: data.reason,
        aiSuggestionHash: data.hash || item.aiSuggestionHash,
      } : item))
    } catch {
      setSuggestions(current => ({ ...current, [action.id]: { loading: false, error: 'AI suggestion unavailable. Please resolve manually.' } }))
    }
  }

  function guard(action: () => void | Promise<void>) {
    if (unresolved.length) {
      nextAction.current = action
      openResolver()
      return
    }
    void action()
  }

  async function resolve(action: PendingAction, operation: PendingActionOperation, dueAt?: string) {
    if (operation === 'reschedule' && !dueAt) return
    setBusyOperations(current => ({ ...current, [action.id]: operation }))
    setError('')
    try {
      const result = await resolvePendingAction({ leadId, actionId: action.id, actionType: action.actionType, operation, dueAt })
      if (!result.success) {
        setError(result.error || 'Could not update the pending action.')
        return
      }

      if (operation === 'reschedule') {
        setItems(current => current.map(item => item.id === action.id ? { ...item, dueAt: dueAt || item.dueAt } : item))
        setAcknowledged(current => current.includes(action.id) ? current : [...current, action.id])
      } else {
        const resolvedKeys = new Set((result.resolvedActions || [{ id: action.id, actionType: action.actionType }])
          .map(item => `${item.actionType}:${item.id}`))
        setItems(current => current.filter(item => !resolvedKeys.has(`${item.actionType}:${item.id}`)))
        setAcknowledged(current => current.filter(id => id !== action.id))
      }
      setRescheduleId(null)
      if (operation !== 'cancel') router.refresh()
    } catch (resolveError) {
      setError(resolveError instanceof Error ? resolveError.message : 'Could not update the pending action.')
    } finally {
      setBusyOperations(current => {
        const next = { ...current }
        delete next[action.id]
        return next
      })
    }
  }

  function acknowledge(action: PendingAction) {
    setAcknowledged(current => current.includes(action.id) ? current : [...current, action.id])
  }

  function acceptSuggestion(action: PendingAction, suggestion: Suggestion) {
    if (suggestion.action === 'remove') {
      void resolve(action, 'cancel')
      return
    }
    if (suggestion.action === 'keep') {
      acknowledge(action)
      return
    }
    setRescheduleId(action.id)
    setRescheduleAt(toLocalDateTime(suggestion.suggestedDate || action.dueAt))
  }

  function proceed() {
    if (unresolved.length) return
    setOpen(false)
    onContinue?.(acknowledged)
    router.refresh()
    const action = nextAction.current
    nextAction.current = null
    if (action) void action()
  }

  return <ResolverContext.Provider value={{ guard }}>
    <div>
      {!hideBanner && actions.length > 0 && <div className="mb-5 flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-sm font-medium"><BellRing className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />You have {actions.length} pending {actions.length === 1 ? 'action' : 'actions'} for this client.</p>
        <button type="button" onClick={openResolver} className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-700 px-3 text-sm font-semibold text-white hover:bg-amber-800">Resolve Now</button>
      </div>}
      {children}
    </div>

    {open && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-6" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="pending-actions-title" className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="pending-actions-title" className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <ClipboardCheck className="h-5 w-5 text-amber-600" />
              Pending Actions Resolver
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Resolve or acknowledge each action before continuing.
            </p>
          </div>

          <button
            type="button"
            onClick={() => { setOpen(false); onClose?.() }}
            aria-label="Close pending actions"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[1.1fr_.9fr]">
          <div className="space-y-3 border-b border-slate-200 p-4 sm:p-5 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-900">Pending items</h3><span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{unresolved.length} remaining</span></div>
            {['lost', 'junk'].includes(leadStatus) && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">⚠️ This lead is marked {leadStatus}. Are you sure you want to keep this follow-up?</p>}
            {!items.length && <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">No pending actions.</p>}
            {items.map(action => {
              const acknowledgedItem = acknowledged.includes(action.id)
              const resolvedItem = ['completed', 'cancelled', 'failed'].includes(action.status)
              const busyOperation = busyOperations[action.id]
              const isBusy = Boolean(busyOperation)
              const Icon = action.actionType === 'queue' ? PhoneCall : ListTodo
              return <article key={`${action.actionType}:${action.id}`} className={`rounded-xl border p-3 ${acknowledgedItem || resolvedItem ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white'}`}>
                <div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><Icon className="h-4 w-4" /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-semibold text-slate-900">{action.title}</h4>{acknowledgedItem && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">Acknowledged</span>}{resolvedItem && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-emerald-800">{action.status}</span>}</div><p className="mt-1 text-xs capitalize text-slate-500">{action.actionType === 'queue' ? 'Call Queue' : 'Follow-up'}{action.dueAt ? ` · ${new Date(action.dueAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}` : ''}</p>
                  {action.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{action.notes}</p>}
                  {isOutsideBusinessHours(action.dueAt) && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">⚠️ This action is scheduled outside business hours (9 AM - 6 PM). <button type="button" onClick={() => { setRescheduleId(action.id); setRescheduleAt(toLocalDateTime(action.dueAt)) }} className="font-semibold underline">Reschedule?</button></p>}
                  <div className="mt-3 rounded-lg border border-violet-100 bg-violet-50/70 p-3">
                    <p className="flex items-start gap-2 text-xs leading-5 text-violet-950"><Bot className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" /><span><span className="font-semibold">AI Suggestion: </span>{suggestions[action.id]?.loading ? 'Reviewing the last call…' : suggestions[action.id]?.data?.reason || suggestions[action.id]?.error || 'AI suggestion unavailable. Please resolve manually.'}{suggestions[action.id]?.data?.suggestedMessage ? <span className="mt-1 block text-violet-800">Suggested message: {suggestions[action.id].data?.suggestedMessage}</span> : null}</span></p>
                    {suggestions[action.id]?.data && <button type="button" disabled={isBusy} onClick={() => acceptSuggestion(action, suggestions[action.id].data!)} className="mt-2 ml-6 rounded-md bg-violet-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50">Accept Suggestion</button>}
                    {action.actionType === 'followup' && <button type="button" disabled={suggestions[action.id]?.loading || !callBrief.lastCallId} onClick={() => void refreshSuggestion(action)} className="mt-2 ml-2 inline-flex items-center gap-1.5 rounded-md border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${suggestions[action.id]?.loading ? 'animate-spin' : ''}`} />Refresh Suggestion</button>}
                  </div>
                  {rescheduleId === action.id && <div className="mt-3 flex flex-wrap gap-2"><input type="datetime-local" value={rescheduleAt} onChange={event => setRescheduleAt(event.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 px-2 text-sm text-slate-900" /><button type="button" disabled={!rescheduleAt || isBusy} onClick={() => resolve(action, 'reschedule', new Date(rescheduleAt).toISOString())} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white disabled:opacity-50">{busyOperation === 'reschedule' && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}Save time</button></div>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!acknowledgedItem && !resolvedItem && <>
                      <button type="button" disabled={isBusy} onClick={() => resolve(action, 'complete')} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{busyOperation === 'complete' ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Complete</button>
                      <button type="button" disabled={isBusy} onClick={() => { setRescheduleId(rescheduleId === action.id ? null : action.id); setRescheduleAt(toLocalDateTime(action.dueAt)) }} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><CalendarClock className="h-3.5 w-3.5" />Reschedule</button>
                      <button type="button" disabled={isBusy} onClick={() => resolve(action, 'cancel')} className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100">{busyOperation === 'cancel' && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}Cancel</button>
                      <button type="button" disabled={isBusy} onClick={() => acknowledge(action)} className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Keep Pending</button>
                    </>}
                  </div>
                </div></div>
              </article>
            })}
            {error && <div role="alert" className="fixed bottom-5 right-5 z-[160] flex max-w-[min(28rem,calc(100vw-2.5rem))] items-start gap-3 rounded-xl border border-rose-200 bg-white p-4 text-sm text-rose-800 shadow-xl"><p>{error}</p><button type="button" onClick={() => setError('')} aria-label="Dismiss error" className="shrink-0 rounded p-1 text-rose-500 hover:bg-rose-50"><X className="h-4 w-4" /></button></div>}
          </div>
          <aside className="space-y-4 bg-slate-50/70 p-4 sm:p-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-semibold text-slate-900">Last call summary</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{callBrief.summary || 'No AI summary is available.'}</p></div>
            <details className="rounded-xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-semibold text-slate-900">Transcript</summary><p className="mt-3 max-h-56 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-slate-600">{callBrief.transcript || 'No transcript is available.'}</p></details>
            <div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-semibold text-slate-900">Requirements</h3>{callBrief.requirements && Object.keys(callBrief.requirements).length ? <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">{Object.entries(callBrief.requirements).map(([key, value]) => <div key={key} className="min-w-0"><dt className="text-[10px] uppercase tracking-wide text-slate-400">{key.replaceAll('_', ' ')}</dt><dd className="truncate text-xs font-medium text-slate-700">{readableValue(value)}</dd></div>)}</dl> : <p className="mt-2 text-xs text-slate-500">No requirements are available.</p>}</div>
          </aside>
        </div>
        <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
          <button type="button" disabled={unresolved.length > 0} onClick={proceed} className="h-10 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">{unresolved.length ? 'Resolve or acknowledge all items' : 'Continue'}</button>
        </footer>
      </section>
    </div>}
  </ResolverContext.Provider>
}
