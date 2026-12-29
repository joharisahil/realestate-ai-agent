'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { PhoneCall } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { getPendingPostCallWrapUpsAction } from '@/modules/calls/wrap-up-actions'

type PendingWrapUpListItem = { id: string; leadId: string; leadName: string; leadPhone: string | null; createdAt: string }

export default function PostCallWrapUpCenter({ userId }: { userId: string }) {
  const [items, setItems] = useState<PendingWrapUpListItem[]>([])
  const [listOpen, setListOpen] = useState(false)
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null)

  const refresh = useCallback(async () => {
    const result = await getPendingPostCallWrapUpsAction()
    if (!result.success) return
    const pending = result.data as PendingWrapUpListItem[]
    setItems(pending)
  }, [])

  useEffect(() => {
    supabaseRef.current = createClient()
    void refresh()
    const channel = supabaseRef.current.channel(`post-call-wrap-up-${userId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'calls', filter: `wrap_up_agent_id=eq.${userId}`,
      }, () => { void refresh() })
      .subscribe()
    return () => {
      if (supabaseRef.current) void supabaseRef.current.removeChannel(channel)
    }
  }, [refresh, userId])

  function openCall(callId: string) {
    setListOpen(false)
    window.dispatchEvent(new CustomEvent('estateflow:open-wrap-up', { detail: { callId } }))
  }

  return <>
    <div className="relative">
      <button type="button" onClick={() => setListOpen(open => !open)} aria-label={`Post-call wrap-ups: ${items.length} pending`} className={`relative grid h-9 w-9 place-items-center rounded-xl border transition ${listOpen ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}>
        <PhoneCall className="h-4 w-4" />
        {items.length > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-white bg-rose-600 px-1 text-[9px] font-bold text-white">{items.length}</span>}
      </button>
      {listOpen && <div className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="border-b border-slate-200 px-4 py-3"><p className="text-sm font-semibold text-slate-900">Pending call wrap-ups</p><p className="mt-0.5 text-xs text-slate-500">Assigned to you</p></div>
        {items.length ? <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">{items.map(item => <li key={item.id}><button type="button" onClick={() => openCall(item.id)} className="w-full px-4 py-3 text-left hover:bg-slate-50"><span className="block truncate text-sm font-medium text-slate-900">{item.leadName}</span><span className="mt-0.5 block text-xs text-slate-500">{item.leadPhone || 'No phone'} · {new Date(item.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })}</span></button></li>)}</ul> : <p className="px-4 py-8 text-center text-sm text-slate-500">No pending wrap-ups.</p>}
      </div>}
    </div>
  </>
}
