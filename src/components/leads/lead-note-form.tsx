'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Send } from 'lucide-react'
import { addLeadNoteAction } from '@/modules/leads/actions'

export default function LeadNoteForm({ leadId }: { leadId: string }) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!note.trim()) return
    setLoading(true)
    setError(null)

    const result = await addLeadNoteAction({ lead_id: leadId, body: note.trim() })
    if (result.success) {
      setNote('')
      router.refresh()
    } else {
      setError(result.error)
    }
    setLoading(false)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Write a note about this lead..."
        rows={3}
        className="input-field resize-none text-sm"
      />
      {error && <p className="text-red-400 text-xs">{error}</p>}
      <button
        type="submit"
        disabled={loading || !note.trim()}
        className="flex items-center gap-2 px-4 py-2 rounded-xl gradient-brand text-white text-sm font-medium active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:scale-100"
      >
        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
        {loading ? 'Saving...' : 'Add Note'}
      </button>
    </form>
  )
}
