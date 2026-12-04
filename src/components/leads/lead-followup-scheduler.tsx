'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, LoaderCircle } from 'lucide-react'
import { createFollowup } from '@/modules/leads/actions'

const statuses = [
  ['new', 'New'], ['contacted', 'Contacted'], ['interested', 'Interested'],
  ['site_visit_scheduled', 'Site Visit Scheduled'], ['site_visit_done', 'Site Visit Done'],
  ['negotiation', 'Negotiation'], ['converted', 'Converted'], ['lost', 'Lost'], ['junk', 'Junk'],
]

function defaultDateTime() {
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

type VisitProperty = { id: string; title: string; location: string }

export default function LeadFollowupScheduler({ leadId, currentStatus, properties }: { leadId: string; currentStatus: string; properties: VisitProperty[] }) {
  const router = useRouter()
  const [type, setType] = useState('call')
  const [dueDate, setDueDate] = useState(defaultDateTime)
  const [notes, setNotes] = useState('')
  const [status, setStatus] = useState(currentStatus)
  const [propertyId, setPropertyId] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setFeedback(null)
    try {
      const result = await createFollowup(leadId, type, new Date(dueDate).toISOString(), notes, status, propertyId || undefined)
      if (!result.success) {
        setFeedback({ ok: false, message: result.error })
        return
      }
      setFeedback({ ok: true, message: 'Follow-up scheduled and lead status updated.' })
      router.refresh()
    } catch {
      setFeedback({ ok: false, message: 'Could not schedule the follow-up. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><CalendarClock className="h-4 w-4 text-blue-600" />Next Follow-up</h2>
      <p className="mt-1 text-xs text-slate-500">Schedule the next agent action and confirm the lead status.</p>
      <form onSubmit={handleSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block text-xs font-medium text-slate-700">Follow-up type
          <select value={type} onChange={event => setType(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
            <option value="call">Call</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="site_visit">Site Visit</option><option value="reminder">Reminder</option>
          </select>
        </label>
        <label className="block text-xs font-medium text-slate-700">Date &amp; time
          <input required type="datetime-local" value={dueDate} onChange={event => setDueDate(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </label>
        {type === 'site_visit' && (
          <label className="block text-xs font-medium text-slate-700 sm:col-span-2">Property to visit
            <select required value={propertyId} onChange={event => setPropertyId(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
              <option value="">Select a property</option>
              {properties.map(property => <option key={property.id} value={property.id}>{property.title} — {property.location}</option>)}
            </select>
            {!properties.length && <span className="mt-1 block text-xs text-amber-700">No available properties were found in your inventory.</span>}
          </label>
        )}
        <label className="block text-xs font-medium text-slate-700 sm:col-span-2">Lead status
          <select value={status} onChange={event => setStatus(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
            {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-slate-700 sm:col-span-2">Notes
          <textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={1000} rows={3} placeholder="What should happen during this follow-up?" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={busy || !dueDate} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" />}{busy ? 'Saving…' : 'Schedule follow-up'}
          </button>
          {feedback && <p role="status" className={`text-sm ${feedback.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{feedback.message}</p>}
        </div>
      </form>
    </section>
  )
}
