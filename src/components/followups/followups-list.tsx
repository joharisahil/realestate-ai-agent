'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  Calendar, Clock, Check, Loader2, Trash2,
  Phone, MessageSquare, Mail, Eye, Info,
  ChevronRight, ArrowUpRight
} from 'lucide-react'
import {
  completeFollowUpAction,
  snoozeFollowUpAction,
  deleteFollowUpAction
} from '@/modules/followups/actions'
import type { FollowUpDetail, FollowUpStats } from '@/modules/followups/queries'

const TYPE_ICONS: Record<string, any> = {
  call: Phone,
  whatsapp: MessageSquare,
  email: Mail,
  site_visit: Eye,
  other: Info,
}

const TYPE_LABELS: Record<string, string> = {
  call: 'Call',
  whatsapp: 'WhatsApp',
  email: 'Email',
  site_visit: 'Site Visit',
  other: 'Task',
}

export default function FollowUpsList({
  initialFollowups,
  stats,
}: {
  initialFollowups: FollowUpDetail[]
  stats: FollowUpStats
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const activeTab = searchParams.get('timeframe') || 'today'

  // Loading states per item ID
  const [actionLoading, setActionLoading] = useState<Record<string, string | boolean>>({})
  
  // Snooze panel active state
  const [snoozeActiveId, setSnoozeActiveId] = useState<string | null>(null)
  const [snoozeDate, setSnoozeDate] = useState('')

  // Completion outcome panel active state
  const [completeActiveId, setCompleteActiveId] = useState<string | null>(null)
  const [outcomeNotes, setOutcomeNotes] = useState('')

  const handleTabChange = (tab: string) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('timeframe', tab)
    router.push(`/followups?${params.toString()}`)
  }

  const handleComplete = async (id: string) => {
    setActionLoading((prev) => ({ ...prev, [id]: 'completing' }))
    const result = await completeFollowUpAction({
      id,
      outcome_notes: outcomeNotes,
    })
    if (result.success) {
      setCompleteActiveId(null)
      setOutcomeNotes('')
      router.refresh()
    }
    setActionLoading((prev) => ({ ...prev, [id]: false }))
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

  const getDueColor = (dueAtStr: string, status: string) => {
    if (status === 'completed') return 'text-zinc-500 bg-zinc-900 border-zinc-800'
    const due = new Date(dueAtStr)
    const now = new Date()
    if (due < now) return 'text-rose-400 bg-rose-500/10 border-rose-500/20'
    
    // Check if today
    const isToday = due.toDateString() === now.toDateString()
    if (isToday) return 'text-amber-400 bg-amber-500/10 border-amber-500/20'
    
    return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
  }

  const formatDue = (dueAtStr: string, status: string) => {
    if (status === 'completed') {
      return `Completed`
    }
    const due = new Date(dueAtStr)
    const now = new Date()
    
    const formatted = due.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })

    if (due < now) {
      return `Overdue · ${formatted}`
    }
    if (due.toDateString() === now.toDateString()) {
      return `Today at ${due.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    }
    return formatted
  }

  const TABS = [
    { key: 'overdue', label: 'Overdue', count: stats.overdue, badgeColor: 'bg-rose-500/30 text-rose-300' },
    { key: 'today', label: 'Today', count: stats.today, badgeColor: 'bg-amber-500/30 text-amber-300' },
    { key: 'upcoming', label: 'Upcoming', count: stats.upcoming, badgeColor: 'bg-emerald-500/30 text-emerald-300' },
    { key: 'completed', label: 'Completed', count: stats.completed, badgeColor: 'bg-zinc-850 text-zinc-400' },
  ]

  return (
    <div className="space-y-4">
      {/* ── Tabs ──────────────────────────────────────── */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.key
          return (
            <button
              key={tab.key}
              onClick={() => handleTabChange(tab.key)}
              className={`flex-shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold transition-all border ${
                isActive
                  ? 'bg-rose-500/25 text-rose-300 border-rose-500/30 shadow-glow-rose'
                  : 'text-zinc-400 bg-zinc-900/60 border-zinc-850 hover:text-zinc-200'
              }`}
            >
              {tab.label}
              {tab.count > 0 && (
                <span className={`text-[10px] rounded-full px-1.5 py-0.5 font-bold ${
                  isActive ? 'bg-rose-500/30 text-rose-300' : tab.badgeColor
                }`}>
                  {tab.count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* ── Follow-up List ────────────────────────────── */}
      {initialFollowups.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center flex flex-col items-center justify-center gap-3">
          <div className="w-12 h-12 rounded-full bg-zinc-900 flex items-center justify-center text-xl">
            🎉
          </div>
          <div>
            <p className="text-white font-semibold text-sm">All clear here!</p>
            <p className="text-zinc-500 text-xs mt-1">
              {activeTab === 'overdue'
                ? 'No overdue follow-ups. Great job keeping up!'
                : activeTab === 'today'
                ? 'No follow-ups scheduled for today.'
                : activeTab === 'upcoming'
                ? 'No upcoming follow-ups scheduled.'
                : 'No completed follow-ups recorded yet.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          {initialFollowups.map((item) => {
            const Icon = TYPE_ICONS[item.type] ?? Info
            const isSnoozing = snoozeActiveId === item.id
            const isCompleting = completeActiveId === item.id
            const currentLoading = actionLoading[item.id]

            return (
              <div
                key={item.id}
                className="glass-card rounded-2xl p-4 flex flex-col gap-3 hover:border-zinc-700/40 transition-colors"
              >
                {/* Header: Lead Name + Status */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-850 flex items-center justify-center text-zinc-400 shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <Link
                        href={`/leads/${item.leads.id}`}
                        className="text-white font-semibold text-sm flex items-center gap-1 hover:text-rose-400 transition-colors group"
                      >
                        <span className="truncate">{item.leads.full_name}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500 group-hover:text-rose-400 shrink-0 opacity-0 group-hover:opacity-100 transition-all -translate-y-0.5" />
                      </Link>
                      
                      <div className="flex items-center gap-2 mt-0.5 text-xs text-zinc-500">
                        <span>{TYPE_LABELS[item.type]}</span>
                        <span>·</span>
                        <span className={`font-semibold ${
                          item.leads.priority === 'hot' ? 'text-amber-400' : 'text-zinc-500'
                        }`}>
                          {item.leads.priority.toUpperCase()}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right side status badge */}
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${getDueColor(item.due_at, item.status)}`}>
                    {formatDue(item.due_at, item.status)}
                  </span>
                </div>

                {/* Notes Body */}
                {item.notes && !isSnoozing && !isCompleting && (
                  <div className="bg-zinc-950/40 rounded-xl p-3 border border-zinc-900/50 text-zinc-300 text-xs whitespace-pre-wrap leading-relaxed">
                    {item.notes}
                  </div>
                )}

                {/* Completion outcome notes when complete */}
                {item.status === 'completed' && item.completed_at && (
                  <div className="text-[10px] text-zinc-500 pl-1">
                    Completed by {item.profiles?.full_name || 'Agent'} on {new Date(item.completed_at).toLocaleDateString()} at {new Date(item.completed_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  </div>
                )}

                {/* Inline Snooze Panel */}
                {isSnoozing && (
                  <div className="p-3 bg-zinc-950 rounded-xl border border-zinc-800 space-y-2 animate-fade-in">
                    <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">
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

                {/* Inline Completion Panel */}
                {isCompleting && (
                  <div className="p-3 bg-zinc-950 rounded-xl border border-zinc-800 space-y-2 animate-fade-in">
                    <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">
                      Add Outcome Notes
                    </p>
                    <textarea
                      placeholder="e.g. Discussed budget. Scheduled property site visit for Saturday."
                      value={outcomeNotes}
                      onChange={(e) => setOutcomeNotes(e.target.value)}
                      className="input-field text-xs py-2 h-16 resize-none w-full"
                    />
                    <div className="flex justify-end gap-2 mt-1">
                      <button
                        onClick={() => setCompleteActiveId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs bg-zinc-900 border border-zinc-850 hover:bg-zinc-800 text-zinc-400 font-semibold"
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
                    </div>
                  </div>
                )}

                {/* Actions Footer row */}
                {item.status === 'pending' && !isSnoozing && !isCompleting && (
                  <div className="flex items-center justify-between border-t border-zinc-900 pt-3 mt-1">
                    <a
                      href={`tel:${item.leads.phone}`}
                      className="text-xs text-emerald-400 hover:text-emerald-300 font-semibold flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-emerald-500/5 transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call Lead
                    </a>

                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setCompleteActiveId(item.id)
                          setSnoozeActiveId(null)
                        }}
                        className="text-xs text-white bg-zinc-800 hover:bg-zinc-700 font-semibold px-3 py-1.5 rounded-xl border border-zinc-750 flex items-center gap-1 active:scale-95 transition-all"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Complete
                      </button>
                      <button
                        onClick={() => {
                          setSnoozeActiveId(item.id)
                          setCompleteActiveId(null)
                          const defaultSnooze = new Date(new Date(item.due_at).getTime() + 24 * 60 * 60 * 1000)
                          const tzOffset = defaultSnooze.getTimezoneOffset() * 60000
                          const localISOTime = new Date(defaultSnooze.getTime() - tzOffset).toISOString().slice(0, 16)
                          setSnoozeDate(localISOTime)
                        }}
                        className="text-xs text-zinc-400 bg-zinc-900 border border-zinc-850 hover:text-white hover:bg-zinc-800 font-semibold px-3 py-1.5 rounded-xl flex items-center gap-1 active:scale-95 transition-all"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        Snooze
                      </button>
                      <button
                        onClick={() => handleDelete(item.id)}
                        className="text-xs text-zinc-600 hover:text-rose-400 font-semibold p-1.5 rounded-xl hover:bg-rose-500/5 transition-all"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
