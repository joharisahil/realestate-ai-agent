'use client'

import { useId, useState } from 'react'
import { FileText, ListChecks, MessageSquareText, Sparkles, Target } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import type { CallAnalysis } from '@/services/ai/analysis.service'

type AnalysisTab = 'overview' | 'transcript' | 'requirements' | 'actions'

interface CallRequirements {
  property_type?: string | null
  configuration?: string | null
  budget_min?: number | null
  budget_max?: number | null
  location?: string | null
  timeline?: string | null
  financing_needed?: boolean | null
}

interface CallAnalysisTabsProps {
  analysis: CallAnalysis | null
  transcript: string | null
  requirements: CallRequirements | null
}

const TABS: Array<{ id: AnalysisTab; label: string; icon: typeof Sparkles }> = [
  { id: 'overview', label: 'Overview', icon: Sparkles },
  { id: 'transcript', label: 'Transcript', icon: MessageSquareText },
  { id: 'requirements', label: 'Requirements', icon: Target },
  { id: 'actions', label: 'Recommended Actions', icon: ListChecks },
]

function Requirement({ label, value }: { label: string; value: unknown }) {
  return <div className="rounded-lg bg-slate-50 p-3"><dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-1 text-sm font-medium text-slate-800">{value == null || value === '' ? 'Not specified' : String(value)}</dd></div>
}

export default function CallAnalysisTabs({ analysis, transcript, requirements }: CallAnalysisTabsProps) {
  const [activeTab, setActiveTab] = useState<AnalysisTab>('overview')
  const instanceId = useId()
  const score = analysis?.lead_score
  const budget = requirements?.budget_min != null || requirements?.budget_max != null
    ? `${requirements?.budget_min != null ? formatCurrency(requirements.budget_min) : 'No minimum'} – ${requirements?.budget_max != null ? formatCurrency(requirements.budget_max) : 'No maximum'}`
    : null

  return <section className="mt-5 overflow-hidden rounded-xl border border-slate-200" aria-label="Call analysis">
    <div role="tablist" aria-label="Call analysis details" className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 p-1.5">
      {TABS.map(({ id, label, icon: Icon }) => {
        const selected = activeTab === id
        return <button
          key={id}
          type="button"
          role="tab"
          id={`${instanceId}-${id}-tab`}
          aria-selected={selected}
          aria-controls={`${instanceId}-${id}-panel`}
          onClick={() => setActiveTab(id)}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${selected ? 'bg-white text-blue-700 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'}`}
        ><Icon className="h-3.5 w-3.5" />{label}</button>
      })}
    </div>

    <div role="tabpanel" id={`${instanceId}-${activeTab}-panel`} aria-labelledby={`${instanceId}-${activeTab}-tab`} className="min-h-36 p-4">
      {activeTab === 'overview' && (analysis ? <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Sparkles className="h-4 w-4 text-blue-600" />AI Call Summary</h3>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{analysis.summary || 'No summary available.'}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-slate-50 p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Buying intent</p><p className="mt-1 text-sm font-semibold text-slate-900">{analysis.intent || 'Unknown'}</p></div>
          <div className="rounded-lg bg-slate-50 p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Lead score</p><p className="mt-1 text-sm font-semibold text-slate-900">{score ? `${score.score}/100 · ${score.category}` : 'Not available'}</p>{score?.reason && <p className="mt-1 text-xs text-slate-500">{score.reason}</p>}</div>
        </div>
        <div className="mt-3"><p className="text-xs font-semibold text-slate-600">Objections</p>{analysis.objections?.length ? <ul className="mt-2 flex flex-wrap gap-2">{analysis.objections.map((item, index) => <li key={`${index}-${item}`} className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">{item}</li>)}</ul> : <p className="mt-1 text-sm text-slate-500">No objections identified.</p>}</div>
      </div> : <p className="text-sm text-slate-500">AI analysis is not available for this call yet.</p>)}

      {activeTab === 'transcript' && (transcript?.trim()
        ? <div><h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><FileText className="h-4 w-4 text-blue-600" />Call Transcript</h3><p className="mt-3 max-h-[32rem] overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm leading-6 text-slate-700">{transcript}</p></div>
        : <p className="text-sm text-slate-500">No transcript available.</p>)}

      {activeTab === 'requirements' && (requirements ? <div><h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Target className="h-4 w-4 text-blue-600" />Customer Requirements</h3><dl className="mt-3 grid gap-2 sm:grid-cols-2">
        <Requirement label="Property type" value={requirements.property_type} />
        <Requirement label="Configuration" value={requirements.configuration} />
        <Requirement label="Budget" value={budget} />
        <Requirement label="Location" value={requirements.location} />
        <Requirement label="Timeline" value={requirements.timeline} />
        <Requirement label="Financing" value={requirements.financing_needed == null ? null : requirements.financing_needed ? 'Needed' : 'Not needed'} />
      </dl></div> : <p className="text-sm text-slate-500">No requirements available for this call.</p>)}

      {activeTab === 'actions' && (analysis ? <div><h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><ListChecks className="h-4 w-4 text-blue-600" />Recommended Actions</h3><div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/60 p-3"><p className="text-sm text-slate-800">{analysis.recommended_next_action || 'No next action was recommended.'}</p></div><p className="mt-3 text-xs text-slate-600">Suggested follow-up: <span className="font-semibold text-slate-900">{analysis.suggested_followup_days} {analysis.suggested_followup_days === 1 ? 'day' : 'days'}</span></p></div> : <p className="text-sm text-slate-500">Recommended actions are not available until AI analysis is complete.</p>)}
    </div>
  </section>
}
