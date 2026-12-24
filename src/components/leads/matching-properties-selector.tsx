'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, LoaderCircle, MapPin, Send } from 'lucide-react'
import { sendPropertiesToLead } from '@/modules/leads/actions'
import type { MatchedProperty } from '@/services/ai/matching.service'
import { formatCurrency } from '@/lib/utils'
import { usePendingActionsGuard } from '@/components/leads/pending-actions-resolver'

export default function MatchingPropertiesSelector({ leadId, properties }: { leadId: string; properties: MatchedProperty[] }) {
  const router = useRouter()
  const guard = usePendingActionsGuard()
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null)
  const selectedWereSent = selected.length > 0 && selected.every(id => properties.some(property => property.id === id && property.was_sent))
  const topMatches = properties.filter(property => property.match_score > 0)
  const otherProperties = properties.filter(property => property.match_score === 0)

  function renderPropertyCard(property: MatchedProperty) {
    const checked = selected.includes(property.id)
    return (
      <label key={property.id} className={`cursor-pointer rounded-xl border p-4 transition ${checked ? 'border-blue-300 bg-blue-50/60' : 'border-slate-200 hover:border-blue-200 hover:shadow-sm'}`}>
        <div className="flex items-start gap-3">
          <input type="checkbox" checked={checked} onChange={event => setSelected(current => event.target.checked ? [...current, property.id] : current.filter(id => id !== property.id))} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" aria-label={`Select ${property.title}`} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="truncate text-sm font-semibold text-slate-900">{property.title}</h3>
              {property.match_score > 0 && <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">{property.match_score}% match</span>}
            </div>
            {property.was_sent && <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700"><Check className="h-3.5 w-3.5" />Sent on {property.sent_at ? new Date(property.sent_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'date unavailable'}</p>}
            {!!property.view_count && <p className="mt-1 inline-flex rounded-full bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700">Viewed {property.view_count} {property.view_count === 1 ? 'time' : 'times'}</p>}
            <p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5 shrink-0" />{property.location}</p>
            <p className="mt-3 text-base font-semibold text-slate-900">{formatCurrency(property.price)}</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">{property.match_reason}</p>
            {checked && <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700"><Check className="h-3.5 w-3.5" />Selected</span>}
          </div>
        </div>
      </label>
    )
  }

  async function sendSelected() {
    if (!selected.length || busy) return
    guard(async () => {
      setBusy(true)
      setFeedback(null)
      try {
        const result = await sendPropertiesToLead(leadId, selected)
        if (!result.success) {
          setFeedback({ ok: false, message: result.error })
          return
        }
        setFeedback({ ok: true, message: `${result.data.sharedCount} properties shared on WhatsApp.` })
        setSelected([])
        router.refresh()
      } catch {
        setFeedback({ ok: false, message: 'Could not send the selected properties. Please try again.' })
      } finally {
        setBusy(false)
      }
    })
  }

  if (!properties.length) return <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">No properties in inventory. Add properties to start matching.</p>

  return (
    <div>
      {topMatches.length > 0 && <section><h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Top Matches</h3><div className="grid gap-3 md:grid-cols-2">{topMatches.map(renderPropertyCard)}</div></section>}
      {otherProperties.length > 0 && <section className={topMatches.length ? 'mt-6' : ''}><h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Other Available Properties</h3><div className="grid gap-3 md:grid-cols-2">{otherProperties.map(renderPropertyCard)}</div></section>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={!selected.length || busy} onClick={sendSelected} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {busy ? 'Sending…' : `${selectedWereSent ? 'Resend' : 'Send'} ${selected.length || ''} via WhatsApp`}
        </button>
        {feedback && <p role="status" className={`text-sm ${feedback.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{feedback.message}</p>}
      </div>
    </div>
  )
}
