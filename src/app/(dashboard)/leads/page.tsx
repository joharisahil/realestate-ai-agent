import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { Plus, Search, Filter } from 'lucide-react'
import LeadCard from '@/components/leads/lead-card'
import LeadsEmptyState from '@/components/leads/leads-empty-state'

interface LeadsPageProps {
  searchParams: Promise<{ status?: string; source?: string; q?: string }>
}

export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { status, source, q } = await searchParams

  // Get profile for org
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .single() as { data: { organization_id: string } | null }

  if (!profile) redirect('/login')

  // Fetch leads with assigned agent info
  let query = supabase
    .from('leads')
    .select(`
      id, full_name, phone, email, source, status, priority,
      interested_in, budget_min, budget_max, location_preference,
      created_at, assigned_to,
      profiles:assigned_to ( full_name, avatar_url )
    `)
    .eq('organization_id', profile.organization_id)
    .order('created_at', { ascending: false })
    .limit(50)

  if (status && status !== 'all') query = query.eq('status', status)
  if (source && source !== 'all') query = query.eq('source', source)
  if (q) query = query.ilike('full_name', `%${q}%`)

  const { data: leads } = await query as { data: Array<{
    id: string; full_name: string; phone: string; email: string | null;
    source: string; status: string; priority: string;
    interested_in: string | null; budget_min: number | null;
    budget_max: number | null; location_preference: string | null;
    created_at: string; assigned_to: string | null;
    profiles: { full_name: string; avatar_url: string | null } | null;
  }> | null }

  // Status counts for filter tabs
  const { data: counts } = await supabase
    .from('leads')
    .select('status')
    .eq('organization_id', profile.organization_id) as { data: Array<{ status: string }> | null }

  const statusCounts = (counts ?? []).reduce<Record<string, number>>((acc, l) => {
    acc[l.status] = (acc[l.status] ?? 0) + 1
    return acc
  }, {})
  const totalLeads = counts?.length ?? 0

  const STATUS_TABS = [
    { key: 'all', label: 'All', count: totalLeads },
    { key: 'new', label: 'New', count: statusCounts.new ?? 0 },
    { key: 'contacted', label: 'Contacted', count: statusCounts.contacted ?? 0 },
    { key: 'interested', label: 'Interested', count: statusCounts.interested ?? 0 },
    { key: 'converted', label: 'Converted', count: statusCounts.converted ?? 0 },
  ]

  const activeStatus = status ?? 'all'

  return (
    <div className="space-y-4 animate-fade-in-up">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Leads</h1>
          <p className="text-zinc-500 text-sm mt-0.5">{totalLeads} total leads</p>
        </div>
        <Link
          href="/leads/new"
          className="gradient-brand text-white font-semibold rounded-xl px-4 py-2.5 text-sm flex items-center gap-2 active:scale-95 transition-all shadow-glow-rose"
        >
          <Plus className="w-4 h-4" />
          Add Lead
        </Link>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {STATUS_TABS.map((tab) => (
          <Link
            key={tab.key}
            href={tab.key === 'all' ? '/leads' : `/leads?status=${tab.key}`}
            className={`flex-shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium transition-all ${
              activeStatus === tab.key
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                : 'text-zinc-400 bg-zinc-900/60 border border-zinc-800 hover:text-zinc-200'
            }`}
          >
            {tab.label}
            {tab.count > 0 && (
              <span className={`text-[10px] rounded-full px-1.5 py-0.5 font-bold ${
                activeStatus === tab.key ? 'bg-rose-500/30 text-rose-300' : 'bg-zinc-800 text-zinc-400'
              }`}>
                {tab.count}
              </span>
            )}
          </Link>
        ))}
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
        <form method="GET" action="/leads">
          {status && <input type="hidden" name="status" value={status} />}
          <input
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Search leads by name..."
            className="input-field pl-10"
          />
        </form>
      </div>

      {/* Leads List */}
      {!leads || leads.length === 0 ? (
        <LeadsEmptyState />
      ) : (
        <div className="space-y-3">
          {leads.map((lead) => (
            <LeadCard key={lead.id} lead={lead} />
          ))}
        </div>
      )}
    </div>
  )
}
