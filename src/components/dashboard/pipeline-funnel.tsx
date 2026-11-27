import Link from 'next/link'
import type { PipelineStage } from '@/modules/dashboard/queries'

export default function PipelineFunnel({ stages }: { stages: PipelineStage[] }) {
  const total = stages.reduce((sum, s) => sum + s.count, 0)

  if (total === 0) {
    return (
      <div className="glass-card rounded-2xl p-5">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">Pipeline</p>
        <p className="text-slate-500 text-sm text-center py-4">No active leads in pipeline</p>
      </div>
    )
  }

  return (
    <div className="glass-card rounded-2xl p-5">
      <div className="flex items-center justify-between mb-4">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Active Pipeline</p>
        <span className="text-xs text-slate-500">{total} leads</span>
      </div>

      <div className="space-y-2.5">
        {stages.map((stage) => {
          const pct = total > 0 ? Math.round((stage.count / total) * 100) : 0
          return (
            <Link
              key={stage.status}
              href={`/leads?status=${stage.status}`}
              className="block group"
            >
              <div className="flex items-center gap-3">
                {/* Label */}
                <p className="text-xs text-slate-600 w-24 shrink-0 group-hover:text-slate-900 transition-colors">
                  {stage.label}
                </p>

                {/* Bar */}
                <div className="flex-1 bg-slate-200 rounded-full h-2 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${stage.color}`}
                    style={{ width: `${Math.max(pct, 2)}%` }}
                  />
                </div>

                {/* Count */}
                <div className="flex items-center gap-1.5 w-12 justify-end">
                  <span className="text-slate-900 font-bold text-sm">{stage.count}</span>
                  {pct > 0 && (
                    <span className="text-slate-600 text-[10px]">{pct}%</span>
                  )}
                </div>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
