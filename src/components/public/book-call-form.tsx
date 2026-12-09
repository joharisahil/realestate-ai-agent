'use client'

import { FormEvent, useState } from 'react'
import { CalendarClock, LoaderCircle } from 'lucide-react'

function defaultDateTime() {
  const date = new Date(Date.now() + 60 * 60 * 1000)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

export default function BookCallForm({ token }: { token: string }) {
  const [dateTime, setDateTime] = useState(defaultDateTime)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ success: boolean; text: string } | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch('/api/public/book-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, dueAt: new Date(dateTime).toISOString() }),
      })
      const result = await response.json()
      setMessage({ success: response.ok, text: response.ok ? 'Your callback is scheduled. We look forward to speaking with you.' : result.error || 'Could not schedule your callback.' })
    } catch {
      setMessage({ success: false, text: 'Could not reach the booking service. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  if (!/^[0-9a-f-]{36}$/i.test(token)) {
    return <p role="alert" className="mt-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">This booking link is missing or invalid. Please contact our office for help.</p>
  }

  return <form onSubmit={submit} className="mt-6 space-y-4">
    <label className="block text-sm font-medium text-slate-700">Preferred date and time
      <input required type="datetime-local" min={defaultDateTime()} value={dateTime} onChange={event => setDateTime(event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
    </label>
    <button type="submit" disabled={busy} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
      {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}{busy ? 'Scheduling…' : 'Schedule callback'}
    </button>
    {message && <p role={message.success ? 'status' : 'alert'} className={`rounded-lg p-3 text-sm ${message.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}
  </form>
}
