import Link from 'next/link'
import { CalendarDays, Phone, Send, UserRound } from 'lucide-react'
import type { LifecycleSummary } from '@/modules/leads/lifecycle-queries'

function dateLabel(value: string | null | undefined) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
  })
}

export default function LifecycleCard({ lifecycle, leadId, href = true }: {
  lifecycle: LifecycleSummary
  leadId: string
  href?: boolean
}) {
  const content = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">Lifecycle #{lifecycle.lifecycle_number}</p>
          <span className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ${lifecycle.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700'}`}>
            {lifecycle.status}
          </span>
        </div>
        {href && <span className="text-xs font-medium text-blue-600">View Detail</span>}
      </div>
      <div className="mt-4 grid gap-3 text-xs text-slate-600 sm:grid-cols-3">
        <p className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5 text-slate-400" />Started {dateLabel(lifecycle.created_at)}</p>
        <p className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5 text-slate-400" />Ended {dateLabel(lifecycle.end_date)}</p>
        <p className="flex items-center gap-1.5"><UserRound className="h-3.5 w-3.5 text-slate-400" />{lifecycle.agent?.full_name || 'Agent not recorded'}</p>
      </div>
      <div className="mt-4 flex flex-wrap gap-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{lifecycle.calls_count ?? 0} calls</span>
        <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />{lifecycle.followups_count ?? 0} follow-ups</span>
        <span className="inline-flex items-center gap-1.5"><Send className="h-3.5 w-3.5" />{lifecycle.property_shares_count ?? 0} shares</span>
      </div>
    </>
  )
  const className = 'block rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-200 hover:shadow-md'
  return href ? <Link href={`/leads/${leadId}/history/${lifecycle.id}`} className={className}>{content}</Link> : <article className={className}>{content}</article>
}
