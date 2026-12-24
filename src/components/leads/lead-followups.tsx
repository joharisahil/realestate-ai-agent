'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Calendar, Clock, Plus, Check, Loader2, Trash2,
  Phone, MessageSquare, Mail, Eye, Info, ChevronDown, ChevronUp
} from 'lucide-react'
import {
  completeFollowUpAction,
  snoozeFollowUpAction,
  deleteFollowUpAction
} from '@/modules/followups/actions'
import type { FollowUpDetail } from '@/modules/followups/queries'
import CreateFollowUpDialog from './create-followup-dialog'

const TYPE_ICONS: Record<string, any> = {
  call: Phone,
  whatsapp: MessageSquare,
  email: Mail,
  site_visit: Eye,
  other: Info,
}

const TYPE_LABELS: Record<string, string> = {
  call: 'Phone Call',
  whatsapp: 'WhatsApp Message',
  email: 'Email',
  site_visit: 'Site Visit',
  other: 'Task/Other',
}

export default function LeadFollowups({
  leadId,
  followups,
  properties,
}: {
  leadId: string
  followups: FollowUpDetail[]
  properties: Array<{ id: string; title: string; location: string }>
}) {
  const router = useRouter()
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [showCompleted, setShowCompleted] = useState(false)

  // Loading states per item ID
  const [actionLoading, setActionLoading] = useState<Record<string, string | boolean>>({})
  
  // Snooze panel active state
  const [snoozeActiveId, setSnoozeActiveId] = useState<string | null>(null)
  const [snoozeDate, setSnoozeDate] = useState('')

  // Completion outcome panel active state
  const [completeActiveId, setCompleteActiveId] = useState<string | null>(null)
  const [outcomeNotes, setOutcomeNotes] = useState('')
  const [gpsPhotoDataUrl, setGpsPhotoDataUrl] = useState('')
  const [gpsPosition, setGpsPosition] = useState<{ latitude: number; longitude: number } | null>(null)
  const [completeError, setCompleteError] = useState('')

  const pending = followups.filter((f) => f.status === 'pending')
  const completed = followups.filter((f) => f.status === 'completed')

  const handleComplete = async (id: string, outcome: 'completed' | 'no_show' = 'completed') => {
    setActionLoading((prev) => ({ ...prev, [id]: 'completing' }))
    const result = await completeFollowUpAction({
      id,
      outcome_notes: outcomeNotes,
      outcome,
      ...(outcome === 'completed' && gpsPhotoDataUrl && gpsPosition ? {
        gps_photo_data_url: gpsPhotoDataUrl,
        gps_latitude: gpsPosition.latitude,
        gps_longitude: gpsPosition.longitude,
      } : {}),
    })
    if (result.success) {
      setCompleteActiveId(null)
      setOutcomeNotes('')
      setGpsPhotoDataUrl('')
      setGpsPosition(null)
      setCompleteError('')
      router.refresh()
    } else setCompleteError(result.error || 'Could not complete the follow-up.')
    setActionLoading((prev) => ({ ...prev, [id]: false }))
  }

  const handleSitePhoto = (file?: File) => {
    setCompleteError('')
    setGpsPhotoDataUrl('')
    setGpsPosition(null)
    if (!file) return
    if (!file.type.startsWith('image/')) { setCompleteError('Choose an image file.'); return }
    if (file.size > 10 * 1024 * 1024) { setCompleteError('Choose an image smaller than 10 MB.'); return }
    if (!navigator.geolocation) { setCompleteError('This device does not support GPS location.'); return }
    navigator.geolocation.getCurrentPosition(position => {
      const objectUrl = URL.createObjectURL(file)
      const image = new Image()
      image.onload = () => {
        URL.revokeObjectURL(objectUrl)
        const scale = Math.min(1, 1280 / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(image.width * scale)
        canvas.height = Math.round(image.height * scale)
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
        const compressed = canvas.toDataURL('image/jpeg', 0.68)
        if (compressed.length > 900_000) { setCompleteError('Photo is still too large after compression. Choose a smaller image.'); return }
        setGpsPhotoDataUrl(compressed)
        setGpsPosition({ latitude: position.coords.latitude, longitude: position.coords.longitude })
      }
      image.onerror = () => { URL.revokeObjectURL(objectUrl); setCompleteError('Could not read the selected photo.') }
      image.src = objectUrl
    }, () => setCompleteError('Allow location access to attach GPS coordinates to the photo.'), { enableHighAccuracy: true, timeout: 15000 })
  }

  const handleSnooze = async (id: string) => {
    if (!snoozeDate) return
    setActionLoading((prev) => ({ ...prev, [id]: 'snoozing' }))
    const result = await snoozeFollowUpAction({
      id,
      due_at: snoozeDate,
    })
    if (result.success) {
      setSnoozeActiveId(null)
      setSnoozeDate('')
      router.refresh()
    }
    setActionLoading((prev) => ({ ...prev, [id]: false }))
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to cancel this follow-up?')) return
    setActionLoading((prev) => ({ ...prev, [id]: 'deleting' }))
    const result = await deleteFollowUpAction(id)
    if (result.success) {
      router.refresh()
    }
    setActionLoading((prev) => ({ ...prev, [id]: false }))
  }

  const getDueColor = (dueAtStr: string) => {
    const due = new Date(dueAtStr)
    const now = new Date()
    if (due < now) return 'text-rose-400 bg-rose-500/10 border-rose-500/20'
    
    // Check if today
    const isToday = due.toDateString() === now.toDateString()
    if (isToday) return 'text-amber-400 bg-amber-500/10 border-amber-500/20'
    
    return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
  }

  const formatDue = (dueAtStr: string) => {
    const due = new Date(dueAtStr)
    const now = new Date()
    const diffMs = due.getTime() - now.getTime()
    const diffHours = diffMs / (1000 * 60 * 60)
    
    const formatted = due.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })

    if (due < now) {
      return `Overdue (${formatted})`
    }
    if (due.toDateString() === now.toDateString()) {
      return `Today at ${due.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    }
    return formatted
  }

  return (
    <div className="glass-card rounded-2xl p-4 space-y-4">
      {/* Title / Action Header */}
      <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-2">
          <Calendar className="w-3.5 h-3.5" />
          Follow-ups
          <span className="text-[10px] bg-zinc-800 text-slate-500 font-bold rounded-full px-1.5 py-0.5">
            {pending.length}
          </span>
        </p>
        <button
          onClick={() => setIsCreateOpen(true)}
          className="text-xs font-semibold text-rose-400 hover:text-rose-300 flex items-center gap-1 transition-colors px-2 py-1 rounded-lg hover:bg-rose-500/5"
        >
          <Plus className="w-3.5 h-3.5" />
          Schedule
        </button>
      </div>

      {/* Pending Follow-ups */}
      {pending.length === 0 ? (
        <div className="text-center py-6 text-slate-500 text-xs">
          No scheduled follow-ups. Tap Schedule to set one.
        </div>
      ) : (
        <div className="space-y-3">
          {pending.map((item) => {
            const Icon = TYPE_ICONS[item.type] ?? Info
            const isSnoozing = snoozeActiveId === item.id
            const isCompleting = completeActiveId === item.id
            const currentLoading = actionLoading[item.id]

            return (
              <div
                key={item.id}
                className="p-3.5 rounded-xl bg-zinc-900/50 border border-zinc-800/80 hover:border-zinc-700/50 transition-all space-y-3"
              >
                {/* Header Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-zinc-800/80 flex items-center justify-center text-slate-500 shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-slate-900 text-sm font-semibold leading-tight">
                        {TYPE_LABELS[item.type]}
                      </p>
                      <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border mt-1 ${getDueColor(item.due_at)}`}>
                        {formatDue(item.due_at)}
                      </span>
                    </div>
                  </div>

                  {/* Actions Column */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => {
                        setCompleteActiveId(isCompleting ? null : item.id)
                        setSnoozeActiveId(null)
                      }}
                      className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20 flex items-center justify-center transition-all"
                      title="Complete follow-up"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        setSnoozeActiveId(isSnoozing ? null : item.id)
                        setCompleteActiveId(null)
                        // default current time + 1 day
                        const defaultSnooze = new Date(new Date(item.due_at).getTime() + 24 * 60 * 60 * 1000)
                        const tzOffset = defaultSnooze.getTimezoneOffset() * 60000
                        const localISOTime = new Date(defaultSnooze.getTime() - tzOffset).toISOString().slice(0, 16)
                        setSnoozeDate(localISOTime)
                      }}
                      className="w-7 h-7 rounded-lg bg-zinc-800 border border-zinc-700 text-slate-500 hover:text-slate-700 hover:bg-zinc-700 flex items-center justify-center transition-all"
                      title="Reschedule"
                    >
                      <Clock className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(item.id)}
                      className="w-7 h-7 rounded-lg bg-zinc-800 border border-zinc-700 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/20 flex items-center justify-center transition-all"
                      title="Cancel follow-up"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Optional Instructions */}
                {item.notes && !isSnoozing && !isCompleting && (
                  <p className="text-slate-500 text-xs pl-0.5 whitespace-pre-wrap leading-relaxed border-l border-zinc-800 ml-1">
                    {item.notes}
                  </p>
                )}

                {/* Snooze Input Panel */}
                {isSnoozing && (
                  <div className="p-3 bg-zinc-950 rounded-xl border border-zinc-800 space-y-2 animate-fade-in">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      Reschedule Follow-up
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="datetime-local"
                        value={snoozeDate}
                        onChange={(e) => setSnoozeDate(e.target.value)}
                        className="input-field py-1 px-2.5 text-xs h-9 flex-1"
                      />
                      <button
                        onClick={() => handleSnooze(item.id)}
                        disabled={currentLoading === 'snoozing'}
                        className="gradient-brand text-white font-semibold text-xs px-3 rounded-lg h-9 active:scale-95 transition-all flex items-center gap-1.5 shrink-0"
                      >
                        {currentLoading === 'snoozing' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          'Save'
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {/* Completion Notes Panel */}
                {isCompleting && (
                  <div className="p-3 bg-zinc-950 rounded-xl border border-zinc-800 space-y-2 animate-fade-in">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      Add Outcome Notes
                    </p>
                    <textarea
                      placeholder="e.g. Answered, requested brochure / site visit scheduled for Sunday"
                      value={outcomeNotes}
                      onChange={(e) => setOutcomeNotes(e.target.value)}
                      className="input-field text-xs py-2 h-16 resize-none w-full"
                    />
                    {item.type === 'site_visit' && <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                      <label className="block text-xs font-medium text-slate-700">GPS site photo (required when visitor is marked visited)
                        <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => handleSitePhoto(event.target.files?.[0])} className="mt-1.5 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-blue-700" />
                      </label>
                      {gpsPosition && <p className="text-xs text-green-700">GPS attached: {gpsPosition.latitude.toFixed(5)}, {gpsPosition.longitude.toFixed(5)}</p>}
                      <p className="text-[11px] text-slate-500">If the visitor did not attend, use “Mark No-show” below.</p>
                    </div>}
                    {completeError && <p role="alert" className="text-xs text-red-600">{completeError}</p>}
                    <div className="flex justify-end gap-2 mt-1">
                      <button
                        onClick={() => setCompleteActiveId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs bg-zinc-900 border border-zinc-850 hover:bg-zinc-800 text-slate-500 font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleComplete(item.id)}
                        disabled={currentLoading === 'completing'}
                        className="px-3 py-1.5 rounded-lg text-xs bg-emerald-600 text-white font-semibold flex items-center gap-1 hover:bg-emerald-500 transition-colors"
                      >
                        {currentLoading === 'completing' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          'Complete'
                        )}
                      </button>
                      {item.type === 'site_visit' && <button
                        onClick={() => handleComplete(item.id, 'no_show')}
                        disabled={currentLoading === 'completing'}
                        className="px-3 py-1.5 rounded-lg text-xs border border-amber-300 bg-amber-50 text-amber-800 font-semibold hover:bg-amber-100 disabled:opacity-50"
                      >Mark No-show</button>}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Completed Follow-ups Section */}
      {completed.length > 0 && (
        <div className="pt-2">
          <button
            onClick={() => setShowCompleted(!showCompleted)}
            className="w-full flex items-center justify-between text-slate-500 hover:text-slate-500 text-xs font-semibold py-1 px-1 border-t border-zinc-900/50"
          >
            <span>Completed History ({completed.length})</span>
            {showCompleted ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          
          {showCompleted && (
            <div className="space-y-2 mt-3 animate-fade-in">
              {completed.map((item) => {
                const Icon = TYPE_ICONS[item.type] ?? Info
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-zinc-900/20 border border-zinc-900 text-slate-500 flex gap-2.5 items-start"
                  >
                    <div className="w-7 h-7 rounded-lg bg-zinc-900 flex items-center justify-center text-slate-500 shrink-0">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-slate-500 text-xs font-semibold leading-none flex items-center gap-1">
                        {TYPE_LABELS[item.type]}
                        <span className="text-[10px] bg-zinc-900 text-slate-500 px-1.5 py-0.5 rounded-full font-bold">
                          Done
                        </span>
                      </p>
                      {item.notes && (
                        <p className="text-[11px] text-slate-500 mt-1 pl-0.5 italic border-l border-zinc-900 leading-normal">
                          {item.notes}
                        </p>
                      )}
                      {item.completed_at && (
                        <p className="text-[9px] text-slate-500 mt-1">
                          Done {new Date(item.completed_at).toLocaleDateString()} at {new Date(item.completed_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                        </p>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Dialog for Scheduling new followup */}
      <CreateFollowUpDialog
        leadId={leadId}
        properties={properties}
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
      />
    </div>
  )
}
