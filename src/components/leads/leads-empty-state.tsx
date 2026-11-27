import Link from 'next/link'
import { UserPlus } from 'lucide-react'

export default function LeadsEmptyState() {
  return (
    <div className="glass-card rounded-2xl p-10 flex flex-col items-center justify-center text-center gap-4">
      <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center">
        <UserPlus className="w-8 h-8 text-rose-400" />
      </div>
      <div>
        <p className="text-slate-900 font-semibold">No leads yet</p>
        <p className="text-slate-500 text-sm mt-1 max-w-xs">
          Add your first lead manually or set up lead source integrations to auto-capture leads.
        </p>
      </div>
      <Link
        href="/leads/new"
        className="gradient-brand text-white font-semibold rounded-xl px-6 py-2.5 text-sm active:scale-95 transition-all"
      >
        Add First Lead
      </Link>
    </div>
  )
}
