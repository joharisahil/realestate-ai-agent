'use client'

import { useState } from 'react'
import { CheckCircle2, ClipboardList, FileText, Lightbulb, ListChecks } from 'lucide-react'
import type { CallAnalysis } from '@/services/ai/analysis.service'

type TabKey = 'overview' | 'transcript' | 'requirements' | 'actions'

const TABS: Array<{ id: TabKey; label: string; icon: typeof FileText }> = [
  { id: 'overview', label: 'Overview', icon: FileText },
  { id: 'transcript', label: 'Transcript', icon: ClipboardList },
  { id: 'requirements', label: 'Requirements', icon: ListChecks },
  { id: 'actions', label: 'Recommended Actions', icon: Lightbulb },
]

export default function LeadAiTabs({ analysis, transcript }: { analysis: CallAnalysis | null; transcript: string | null }) {
  const [activeTab, setActiveTab] = useState<TabKey>('overview')

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div role="tablist" aria-label="AI call analysis" className="flex gap-1 overflow-x-auto border-b border-slate-200 px-3 pt-3 sm:px-5">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`ai-tab-${id}`}
            aria-selected={activeTab === id}
            aria-controls={`ai-panel-${id}`}
            onClick={() => setActiveTab(id)}
            className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${activeTab === id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`ai-panel-${activeTab}`} aria-labelledby={`ai-tab-${activeTab}`} className="min-h-36 p-4 sm:p-5">
        {activeTab === 'overview' && (
          analysis ? (
            <div className="space-y-4">
              <div>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Buying Signals</h3>
                {analysis.buying_signals.length ? (
                  <ul className="space-y-1.5">
                    {analysis.buying_signals.map((signal, index) => <li key={`${signal}-${index}`} className="flex gap-2 text-sm text-slate-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{signal}</li>)}
                  </ul>
                ) : <p className="text-sm text-slate-500">No buying signals identified.</p>}
              </div>
              {analysis.lead_score.reason && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{analysis.lead_score.reason}</p>}
            </div>
          ) : <p className="text-sm text-slate-500">AI analysis will appear here after the call is processed.</p>
        )}

        {activeTab === 'transcript' && (
          transcript
            ? <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{transcript}</p>
            : <p className="text-sm text-slate-500">No transcript is available yet.</p>
        )}

        {activeTab === 'requirements' && (
          analysis ? (
            <dl className="grid gap-4 sm:grid-cols-2">
              {[
                ['Property type', analysis.requirements.property_type],
                ['Configuration', analysis.requirements.configuration],
                ['Budget minimum', analysis.requirements.budget_min == null ? null : `₹${analysis.requirements.budget_min.toLocaleString('en-IN')}`],
                ['Budget maximum', analysis.requirements.budget_max == null ? null : `₹${analysis.requirements.budget_max.toLocaleString('en-IN')}`],
                ['Location', analysis.requirements.location],
                ['Timeline', analysis.requirements.timeline],
                ['Financing needed', analysis.requirements.financing_needed == null ? null : analysis.requirements.financing_needed ? 'Yes' : 'No'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="mt-1 text-sm font-medium text-slate-800">{value || 'Not specified'}</dd>
                </div>
              ))}
            </dl>
          ) : <p className="text-sm text-slate-500">Customer requirements are unavailable until AI analysis completes.</p>
        )}

        {activeTab === 'actions' && (
          analysis ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
                <h3 className="mb-1 flex items-center gap-2 text-xs font-semibold text-blue-800"><Lightbulb className="h-4 w-4" />Recommended next step</h3>
                <p className="text-sm text-blue-900">{analysis.recommended_next_action}</p>
              </div>
              <p className="text-sm text-slate-600">Suggested follow-up: <span className="font-semibold text-slate-900">{analysis.suggested_followup_days} {analysis.suggested_followup_days === 1 ? 'day' : 'days'}</span></p>
            </div>
          ) : <p className="text-sm text-slate-500">Recommended actions will appear after AI analysis completes.</p>
        )}
      </div>
    </section>
  )
}
