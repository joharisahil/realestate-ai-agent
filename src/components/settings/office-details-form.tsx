'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Loader2, Save } from 'lucide-react'
import { updateOfficeDetailsAction } from '@/modules/dashboard/actions'

export default function OfficeDetailsForm({ initialValues }: {
  initialValues: { officeAddress: string; officeMapUrl: string; inboundNumber: string }
}) {
  const router = useRouter()
  const [values, setValues] = useState(initialValues)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null)

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setFeedback(null)
    try {
      const result = await updateOfficeDetailsAction(values)
      setFeedback({ success: result.success, message: result.success ? result.message || 'Saved.' : result.error })
      if (result.success) router.refresh()
    } catch {
      setFeedback({ success: false, message: 'Could not save office details.' })
    } finally {
      setBusy(false)
    }
  }

  const update = (key: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setValues(current => ({ ...current, [key]: event.target.value }))
  }

  return <form onSubmit={save} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex items-start gap-3 border-b border-slate-200 pb-3">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Building2 className="h-4 w-4" /></span>
      <div><h2 className="text-sm font-semibold text-slate-900">Office &amp; Inbound Calls</h2><p className="mt-0.5 text-xs text-slate-500">These details are included in missed-call replies and identify the organization receiving inbound calls.</p></div>
    </div>
    <label className="block text-sm font-medium text-slate-700">Office address
      <textarea rows={2} maxLength={500} value={values.officeAddress} onChange={update('officeAddress')} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Street address shown to clients" />
    </label>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block text-sm font-medium text-slate-700">Google Maps URL
        <input type="url" value={values.officeMapUrl} onChange={update('officeMapUrl')} className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="https://maps.google.com/..." />
      </label>
      <label className="block text-sm font-medium text-slate-700">Ainvox inbound number
        <input type="tel" value={values.inboundNumber} onChange={update('inboundNumber')} className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="+91..." />
      </label>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-500">Use the exact number Ainvox sends in the webhook’s called-number field.</p>
      <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save Office Details
      </button>
    </div>
    {feedback && <p role={feedback.success ? 'status' : 'alert'} className={`rounded-lg p-3 text-sm ${feedback.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{feedback.message}</p>}
  </form>
}
