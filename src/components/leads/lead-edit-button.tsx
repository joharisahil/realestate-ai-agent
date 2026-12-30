'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LoaderCircle, Pencil, X } from 'lucide-react'
import { updateLeadDetailsAction } from '@/modules/leads/actions'
import { IndiaPhoneInput } from '@/components/ui/india-phone-input'

export default function LeadEditButton({ lead }: {
  lead: { id: string; fullName: string; phone: string; alternatePhone?: string | null; interestedIn: string }
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [fullName, setFullName] = useState(lead.fullName)
  const [phone, setPhone] = useState(lead.phone)
  const [alternatePhone, setAlternatePhone] = useState(lead.alternatePhone || '')
  const [interestedIn, setInterestedIn] = useState(lead.interestedIn)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await updateLeadDetailsAction({ leadId: lead.id, fullName, phone, alternatePhone, interestedIn })
      if (!result.success) {
        setError(result.error)
        return
      }
      setOpen(false)
      router.refresh()
    } catch {
      setError('Could not save lead details. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <button type="button" onClick={() => setOpen(true)} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900" aria-label="Edit lead details">
      <Pencil className="h-3.5 w-3.5" />Edit
    </button>
    {open && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false) }}>
      <section role="dialog" aria-modal="true" aria-labelledby="edit-lead-title" className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <div><h2 id="edit-lead-title" className="text-lg font-semibold text-slate-900">Edit lead</h2><p className="mt-0.5 text-sm text-slate-500">Update the contact details or current requirement.</p></div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close edit dialog" className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <form onSubmit={save} className="mt-5 space-y-4">
          <label className="block text-sm font-medium text-slate-700">Name
            <input required maxLength={120} value={fullName} onChange={event => setFullName(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
          </label>
          <label className="block text-sm font-medium text-slate-700">Phone
            <span className="mt-1.5 block"><IndiaPhoneInput required maxLength={24} value={phone} onChange={setPhone} inputClassName="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-slate-900 outline-none" /></span>
          </label>
          <label className="block text-sm font-medium text-slate-700">Alternate phone
            <span className="mt-1.5 block"><IndiaPhoneInput maxLength={24} value={alternatePhone} onChange={setAlternatePhone} placeholder="98765 00000" inputClassName="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-slate-900 outline-none" /></span>
          </label>
          <label className="block text-sm font-medium text-slate-700">Requirements
            <textarea maxLength={1000} rows={3} value={interestedIn} onChange={event => setInterestedIn(event.target.value)} placeholder="For example: 2BHK in Bandra" className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
          </label>
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
              {busy && <LoaderCircle className="h-4 w-4 animate-spin" />}{busy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </section>
    </div>}
  </>
}
