import { createClient } from '@/lib/supabase/server'
import { applyBranchScope, getBranchContext } from '@/modules/branches/context'

export interface DashboardStats {
  leadsToday: number
  leadsThisWeek: number
  leadsThisMonth: number
  leadsTotal: number
  hotLeads: number
  newLeads: number
  contactedLeads: number
  interestedLeads: number
  convertedThisMonth: number
  lostThisMonth: number
  conversionRate: number
  pendingFollowUps: number
  overdueFollowUps: number
  agentsAvailable: number
  agentsTotal: number
}

export interface PipelineStage {
  status: string
  label: string
  count: number
  color: string
}

export interface RecentLead {
  id: string
  full_name: string
  phone: string
  source: string
  status: string
  priority: string
  created_at: string
  profiles: { full_name: string } | null
}

export interface AgentStat {
  id: string
  full_name: string
  avatar_url: string | null
  is_available: boolean
  lead_count: number
}

function emptyDashboardStats(): DashboardStats {
  return {
    leadsToday: 0, leadsThisWeek: 0, leadsThisMonth: 0, leadsTotal: 0, hotLeads: 0,
    newLeads: 0, contactedLeads: 0, interestedLeads: 0, convertedThisMonth: 0,
    lostThisMonth: 0, conversionRate: 0, pendingFollowUps: 0, overdueFollowUps: 0,
    agentsAvailable: 0, agentsTotal: 0,
  }
}

export async function getDashboardStats(organizationId: string): Promise<DashboardStats> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== organizationId) return emptyDashboardStats()

  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
  const startOfWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()

  // Fetch all leads for org (single query, compute counts client-side)
  let leadsQuery = supabase
    .from('leads')
    .select('id, status, priority, created_at, next_follow_up')
    .eq('organization_id', organizationId)
  leadsQuery = applyBranchScope(leadsQuery, branchContext) as typeof leadsQuery
  const { data: leads } = await leadsQuery as {
      data: Array<{
        id: string
        status: string
        priority: string
        created_at: string
        next_follow_up: string | null
      }> | null
    }

  const allLeads = leads ?? []

  const leadsToday = allLeads.filter(l => l.created_at >= startOfToday).length
  const leadsThisWeek = allLeads.filter(l => l.created_at >= startOfWeek).length
  const leadsThisMonth = allLeads.filter(l => l.created_at >= startOfMonth).length
  const leadsTotal = allLeads.length
  const hotLeads = allLeads.filter(l => l.priority === 'hot').length
  const newLeads = allLeads.filter(l => l.status === 'new').length
  const contactedLeads = allLeads.filter(l => l.status === 'contacted').length
  const interestedLeads = allLeads.filter(l => l.status === 'interested').length
  const convertedThisMonth = allLeads.filter(
    l => l.status === 'converted' && l.created_at >= startOfMonth
  ).length
  const lostThisMonth = allLeads.filter(
    l => l.status === 'lost' && l.created_at >= startOfMonth
  ).length

  const closedThisMonth = convertedThisMonth + lostThisMonth
  const conversionRate = closedThisMonth > 0
    ? Math.round((convertedThisMonth / closedThisMonth) * 100)
    : 0

  const pendingFollowUps = allLeads.filter(
    l => l.next_follow_up && l.next_follow_up >= now.toISOString()
  ).length
  const overdueFollowUps = allLeads.filter(
    l => l.next_follow_up && l.next_follow_up < now.toISOString()
      && !['converted', 'lost', 'junk'].includes(l.status)
  ).length

  // Agent counts
  let agentsQuery = supabase
    .from('profiles')
    .select('id, is_available')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
  agentsQuery = applyBranchScope(agentsQuery, branchContext) as typeof agentsQuery
  const { data: agents } = await agentsQuery as { data: Array<{ id: string; is_available: boolean }> | null }

  const agentsTotal = agents?.length ?? 0
  const agentsAvailable = agents?.filter(a => a.is_available).length ?? 0

  return {
    leadsToday, leadsThisWeek, leadsThisMonth, leadsTotal,
    hotLeads, newLeads, contactedLeads, interestedLeads,
    convertedThisMonth, lostThisMonth, conversionRate,
    pendingFollowUps, overdueFollowUps,
    agentsAvailable, agentsTotal,
  }
}

export async function getPipelineData(organizationId: string): Promise<PipelineStage[]> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== organizationId) return []

  let query = supabase
    .from('leads')
    .select('status')
    .eq('organization_id', organizationId)
    .not('status', 'in', '("converted","lost","junk")')
  query = applyBranchScope(query, branchContext) as typeof query
  const { data } = await query as {
      data: Array<{ status: string }> | null
    }

  const counts = (data ?? []).reduce<Record<string, number>>((acc, l) => {
    acc[l.status] = (acc[l.status] ?? 0) + 1
    return acc
  }, {})

  return [
    { status: 'new', label: 'New', count: counts.new ?? 0, color: 'bg-blue-500' },
    { status: 'contacted', label: 'Contacted', count: counts.contacted ?? 0, color: 'bg-purple-500' },
    { status: 'interested', label: 'Interested', count: counts.interested ?? 0, color: 'bg-cyan-500' },
    { status: 'site_visit_scheduled', label: 'Visit Sched.', count: counts.site_visit_scheduled ?? 0, color: 'bg-amber-500' },
    { status: 'site_visit_done', label: 'Visit Done', count: counts.site_visit_done ?? 0, color: 'bg-orange-500' },
    { status: 'negotiation', label: 'Negotiation', count: counts.negotiation ?? 0, color: 'bg-rose-500' },
  ]
}

export async function getRecentLeads(organizationId: string, limit = 5): Promise<RecentLead[]> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== organizationId) return []

  let query = supabase
    .from('leads')
    .select('id, full_name, phone, source, status, priority, created_at, profiles:assigned_to(full_name)')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .limit(limit)
  query = applyBranchScope(query, branchContext) as typeof query
  const { data } = await query as { data: RecentLead[] | null }

  return data ?? []
}

export async function getAgentStats(organizationId: string): Promise<AgentStat[]> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== organizationId) return []

  let agentsQuery = supabase
    .from('profiles')
    .select('id, full_name, avatar_url, is_available')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .order('full_name')
  agentsQuery = applyBranchScope(agentsQuery, branchContext) as typeof agentsQuery
  const { data: agents } = await agentsQuery as {
      data: Array<{ id: string; full_name: string; avatar_url: string | null; is_available: boolean }> | null
    }

  if (!agents?.length) return []

  // Count active leads per agent
  let countsQuery = supabase
    .from('leads')
    .select('assigned_to')
    .eq('organization_id', organizationId)
    .not('status', 'in', '("converted","lost","junk")')
    .not('assigned_to', 'is', null)
  countsQuery = applyBranchScope(countsQuery, branchContext) as typeof countsQuery
  const { data: leadCounts } = await countsQuery as { data: Array<{ assigned_to: string }> | null }

  const counts = (leadCounts ?? []).reduce<Record<string, number>>((acc, l) => {
    if (l.assigned_to) acc[l.assigned_to] = (acc[l.assigned_to] ?? 0) + 1
    return acc
  }, {})

  return agents.map(a => ({ ...a, lead_count: counts[a.id] ?? 0 }))
}
