'use client'

import { FormEvent, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, LoaderCircle, X } from 'lucide-react'
import { createFollowup, getWhatsAppFollowupTemplates } from '@/modules/leads/actions'
import { usePendingActionsGuard } from '@/components/leads/pending-actions-resolver'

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
type WhatsAppTemplate = { id: string; name: string; category: string | null }

export default function LeadFollowupScheduler({ leadId, currentStatus, properties }: { leadId: string; currentStatus: string; properties: VisitProperty[] }) {
  const router = useRouter()
  const guard = usePendingActionsGuard()
  const [type, setType] = useState('call')
  const [dueDate, setDueDate] = useState(defaultDateTime)
  const [notes, setNotes] = useState('')
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([])
  const [templatesLoaded, setTemplatesLoaded] = useState(false)
  const [templatesLoading, setTemplatesLoading] = useState(false)
  const [templateSearch, setTemplateSearch] = useState('')
  const [templateError, setTemplateError] = useState<string | null>(null)
  const [status, setStatus] = useState(currentStatus)
  const [propertyId, setPropertyId] = useState('')
  const [busy, setBusy] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    if (!isOpen || type !== 'whatsapp' || templatesLoaded || templatesLoading) return
    let cancelled = false
    setTemplatesLoading(true)
    setTemplateError(null)
    getWhatsAppFollowupTemplates().then(result => {
      if (cancelled) return
      if (!result.success) {
        setTemplateError(result.error)
        return
      }
      setTemplates(result.data)
      setTemplatesLoaded(true)
    }).catch(() => {
      if (!cancelled) setTemplateError('Could not load WhatsApp templates.')
    }).finally(() => {
      if (!cancelled) setTemplatesLoading(false)
    })
    return () => { cancelled = true }
  }, [isOpen, type, templatesLoaded, templatesLoading])

  const filteredTemplates = useMemo(() => {
    const query = templateSearch.trim().toLocaleLowerCase()
    if (!query) return templates
    return templates.filter(template => `${template.name} ${template.category ?? ''}`.toLocaleLowerCase().includes(query))
  }, [templates, templateSearch])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    guard(async () => {
      setBusy(true)
      setFeedback(null)
      try {
      const savedNotes = type === 'whatsapp' ? notes.trim() : notes
      if (type === 'whatsapp' && !savedNotes) {
        setFeedback({ ok: false, message: 'Select a WhatsApp template before scheduling.' })
        setBusy(false)
        return
      }
      let result = await createFollowup(leadId, type, new Date(dueDate).toISOString(), savedNotes, status, propertyId || undefined)
        if (!result.success && 'warning' in result && result.warning) {
          const replace = window.confirm(`${result.error}\n\nPress OK to replace the existing follow-up(s), or Cancel to keep both.`)
          result = await createFollowup(leadId, type, new Date(dueDate).toISOString(), savedNotes, status, propertyId || undefined, replace ? 'replace' : 'keep')
        }
        if (!result.success) {
          setFeedback({ ok: false, message: result.error })
          return
        }
        setFeedback({ ok: true, message: 'Follow-up scheduled and lead status updated.' })
        setIsOpen(false)
        router.refresh()
      } catch {
        setFeedback({ ok: false, message: 'Could not schedule the follow-up. Please try again.' })
      } finally {
        setBusy(false)
      }
    })
  }

  return (
    <div>
      <button id="schedule-follow-up" type="button" onClick={() => setIsOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700">
        <CalendarClock className="h-4 w-4" />Schedule Follow-up
      </button>
      {feedback && <p role="status" className={`mt-2 text-xs ${feedback.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{feedback.message}</p>}
      {isOpen && <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" role="presentation">
        <button type="button" aria-label="Close follow-up dialog" onClick={() => setIsOpen(false)} className="absolute inset-0 cursor-default bg-slate-950/40 backdrop-blur-sm" />
        <section role="dialog" aria-modal="true" aria-labelledby="followup-dialog-title" className="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div><h2 id="followup-dialog-title" className="flex items-center gap-2 text-base font-semibold text-slate-900"><CalendarClock className="h-4 w-4 text-blue-600" />Schedule Follow-up</h2><p className="mt-1 text-xs text-slate-500">Set the next action, due time, and lead status.</p></div>
            <button type="button" aria-label="Close dialog" onClick={() => setIsOpen(false)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X className="h-4 w-4" /></button>
          </div>
          <form onSubmit={handleSubmit} className="mt-5 grid gap-4 sm:grid-cols-2">
        {feedback && !feedback.ok && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 sm:col-span-2">{feedback.message}</p>}
        <label className="block text-xs font-medium text-slate-700">Follow-up type
          <select value={type} onChange={event => { setType(event.target.value); setNotes(''); setTemplateSearch('') }} className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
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
        {type === 'whatsapp' ? (
          <div className="sm:col-span-2">
            <label htmlFor="whatsapp-template-search" className="block text-xs font-medium text-slate-700">WhatsApp template</label>
            <input id="whatsapp-template-search" type="search" role="combobox" aria-expanded="true" aria-controls="whatsapp-template-options" aria-label="Search WhatsApp templates by name or category" value={templateSearch} onChange={event => setTemplateSearch(event.target.value)} placeholder="Search by template name or category" className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
            <div id="whatsapp-template-options" role="listbox" aria-label="WhatsApp templates" className="mt-2 max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              {templatesLoading ? <p className="p-3 text-sm text-slate-500">Loading templates…</p>
                : templateError ? <p role="alert" className="p-3 text-sm text-rose-700">{templateError}</p>
                : filteredTemplates.length ? filteredTemplates.map(template => (
                  <button key={template.id} type="button" role="option" aria-selected={notes === template.name} onClick={() => { setNotes(template.name); setTemplateSearch(template.name); setFeedback(null) }} className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-slate-50 ${notes === template.name ? 'bg-blue-50 text-blue-700' : 'text-slate-800'}`}>
                    <span className="font-medium">{template.name}</span><span className="shrink-0 text-xs text-slate-500">{template.category || 'Uncategorized'}</span>
                  </button>
                )) : <p className="p-3 text-sm text-slate-500">{templates.length ? 'No templates match your search.' : 'No WhatsApp templates are configured.'}</p>}
            </div>
            {notes && type === 'whatsapp' && <p className="mt-1.5 text-xs text-slate-500">Selected template: <span className="font-medium text-slate-700">{notes}</span></p>}
          </div>
        ) : (
          <label className="block text-xs font-medium text-slate-700 sm:col-span-2">Notes
            <textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={1000} rows={3} placeholder="What should happen during this follow-up?" className="mt-1.5 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
          </label>
        )}
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4 sm:col-span-2">
              <button type="button" onClick={() => setIsOpen(false)} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="submit" disabled={busy || !dueDate} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                {busy && <LoaderCircle className="h-4 w-4 animate-spin" />}{busy ? 'Saving…' : 'Schedule follow-up'}
              </button>
            </div>
          </form>
        </section>
      </div>}
    </div>
  )
}
