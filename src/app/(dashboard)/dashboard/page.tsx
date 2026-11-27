import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import {
  UserPlus, Users, TrendingUp, Flame,
  Clock, CheckCircle2, AlertCircle, Phone,
  CalendarCheck, BarChart3,
} from 'lucide-react'
import StatCard from '@/components/dashboard/stat-card'
import PipelineFunnel from '@/components/dashboard/pipeline-funnel'
import RecentLeadsFeed from '@/components/dashboard/recent-leads-feed'
import AgentAvailability from '@/components/dashboard/agent-availability'
import {
  getDashboardStats,
  getPipelineData,
  getRecentLeads,
  getAgentStats,
} from '@/modules/dashboard/queries'

export const revalidate = 60 // Refresh every 60s

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Get profile + org
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, full_name, organization_id, role')
    .eq('id', user.id)
    .single() as { data: { id: string; full_name: string; organization_id: string; role: string } | null }

  if (!profile) redirect('/login')

  const orgId = profile.organization_id

  // Fetch all dashboard data in parallel
  const [stats, pipeline, recentLeads, agents] = await Promise.all([
    getDashboardStats(orgId),
    getPipelineData(orgId),
    getRecentLeads(orgId, 5),
    getAgentStats(orgId),
  ])

  // Get first name for greeting
  const firstName = profile.full_name.split(' ')[0]
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="space-y-5 animate-fade-in-up">

      {/* ── Greeting ──────────────────────────────────── */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {greeting}, {firstName} 👋
        </h1>
        <p className="text-slate-500 text-sm mt-0.5">
          Here&apos;s what&apos;s happening with your leads today
        </p>
      </div>

      {/* ── Quick Actions ─────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/leads/new"
          className="glass-card bg-white border border-slate-200 shadow-sm rounded-2xl p-4 flex items-center gap-3 hover:border-blue-200 transition-all active:scale-[0.98] group"
        >
          <div className="w-10 h-10 rounded-xl gradient-brand flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
            <UserPlus className="w-5 h-5 text-white" />
          </div>
          <div>
            <p className="text-slate-900 font-semibold text-sm">Add Lead</p>
            <p className="text-slate-500 text-xs">Manual entry</p>
          </div>
        </Link>

        <Link
          href="/leads"
          className="glass-card bg-white border border-slate-200 shadow-sm rounded-2xl p-4 flex items-center gap-3 hover:border-slate-300 transition-all active:scale-[0.98] group"
        >
          <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center shrink-0 group-hover:bg-slate-200 transition-colors">
            <Users className="w-5 h-5 text-slate-600" />
          </div>
          <div>
            <p className="text-slate-900 font-semibold text-sm">All Leads</p>
            <p className="text-slate-500 text-xs">{stats.leadsTotal} total</p>
          </div>
        </Link>
      </div>

      {/* ── Today's KPIs ──────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3">
        <StatCard
          label="Leads Today"
          value={stats.leadsToday}
          icon={TrendingUp}
          accent="rose"
          subtext={`${stats.leadsThisWeek} this week`}
        />
        <StatCard
          label="Hot Leads"
          value={stats.hotLeads}
          icon={Flame}
          accent="amber"
          subtext="Need attention"
        />
        <StatCard
          label="New"
          value={stats.newLeads}
          icon={AlertCircle}
          accent="blue"
          subtext="Uncontacted"
        />
        <StatCard
          label="Converted"
          value={stats.convertedThisMonth}
          icon={CheckCircle2}
          accent="emerald"
          subtext="This month"
        />
      </div>

      {/* ── Conversion Rate Bar ───────────────────────── */}
      {(stats.convertedThisMonth > 0 || stats.lostThisMonth > 0) && (
        <div className="glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Conversion Rate
            </p>
            <span className="text-2xl font-bold text-slate-900">{stats.conversionRate}%</span>
          </div>
          <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-rose-500 to-emerald-500 transition-all duration-700"
              style={{ width: `${stats.conversionRate}%` }}
            />
          </div>
          <div className="flex justify-between mt-2 text-xs text-slate-500">
            <span>✅ {stats.convertedThisMonth} converted</span>
            <span>❌ {stats.lostThisMonth} lost</span>
          </div>
        </div>
      )}

      {/* ── Overdue Follow-ups Alert ──────────────────── */}
      {stats.overdueFollowUps > 0 && (
        <Link
          href="/followups"
          className="flex items-center gap-3 rounded-2xl p-4 bg-amber-500/10 border border-amber-500/25 hover:border-amber-500/40 transition-all"
        >
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="flex-1">
            <p className="text-amber-300 font-semibold text-sm">
              {stats.overdueFollowUps} overdue follow-up{stats.overdueFollowUps !== 1 ? 's' : ''}
            </p>
            <p className="text-amber-500/70 text-xs">Tap to review and action</p>
          </div>
          <span className="text-amber-400 text-sm">→</span>
        </Link>
      )}

      {/* ── Pipeline Funnel ───────────────────────────── */}
      <PipelineFunnel stages={pipeline} />

      {/* ── Recent Leads ──────────────────────────────── */}
      <RecentLeadsFeed leads={recentLeads} />

      {/* ── Agent Availability ────────────────────────── */}
      {agents.length > 0 && <AgentAvailability agents={agents} />}

      {/* ── Monthly Summary ───────────────────────────── */}
      <div className="glass-card rounded-2xl p-5">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">
          This Month
        </p>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div>
            <p className="text-2xl font-bold text-slate-900">{stats.leadsThisMonth}</p>
            <p className="text-slate-500 text-xs mt-1">Leads</p>
          </div>
          <div className="border-x border-slate-200">
            <p className="text-2xl font-bold text-emerald-400">{stats.convertedThisMonth}</p>
            <p className="text-slate-500 text-xs mt-1">Converted</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-slate-900">{stats.conversionRate}%</p>
            <p className="text-slate-500 text-xs mt-1">Rate</p>
          </div>
        </div>
      </div>

    </div>
  )
}
