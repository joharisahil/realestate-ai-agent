import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getReportsSummary } from '@/modules/reports/queries'
import {
  TrendingUp, Users, PhoneCall, Flame, 
  Map, BarChart3, ChevronRight, Award, Clock
} from 'lucide-react'
import Link from 'next/link'

export const revalidate = 60 // Revalidate reports every minute

export default async function ReportsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Get agent profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id, role')
    .eq('id', user.id)
    .single() as { data: { organization_id: string; role: string } | null }

  if (!profile) redirect('/login')

  // Fetch all reports summary statistics
  const summary = await getReportsSummary(profile.organization_id)

  return (
    <div className="space-y-6 animate-fade-in-up">
      
      {/* ── Header ────────────────────────────────────────────── */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Reports &amp; Insights</h1>
          <p className="text-slate-500 text-sm mt-0.5">Realtime CRM and agent productivity statistics</p>
        </div>

        <span className="text-[10px] font-semibold px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20">
          Auto-updates every 60s
        </span>
      </div>

      {/* ── Top Level KPIs Grid ────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        
        {/* KPI 1 */}
        <div className="glass-card rounded-2xl p-4.5 border border-slate-200 bg-white shadow-sm relative overflow-hidden flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0 border border-blue-500/20">
            <Users className="w-5.5 h-5.5" />
          </div>
          <div>
            <p className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Total Leads</p>
            <p className="text-2xl font-extrabold text-slate-900 mt-0.5">{summary.total_leads}</p>
          </div>
        </div>

        {/* KPI 2 */}
        <div className="glass-card rounded-2xl p-4.5 border border-slate-200 bg-white shadow-sm relative overflow-hidden flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-rose-500/10 text-rose-400 flex items-center justify-center shrink-0 border border-rose-500/20">
            <Flame className="w-5.5 h-5.5" />
          </div>
          <div>
            <p className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Hot Leads</p>
            <p className="text-2xl font-extrabold text-rose-455 mt-0.5">{summary.temperatures.hot}</p>
          </div>
        </div>

        {/* KPI 3 */}
        <div className="glass-card rounded-2xl p-4.5 border border-slate-200 bg-white shadow-sm relative overflow-hidden flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center shrink-0 border border-purple-500/20">
            <PhoneCall className="w-5.5 h-5.5" />
          </div>
          <div>
            <p className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Total Calls</p>
            <p className="text-2xl font-extrabold text-slate-900 mt-0.5">{summary.calls.total_calls}</p>
          </div>
        </div>

        {/* KPI 4 */}
        <div className="glass-card rounded-2xl p-4.5 border border-slate-200 bg-white shadow-sm relative overflow-hidden flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/20">
            <Clock className="w-5.5 h-5.5" />
          </div>
          <div>
            <p className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Avg. Talk Time</p>
            <p className="text-2xl font-extrabold text-emerald-400 mt-0.5">{summary.calls.average_duration}s</p>
          </div>
        </div>

      </div>

      {/* ── Main Analytical Dashboard Layout ──────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* LEFT COLUMN */}
        <div className="space-y-6">
          
          {/* Section: Leads by Source */}
          <div className="glass-card rounded-2xl p-5 border border-slate-200 bg-white shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Leads by Channel Source</h2>
              <p className="text-slate-500 text-xs mt-0.5">Which channels drive the most prospects</p>
            </div>

            {summary.sources.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-sm">No lead data recorded.</div>
            ) : (
              <div className="space-y-3.5">
                {summary.sources.map((src) => (
                  <div key={src.source} className="space-y-1.5">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-700 font-medium">{src.label}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-900 font-bold">{src.count} leads</span>
                        <span className="text-slate-500 text-[10px]">({src.percentage}%)</span>
                      </div>
                    </div>

                    <div className="w-full bg-slate-100 rounded-full h-2 border border-slate-200 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${src.color} transition-all duration-500`}
                        style={{ width: `${src.percentage}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section: Call Center Diagnostics */}
          <div className="glass-card rounded-2xl p-5 border border-slate-200 bg-white shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Communications Engagement</h2>
              <p className="text-slate-500 text-xs mt-0.5">Ainvox bridged calls and direction statistics</p>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              
              <div className="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider font-bold">Outbound</span>
                <p className="text-xl font-bold text-slate-900 mt-1">{summary.calls.outbound_calls}</p>
                <p className="text-[10px] text-slate-500 mt-0.5">Calls placed</p>
              </div>

              <div className="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider font-bold">Inbound</span>
                <p className="text-xl font-bold text-rose-455 mt-1">{summary.calls.inbound_calls}</p>
                <p className="text-[10px] text-slate-500 mt-0.5">Calls answered</p>
              </div>

              <div className="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-sm">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider font-bold">Completed</span>
                <p className="text-xl font-bold text-emerald-450 mt-1">{summary.calls.completed_calls}</p>
                <p className="text-[10px] text-zinc-650 mt-0.5">Avg duration {summary.calls.average_duration}s</p>
              </div>

            </div>
          </div>

        </div>

        {/* RIGHT COLUMN */}
        <div className="space-y-6">
          
          {/* Section: Waterfall Conversion Funnel */}
          <div className="glass-card rounded-2xl p-5 border border-slate-200 bg-white shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Pipeline Conversion Funnel</h2>
              <p className="text-slate-500 text-xs mt-0.5">Waterfall conversions across business pipeline stages</p>
            </div>

            <div className="space-y-3">
              {summary.funnel.map((item, idx) => (
                <div key={item.stage} className="relative">
                  
                  {/* Stage card representation */}
                  <div className="bg-slate-50 hover:bg-slate-100 transition-colors border border-slate-200 p-3.5 rounded-2xl flex justify-between items-center gap-4 relative z-10">
                    <div className="flex items-center gap-3">
                      <span className={`w-2.5 h-2.5 rounded-full ${item.color} shrink-0`} />
                      <span className="text-xs font-semibold text-slate-700">{item.label}</span>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-medium text-slate-900">{item.count} leads</span>
                      <span className="text-slate-500 text-[10px] font-mono">({item.percentage}%)</span>
                    </div>
                  </div>

                  {/* Vertical connector graphics */}
                  {idx < summary.funnel.length - 1 && (
                    <div className="w-0.5 bg-gradient-to-b from-slate-200 to-slate-100 h-3 mx-6 my-[-1px] relative z-0" />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Section: Temperature Distribution */}
          <div className="glass-card rounded-2xl p-5 border border-slate-200 bg-white shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Prospect Quality (Temperature)</h2>
              <p className="text-slate-500 text-xs mt-0.5">Lead temperature breakdown</p>
            </div>

            {/* Custom visual progress bar bar-split */}
            <div className="space-y-4 pt-1">
              <div className="flex w-full h-3.5 rounded-full bg-slate-100 overflow-hidden border border-slate-200 shrink-0">
                {/* Hot segment */}
                <div
                  className="bg-red-500 h-full transition-all"
                  style={{
                    width: `${summary.total_leads > 0 ? (summary.temperatures.hot / summary.total_leads) * 100 : 0}%`
                  }}
                />
                {/* Warm segment */}
                <div
                  className="bg-orange-500 h-full transition-all"
                  style={{
                    width: `${summary.total_leads > 0 ? (summary.temperatures.warm / summary.total_leads) * 100 : 0}%`
                  }}
                />
                {/* Cold segment */}
                <div
                  className="bg-blue-500 h-full transition-all"
                  style={{
                    width: `${summary.total_leads > 0 ? (summary.temperatures.cold / summary.total_leads) * 100 : 0}%`
                  }}
                />
              </div>

              {/* Legend with exact count badges */}
              <div className="grid grid-cols-3 gap-2.5 text-xs font-semibold text-center">
                <div className="bg-slate-50 px-2 py-2 rounded-xl border border-slate-200 text-red-400">
                  <span>🔥 Hot</span>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{summary.temperatures.hot}</p>
                </div>
                <div className="bg-slate-50 px-2 py-2 rounded-xl border border-slate-200 text-orange-400">
                  <span>☀️ Warm</span>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{summary.temperatures.warm}</p>
                </div>
                <div className="bg-slate-50 px-2 py-2 rounded-xl border border-slate-200 text-blue-450 text-blue-400">
                  <span>❄️ Cold</span>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{summary.temperatures.cold}</p>
                </div>
              </div>
            </div>
          </div>

        </div>

      </div>

      {/* ── Agent Productivity Leaderboard ────────────────────── */}
      <div className="glass-card rounded-2xl p-5 border border-slate-200 bg-white shadow-sm space-y-4">
        <div className="flex justify-between items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Agent Conversion Leaderboard</h2>
            <p className="text-slate-500 text-xs mt-0.5">Assigned lead conversion ratios by agent</p>
          </div>
          
          <Award className="w-5 h-5 text-amber-400 shrink-0" />
        </div>

        {summary.agents.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-sm">No agents listed in this organization.</div>
        ) : (
          <div className="overflow-x-auto pr-1">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-zinc-850 text-slate-500 font-bold">
                  <th className="py-2.5 pb-3">Agent</th>
                  <th className="py-2.5 pb-3 text-center">Active Leads</th>
                  <th className="py-2.5 pb-3 text-center">Converted</th>
                  <th className="py-2.5 pb-3 text-center">Lost</th>
                  <th className="py-2.5 pb-3 text-right">Conversion Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-850/40 text-slate-700">
                {summary.agents.map((agent) => (
                  <tr key={agent.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 border border-zinc-800 bg-white flex items-center justify-center relative">
                        {agent.avatar_url ? (
                          <img src={agent.avatar_url} alt={agent.full_name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[10px] text-slate-500 font-bold">{agent.full_name.slice(0, 2).toUpperCase()}</span>
                        )}
                      </div>
                      <span className="font-semibold text-slate-900">{agent.full_name}</span>
                    </td>
                    <td className="py-3 text-center font-semibold font-mono text-zinc-350">{agent.total_leads}</td>
                    <td className="py-3 text-center text-emerald-400 font-semibold font-mono">{agent.won_leads}</td>
                    <td className="py-3 text-center text-red-400 font-semibold font-mono">{agent.lost_leads}</td>
                    <td className="py-3 text-right font-extrabold text-slate-900">
                      <span className="inline-block px-2.5 py-1 rounded bg-slate-50 border border-slate-200 font-mono">
                        {agent.conversion_rate}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  )
}
