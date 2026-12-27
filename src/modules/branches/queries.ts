import { createClient } from '@/lib/supabase/server'
import { getBranchContext } from './context'
import type { Branch } from '@/types'

export interface BranchSummary extends Branch {
  totalLeads: number
  activeLeads: number
  totalAgents: number
  todaysCalls: number
  pendingFollowups: number
  conversions: number
}

export async function getBranchesForOrg(organizationId: string): Promise<Branch[]> {
  const context = await getBranchContext()
  if (!context || !context.isSuperadmin || context.organizationId !== organizationId) return []
  const { data, error } = await context.supabase.from('branches').select('*')
    .eq('organization_id', organizationId).order('is_default', { ascending: false }).order('name') as { data: Branch[] | null; error: unknown }
  if (error) {
    console.error('Could not load branches:', error)
    return []
  }
  return data ?? []
}

export async function getBranchById(id: string): Promise<Branch | null> {
  const context = await getBranchContext()
  if (!context) return null
  const { data, error } = await context.supabase.from('branches').select('*')
    .eq('id', id).eq('organization_id', context.organizationId).maybeSingle() as { data: Branch | null; error: unknown }
  if (error) console.error('Could not load branch:', error)
  return data
}

export async function getBranchSummaries(organizationId: string): Promise<BranchSummary[]> {
  const context = await getBranchContext()
  if (!context || !context.isSuperadmin || context.organizationId !== organizationId) return []
  const branches = await getBranchesForOrg(organizationId)
  const admin = context.supabase
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const startIso = startOfToday.toISOString()

  return Promise.all(branches.map(async (branch) => {
    const [leads, active, agents, calls, followups, conversions] = await Promise.all([
      admin.from('leads').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('branch_id', branch.id),
      admin.from('leads').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('branch_id', branch.id).not('status', 'in', '("converted","lost","junk")'),
      admin.from('profiles').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('branch_id', branch.id).eq('is_active', true),
      admin.from('calls').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('branch_id', branch.id).gte('created_at', startIso),
      admin.from('followups').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('branch_id', branch.id).eq('status', 'pending'),
      admin.from('leads').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('branch_id', branch.id).eq('status', 'converted'),
    ])
    return {
      ...branch,
      totalLeads: leads.count ?? 0,
      activeLeads: active.count ?? 0,
      totalAgents: agents.count ?? 0,
      todaysCalls: calls.count ?? 0,
      pendingFollowups: followups.count ?? 0,
      conversions: conversions.count ?? 0,
    }
  }))
}

