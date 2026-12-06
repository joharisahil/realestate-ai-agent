'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, UserRoundPlus } from 'lucide-react'
import { createLeadFromReferral } from '@/modules/leads/actions'

type ReferralInfo = { name: string | null; relation: string | null; requirements: string | null; phone?: string | null }

const INPUT_CLASS = 'mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100'

export default function AiReferralCard({ callId, referral }: { callId: string; referral: ReferralInfo }) {
  const router = useRouter()
  const [name, setName] = useState(referral.name ?? '')
  const [phone, setPhone] = useState(referral.phone ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function handleCreate() {
    setBusy(true)
    setMessage(null)
    try {
      const result = await createLeadFromReferral(callId, name, phone)
      if (!result.success) {
        setMessage({ ok: false, text: result.error })
        return
      }
      setMessage({ ok: true, text: result.message || 'Referral converted to a new lead.' })
      router.refresh()
    } catch {
      setMessage({ ok: false, text: 'Could not create the referral lead. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-5 rounded-xl border border-violet-200 bg-violet-50/70 p-4" aria-labelledby="ai-referral-title">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-700"><UserRoundPlus className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <h3 id="ai-referral-title" className="text-sm font-semibold text-slate-900">AI Detected a Referral</h3>
          <dl className="mt-3 grid gap-3 sm:grid-cols-3">
            <div><dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Name</dt><dd className="mt-0.5 text-sm text-slate-800">{referral.name || 'Not mentioned'}</dd></div>
            <div><dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Relation</dt><dd className="mt-0.5 text-sm capitalize text-slate-800">{referral.relation || 'Not mentioned'}</dd></div>
            <div className="sm:col-span-3"><dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Requirements</dt><dd className="mt-0.5 whitespace-pre-wrap text-sm text-slate-800">{referral.requirements || 'Not mentioned'}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-slate-600">Enter the referral&apos;s contact number. The CRM requires a phone number to create a lead.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-slate-700">Referral name
              <input value={name} onChange={event => setName(event.target.value)} maxLength={100} className={INPUT_CLASS} placeholder="Name of referred person" />
            </label>
            <label className="text-xs font-medium text-slate-700">Referral phone
              <input type="tel" value={phone} onChange={event => setPhone(event.target.value)} maxLength={20} className={INPUT_CLASS} placeholder="+91 98765 43210" />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy || name.trim().length < 2 || phone.trim().length < 7} onClick={handleCreate} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-violet-700 px-3.5 text-xs font-semibold text-white transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{busy ? 'Creating…' : 'Create Lead from Referral'}
            </button>
            {message && <p role="status" className={`text-xs ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</p>}
          </div>
        </div>
      </div>
    </section>
  )
}
