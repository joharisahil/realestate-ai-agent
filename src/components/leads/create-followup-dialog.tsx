'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { X, Loader2, Calendar, Phone, MessageSquare, Mail, Eye, Info } from 'lucide-react'
import { createFollowUpAction } from '@/modules/followups/actions'
import { usePendingActionsGuard } from '@/components/leads/pending-actions-resolver'

const FOLLOWUP_TYPES = [
  { value: 'call', label: 'Phone Call', icon: Phone, color: 'text-rose-400 bg-rose-500/10' },
  { value: 'whatsapp', label: 'WhatsApp', icon: MessageSquare, color: 'text-emerald-400 bg-emerald-500/10' },
  { value: 'email', label: 'Email', icon: Mail, color: 'text-blue-400 bg-blue-500/10' },
  { value: 'site_visit', label: 'Site Visit', icon: Eye, color: 'text-purple-400 bg-purple-500/10' },
  { value: 'other', label: 'Other Task', icon: Info, color: 'text-slate-500 bg-zinc-500/10' },
]

export default function CreateFollowUpDialog({
  leadId,
  properties,
  isOpen,
  onClose,
}: {
  leadId: string
  properties: Array<{ id: string; title: string; location: string }>
  isOpen: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const guard = usePendingActionsGuard()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Form State
  const [type, setType] = useState<'call' | 'whatsapp' | 'email' | 'site_visit' | 'other'>('call')
  const [dueAt, setDueAt] = useState(() => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    tomorrow.setHours(10, 0, 0, 0)
    // format as YYYY-MM-DDTHH:mm
    const tzOffset = tomorrow.getTimezoneOffset() * 60000
    const localISOTime = new Date(tomorrow.getTime() - tzOffset).toISOString().slice(0, 16)
    return localISOTime
  })
  const [notes, setNotes] = useState('')
  const [propertyId, setPropertyId] = useState('')

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    guard(async () => {
      setLoading(true)
      setError(null)
      let result = await createFollowUpAction({
        lead_id: leadId,
        due_at: dueAt,
        type,
        property_id: propertyId || null,
        notes,
      })
      if (!result.success && 'warning' in result && result.warning) {
        const replace = window.confirm(`${result.error}\n\nPress OK to replace the existing follow-up(s), or Cancel to keep both.`)
        result = await createFollowUpAction({
          lead_id: leadId,
          due_at: dueAt,
          type,
          property_id: propertyId || null,
          notes,
          duplicate_behavior: replace ? 'replace' : 'keep',
        })
      }
      if (result.success) {
        router.refresh()
        onClose()
      } else {
        setError(result.error || 'Something went wrong')
        setLoading(false)
      }
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Box */}
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950/95 p-6 shadow-2xl animate-fade-in-up">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-900 pb-4 mb-5">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Schedule Follow-up</h3>
            <p className="text-slate-500 text-xs mt-0.5">Plan the next touchpoint with this lead</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 text-slate-500 hover:text-slate-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/25 rounded-2xl text-rose-300 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Type Picker */}
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block mb-2">
              Action Type
            </label>
            <div className="grid grid-cols-5 gap-2">
              {FOLLOWUP_TYPES.map((t) => {
                const Icon = t.icon
                const isSelected = type === t.value
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setType(t.value as any)}
                    className={`flex flex-col items-center justify-center p-2.5 rounded-2xl border transition-all ${
                      isSelected
                        ? 'bg-rose-500/10 border-rose-500/40 text-rose-300 shadow-glow-rose'
                        : 'bg-zinc-900/40 border-zinc-800 text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <Icon className="w-5 h-5 mb-1" />
                    <span className="text-[9px] font-semibold text-center leading-tight truncate w-full">
                      {t.label.split(' ')[0]}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {type === 'site_visit' && (
            <div>
              <label htmlFor="site_visit_property" className="text-xs font-semibold text-slate-700 block mb-1.5">Property to visit</label>
              <select id="site_visit_property" required value={propertyId} onChange={event => setPropertyId(event.target.value)} className="input-field">
                <option value="">Select a property</option>
                {properties.map(property => <option key={property.id} value={property.id}>{property.title} — {property.location}</option>)}
              </select>
              {!properties.length && <p className="mt-1 text-xs text-amber-700">No available properties were found in your inventory.</p>}
            </div>
          )}

          {/* Due At */}
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block mb-1.5">
              Due Date & Time
            </label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                required
                className="input-field pl-10"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider block mb-1.5">
              Instructions / Notes
            </label>
            <textarea
              placeholder="What needs to be discussed or done?"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="input-field py-2.5 resize-none h-24"
            />
          </div>

          {/* Buttons */}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 rounded-2xl border border-zinc-800 hover:bg-zinc-900 font-semibold text-slate-700 text-sm transition-all active:scale-[0.98]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 gradient-brand text-white font-semibold rounded-2xl py-3 text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-glow-rose disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Scheduling...
                </>
              ) : (
                'Schedule'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
