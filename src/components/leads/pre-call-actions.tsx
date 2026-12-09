'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LoaderCircle, MessageCircle, Phone, StickyNote } from 'lucide-react'
import { startPreCallForLead } from '@/modules/leads/actions'
import LeadNoteForm from '@/components/leads/lead-note-form'

export default function PreCallActions({ leadId, phone }: { leadId: string; phone: string | null }) {
  const router = useRouter()
  const [calling, setCalling] = useState(false)
  const [showNote, setShowNote] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function callNow() {
    if (calling) return
    setCalling(true)
    setMessage(null)
    try {
      const result = await startPreCallForLead(leadId)
      if (!result.success) setMessage(result.error || 'Could not start the call.')
      else {
        setMessage(result.message || 'Call initiated.')
        router.refresh()
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not start the call.')
    } finally {
      setCalling(false)
    }
  }

  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={calling || !phone} onClick={() => void callNow()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
        {calling ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Phone className="h-4 w-4" />}{calling ? 'Starting call…' : 'Call Now'}
      </button>
      <a href={phone ? `https://wa.me/${phone.replace(/\D/g, '')}` : undefined} target="_blank" rel="noreferrer" aria-disabled={!phone} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 aria-disabled:pointer-events-none aria-disabled:opacity-50"><MessageCircle className="h-4 w-4" />WhatsApp</a>
      <button type="button" onClick={() => setShowNote(value => !value)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"><StickyNote className="h-4 w-4" />{showNote ? 'Close Note' : 'Add Note'}</button>
    </div>
    {message && <p role="status" className="text-sm text-slate-600">{message}</p>}
    {showNote && <div className="rounded-xl border border-slate-200 bg-white p-4"><LeadNoteForm leadId={leadId} /></div>}
  </div>
}
