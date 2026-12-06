'use client'

import { useState } from 'react'
import { LoaderCircle, PhoneCall } from 'lucide-react'
import { triggerPropertyCall } from '@/modules/leads/actions'

export default function TalkToAgentButton({ leadId, propertyId, trackingToken }: {
  leadId: string
  propertyId: string
  trackingToken: string
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)

  async function requestCall() {
    if (busy) return
    setBusy(true)
    setMessage('')
    setFailed(false)
    try {
      const result = await triggerPropertyCall(leadId, propertyId, trackingToken)
      setFailed(!result.success)
      setMessage(result.success ? result.message ?? 'Your call request was received.' : result.error)
    } catch {
      setFailed(true)
      setMessage('We could not connect your request. Please try again shortly.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button type="button" onClick={requestCall} disabled={busy} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-base font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-wait disabled:opacity-70">
        {busy ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <PhoneCall className="h-5 w-5" />}
        {busy ? 'Connecting…' : 'Talk to Agent'}
      </button>
      {message && <p role="status" className={`mt-3 text-center text-sm ${failed ? 'text-rose-700' : 'text-emerald-700'}`}>{message}</p>}
    </div>
  )
}
