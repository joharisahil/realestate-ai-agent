'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Clock, Loader2, Save } from 'lucide-react'
import { updateBusinessHoursAction } from '@/modules/dashboard/actions'

export interface BusinessHoursFormValues {
  start: string
  end: string
  breakStart: string
  breakEnd: string
  timezone: string
}

export default function BusinessHoursForm({ initialValues }: { initialValues: BusinessHoursFormValues }) {
  const router = useRouter()
  const [values, setValues] = useState(initialValues)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setFeedback(null)
    const result = await updateBusinessHoursAction(values)
    setFeedback({ success: result.success, message: result.success ? result.message || 'Saved.' : result.error })
    if (result.success) router.refresh()
    setBusy(false)
  }

  const update = (key: keyof BusinessHoursFormValues) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setValues((current) => ({ ...current, [key]: event.target.value }))
  }

  return <form onSubmit={save} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex items-start gap-3 border-b border-slate-200 pb-3">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Clock className="h-4 w-4" /></span>
      <div><h2 className="text-sm font-semibold text-slate-900">Business Hours &amp; Call Break</h2><p className="mt-0.5 text-xs text-slate-500">Queued calls are dispatched only during these hours and outside the break.</p></div>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm font-medium text-slate-700">Start time<input required type="time" value={values.start} onChange={update('start')} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" /></label>
      <label className="text-sm font-medium text-slate-700">End time<input required type="time" value={values.end} onChange={update('end')} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" /></label>
      <label className="text-sm font-medium text-slate-700">Break start<input required type="time" value={values.breakStart} onChange={update('breakStart')} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" /></label>
      <label className="text-sm font-medium text-slate-700">Break end<input required type="time" value={values.breakEnd} onChange={update('breakEnd')} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" /></label>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-500">Timezone: <span className="font-medium text-slate-700">{values.timezone}</span></p>
      <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save Business Hours
      </button>
    </div>
    {feedback && <p role={feedback.success ? 'status' : 'alert'} className={`rounded-lg p-3 text-sm ${feedback.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{feedback.message}</p>}
  </form>
}
