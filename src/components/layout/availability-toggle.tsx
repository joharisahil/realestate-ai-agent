'use client'

import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { toggleAgentAvailabilityAction } from '@/modules/dashboard/actions'

export default function AvailabilityToggle({ initialAvailable, userId }: { initialAvailable: boolean; userId: string }) {
  const [available, setAvailable] = useState(initialAvailable)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => setAvailable(initialAvailable), [initialAvailable])

  useEffect(() => {
    const supabase = createClient()
    const channel = supabase.channel(`profile-availability-${userId}`)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}`,
      }, payload => {
        const row = payload.new as { is_available?: boolean }
        if (typeof row.is_available === 'boolean') setAvailable(row.is_available)
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [userId])

  async function toggle() {
    if (saving) return
    const previous = available
    const next = !previous
    setAvailable(next)
    setSaving(true)
    setNotice(null)
    const result = await toggleAgentAvailabilityAction(next)
    setSaving(false)
    if (!result.success) {
      setAvailable(previous)
      setNotice(result.error)
      window.setTimeout(() => setNotice(null), 3500)
      return
    }
    setNotice(`You are now ${next ? 'online' : 'offline'}.`)
    window.setTimeout(() => setNotice(null), 2200)
  }

  const label = available ? 'Online' : 'Offline'
  return <div className="relative">
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={saving}
      title={`Set availability: currently ${label}`}
      aria-label={`Availability ${label}. Click to go ${available ? 'offline' : 'online'}.`}
      aria-pressed={available}
      className={`inline-flex h-9 items-center gap-2 rounded-lg border px-2.5 text-xs font-semibold transition disabled:opacity-70 ${available ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'}`}
    >
      {saving ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <span className={`h-2 w-2 rounded-full ${available ? 'bg-emerald-500' : 'bg-slate-400'}`} />}
      <span className="hidden sm:inline">{label}</span>
    </button>
    {notice && <span role="status" className="absolute right-0 top-full z-50 mt-2 w-max max-w-64 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 shadow-lg">{notice}</span>}
  </div>
}
