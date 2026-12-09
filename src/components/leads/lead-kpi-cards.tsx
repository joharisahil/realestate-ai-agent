import { BadgeCheck, Flame, Users, UserPlus } from 'lucide-react'
import type { LeadsStats } from '@/modules/leads/queries'

const KPI_CONFIG = [
  { key: 'total', label: 'Total Leads', icon: Users, tone: 'bg-blue-50 text-blue-700' },
  { key: 'new', label: 'New', icon: UserPlus, tone: 'bg-sky-50 text-sky-700' },
  { key: 'hot', label: 'Hot', icon: Flame, tone: 'bg-orange-50 text-orange-700' },
  { key: 'converted', label: 'Converted', icon: BadgeCheck, tone: 'bg-emerald-50 text-emerald-700' },
] as const

export default function LeadKpiCards({ stats }: { stats: LeadsStats }) {
  return (
    <section aria-label="Lead metrics" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {KPI_CONFIG.map(({ key, label, icon: Icon, tone }) => (
        <div key={key} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{stats[key].toLocaleString()}</p>
            </div>
            <span className={`grid h-9 w-9 place-items-center rounded-lg ${tone}`}><Icon className="h-4 w-4" aria-hidden="true" /></span>
          </div>
        </div>
      ))}
    </section>
  )
}
