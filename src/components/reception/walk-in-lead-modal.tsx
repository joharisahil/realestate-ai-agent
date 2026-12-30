'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Loader2, X } from 'lucide-react'
import { createLeadSchema, type CreateLeadInput } from '@/modules/leads/schemas'
import { createWalkInLead, type WalkInActionType } from '@/modules/reception/actions'
import { IndiaPhoneInput } from '@/components/ui/india-phone-input'

const initialValues: CreateLeadInput = {
  full_name: '', phone: '', email: '', source: 'manual', status: 'new', priority: 'medium', priority_call: false, is_referral: false,
  interested_in: '', budget_min: undefined, budget_max: undefined, location_preference: '', notes: '',
}

export default function WalkInLeadModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter()
  const [values, setValues] = useState<CreateLeadInput>(initialValues)
  const [busy, setBusy] = useState<WalkInActionType | null>(null)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  function update<K extends keyof CreateLeadInput>(key: K, value: CreateLeadInput[K]) {
    setValues((previous) => ({ ...previous, [key]: value }))
  }

  async function submit(actionType: WalkInActionType) {
    setError('')
    const parsed = createLeadSchema.safeParse(values)
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || 'Please check the lead details.'); return }
    setBusy(actionType)
    try {
      const result = await createWalkInLead(parsed.data, actionType)
      if (!result.success) { setError(result.error); return }
      setToast(result.message || (actionType === 'lead_only' ? 'Lead added successfully.' : 'Lead added. Calling agent now...'))
      setValues(initialValues)
      onClose()
      router.refresh()
      window.setTimeout(() => setToast(''), 4000)
    } catch (submitError) {
      console.error('Walk-in lead submission failed:', submitError)
      setError('Could not save the lead. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  return <>
    {toast && <div role="status" className="fixed right-4 top-20 z-[70] flex max-w-sm items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-medium text-emerald-800 shadow-lg"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />{toast}</div>}
    {open && <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto p-4">
      <button type="button" aria-label="Close dialog" onClick={onClose} className="absolute inset-0 bg-slate-900/40" />
      <section role="dialog" aria-modal="true" aria-labelledby="walk-in-title" className="relative my-auto w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-xl sm:p-7">
        <header className="mb-5 flex items-start justify-between gap-4"><div><h2 id="walk-in-title" className="text-xl font-semibold text-slate-900">Add Walk-in Lead</h2><p className="mt-1 text-sm text-slate-500">Capture the visitor&apos;s contact details and property needs.</p></div><button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></header>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium text-slate-700">Full name<input autoFocus value={values.full_name} onChange={(e) => update('full_name', e.target.value)} className="input-field" /></label>
          <label className="space-y-1 text-sm font-medium text-slate-700">Phone<IndiaPhoneInput value={values.phone} onChange={(phone) => update('phone', phone)} inputClassName="min-w-0 flex-1 bg-transparent px-3 py-3 text-slate-900 outline-none" /></label>
          <label className="space-y-1 text-sm font-medium text-slate-700">Email (optional)<input type="email" value={values.email || ''} onChange={(e) => update('email', e.target.value)} className="input-field" /></label>
          <label className="space-y-1 text-sm font-medium text-slate-700">Interested in<input value={values.interested_in || ''} onChange={(e) => update('interested_in', e.target.value)} placeholder="2BHK apartment" className="input-field" /></label>
          <label className="space-y-1 text-sm font-medium text-slate-700">Budget from<input type="number" min="0" value={values.budget_min ?? ''} onChange={(e) => update('budget_min', e.target.value === '' ? undefined : Number(e.target.value))} className="input-field" /></label>
          <label className="space-y-1 text-sm font-medium text-slate-700">Budget to<input type="number" min="0" value={values.budget_max ?? ''} onChange={(e) => update('budget_max', e.target.value === '' ? undefined : Number(e.target.value))} className="input-field" /></label>
          <label className="space-y-1 text-sm font-medium text-slate-700 sm:col-span-2">Preferred location<input value={values.location_preference || ''} onChange={(e) => update('location_preference', e.target.value)} className="input-field" /></label>
          <label className="space-y-1 text-sm font-medium text-slate-700 sm:col-span-2">Notes<textarea rows={3} value={values.notes || ''} onChange={(e) => update('notes', e.target.value)} className="input-field resize-y" /></label>
        </div>
        {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" disabled={busy !== null} onClick={() => void submit('lead_only')} className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{busy === 'lead_only' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add Lead Only</button>
          <button type="button" disabled={busy !== null} onClick={() => void submit('auto_call')} className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{busy === 'auto_call' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add Lead &amp; Start Auto-Call</button>
        </div>
      </section>
    </div>}
  </>
}

