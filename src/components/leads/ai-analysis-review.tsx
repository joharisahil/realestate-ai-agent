'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Loader2, Save } from 'lucide-react'
import { approveAiAnalysis } from '@/modules/leads/actions'
import { usePendingActionsGuard } from '@/components/leads/pending-actions-resolver'

type Requirements = {
  property_type?: string | null
  configuration?: string | null
  budget_min?: number | null
  budget_max?: number | null
  location?: string | null
  timeline?: string | null
  financing_needed?: boolean | null
}

const INPUT_CLASS = 'mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100'

export default function AiAnalysisReview({
  callId,
  leadStatus,
  requirements,
}: {
  callId: string
  leadStatus: string
  requirements: Requirements
}) {
  const router = useRouter()
  const guard = usePendingActionsGuard()
  const [configuration, setConfiguration] = useState(requirements.configuration ?? '')
  const [location, setLocation] = useState(requirements.location ?? '')
  const [budgetMin, setBudgetMin] = useState(requirements.budget_min == null ? '' : String(requirements.budget_min))
  const [budgetMax, setBudgetMax] = useState(requirements.budget_max == null ? '' : String(requirements.budget_max))
  const [newStatus, setNewStatus] = useState(leadStatus)
  const [isSaving, setIsSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null)

  const handleApprove = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFeedback(null)

    const min = budgetMin.trim() ? Number(budgetMin) : null
    const max = budgetMax.trim() ? Number(budgetMax) : null
    if ((min !== null && (!Number.isFinite(min) || min < 0)) || (max !== null && (!Number.isFinite(max) || max < 0))) {
      setFeedback({ success: false, message: 'Enter valid non-negative budget values.' })
      return
    }
    if (min !== null && max !== null && min > max) {
      setFeedback({ success: false, message: 'Minimum budget cannot exceed maximum budget.' })
      return
    }

    guard(async () => {
      setIsSaving(true)
      try {
        const result = await approveAiAnalysis(callId, {
          ...requirements,
          configuration: configuration.trim() || null,
          location: location.trim() || null,
          budget_min: min,
          budget_max: max,
        }, newStatus)

        if (!result.success) {
          setFeedback({ success: false, message: result.error })
          return
        }

        setFeedback({ success: true, message: result.message || 'AI analysis approved.' })
        router.refresh()
      } catch (error) {
        setFeedback({ success: false, message: error instanceof Error ? error.message : 'Could not approve AI analysis.' })
      } finally {
        setIsSaving(false)
      }
    })
  }

  return (
    <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/80 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-700">!</span>
        <div>
          <h3 className="text-sm font-semibold text-amber-950">AI analysis pending review</h3>
          <p className="mt-1 text-xs leading-5 text-amber-900">Please verify the extracted requirements and approve them before proceeding with follow-up actions.</p>
        </div>
      </div>

      <form onSubmit={handleApprove} className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-700">
            Configuration
            <input value={configuration} onChange={event => setConfiguration(event.target.value)} placeholder="e.g. 3BHK" className={INPUT_CLASS} />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Location
            <input value={location} onChange={event => setLocation(event.target.value)} placeholder="Preferred area" className={INPUT_CLASS} />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Minimum budget (₹)
            <input type="number" min="0" value={budgetMin} onChange={event => setBudgetMin(event.target.value)} placeholder="Not specified" className={INPUT_CLASS} />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Maximum budget (₹)
            <input type="number" min="0" value={budgetMax} onChange={event => setBudgetMax(event.target.value)} placeholder="Not specified" className={INPUT_CLASS} />
          </label>
        </div>

        <div className="flex flex-col gap-3 border-t border-amber-200 pt-4 sm:flex-row sm:items-end sm:justify-between">
          <label className="w-full text-xs font-medium text-slate-700 sm:max-w-xs">
            Lead status after approval
            <select value={newStatus} onChange={event => setNewStatus(event.target.value)} className={INPUT_CLASS}>
              <option value="new">New</option>
              <option value="contacted">Contacted</option>
              <option value="interested">Interested</option>
              <option value="site_visit_scheduled">Site Visit Scheduled</option>
              <option value="site_visit_done">Site Visit Done</option>
              <option value="negotiation">Negotiation</option>
              <option value="converted">Converted</option>
              <option value="lost">Lost</option>
              <option value="junk">Junk</option>
            </select>
          </label>
          <button type="submit" disabled={isSaving} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {isSaving ? 'Saving review…' : 'Approve & Save Requirements'}
          </button>
        </div>

        {feedback && (
          <p role="status" className={`flex items-center gap-2 text-xs ${feedback.success ? 'text-emerald-700' : 'text-rose-700'}`}>
            {feedback.success && <CheckCircle2 className="h-4 w-4" />}{feedback.message}
          </p>
        )}
      </form>
    </div>
  )
}
