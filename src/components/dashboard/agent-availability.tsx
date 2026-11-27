import { getInitials } from '@/lib/utils'
import type { AgentStat } from '@/modules/dashboard/queries'

export default function AgentAvailability({ agents }: { agents: AgentStat[] }) {
  if (!agents.length) return null

  const available = agents.filter(a => a.is_available).length

  return (
    <div className="glass-card rounded-2xl p-5">
      <div className="flex items-center justify-between mb-4">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Team</p>
        <span className="text-xs text-slate-500">
          <span className="text-emerald-400 font-semibold">{available}</span>/{agents.length} available
        </span>
      </div>

      <div className="space-y-2.5">
        {agents.map((agent) => (
          <div key={agent.id} className="flex items-center gap-3">
            {/* Avatar with availability ring */}
            <div className="relative shrink-0">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center text-white text-[10px] font-bold">
                {getInitials(agent.full_name)}
              </div>
              <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-zinc-900 ${
                agent.is_available ? 'bg-emerald-400' : 'bg-zinc-600'
              }`} />
            </div>

            {/* Name */}
            <p className="flex-1 text-sm text-slate-700 truncate">{agent.full_name}</p>

            {/* Active leads badge */}
            {agent.lead_count > 0 && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400">
                {agent.lead_count} leads
              </span>
            )}

            {/* Status */}
            <span className={`text-[10px] font-medium ${
              agent.is_available ? 'text-emerald-400' : 'text-slate-500'
            }`}>
              {agent.is_available ? 'Available' : 'Busy'}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
