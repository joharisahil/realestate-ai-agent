import { createClient } from '@/lib/supabase/server'
import { applyBranchScope, getBranchContext } from '@/modules/branches/context'

export interface FollowUpDetail {
  id: string
  created_at: string
  updated_at: string
  lead_id: string
  organization_id: string
  assigned_to: string | null
  due_at: string
  status: 'pending' | 'completed' | 'cancelled'
  type: 'call' | 'whatsapp' | 'email' | 'site_visit' | 'other'
  property_id?: string | null
  notes: string | null
  completed_at: string | null
  completed_by: string | null
  leads: {
    id: string
    full_name: string
    phone: string
    status: string
    priority: string
  }
  profiles: {
    full_name: string
    avatar_url: string | null
  } | null
}

export interface FollowUpStats {
  overdue: number
  today: number
  upcoming: number
  completed: number
  totalPending: number
}

export async function getFollowUps(
  organizationId: string,
  filters: {
    timeframe?: 'overdue' | 'today' | 'upcoming' | 'completed' | 'all'
    assignedTo?: string
  } = {}
): Promise<FollowUpDetail[]> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== organizationId) return []

  let query = supabase
    .from('followups')
    .select(`
      *,
      leads:lead_id ( id, full_name, phone, status, priority ),
      profiles:assigned_to ( full_name, avatar_url )
    `)
    .eq('organization_id', organizationId)
  query = applyBranchScope(query, branchContext) as typeof query

  if (filters.assignedTo) {
    query = query.eq('assigned_to', filters.assignedTo)
  }

  const now = new Date().toISOString()
  const todayEnd = new Date()
  todayEnd.setHours(23, 59, 59, 999)
  const todayEndStr = todayEnd.toISOString()

  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayStartStr = todayStart.toISOString()

  if (filters.timeframe === 'overdue') {
    query = query
      .eq('status', 'pending')
      .lt('due_at', now)
      .order('due_at', { ascending: true })
  } else if (filters.timeframe === 'today') {
    query = query
      .eq('status', 'pending')
      .gte('due_at', todayStartStr)
      .lte('due_at', todayEndStr)
      .order('due_at', { ascending: true })
  } else if (filters.timeframe === 'upcoming') {
    query = query
      .eq('status', 'pending')
      .gt('due_at', todayEndStr)
      .order('due_at', { ascending: true })
  } else if (filters.timeframe === 'completed') {
    query = query
      .eq('status', 'completed')
      .order('completed_at', { ascending: false })
  } else {
    // All
    query = query.order('due_at', { ascending: true })
  }

  const { data, error } = await query as { data: FollowUpDetail[] | null, error: any }

  if (error) {
    console.error('Error fetching followups:', error)
    return []
  }

  return data ?? []
}

export async function getFollowUpsForLead(leadId: string, lifecycleId?: string | null): Promise<FollowUpDetail[]> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext) return []

  let query = supabase
    .from('followups')
    .select(`
      *,
      leads:lead_id ( id, full_name, phone, status, priority ),
      profiles:assigned_to ( full_name, avatar_url )
    `)
    .eq('lead_id', leadId)
  query = applyBranchScope(query, branchContext) as typeof query
  if (lifecycleId) query = (query as any).eq('lifecycle_id', lifecycleId)
  const { data, error } = await query.order('due_at', { ascending: true }) as { data: FollowUpDetail[] | null, error: any }

  if (error) {
    console.error('Error fetching followups for lead:', error)
    return []
  }

  return data ?? []
}

export async function getFollowUpStats(organizationId: string, assignedTo?: string): Promise<FollowUpStats> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== organizationId) return { overdue: 0, today: 0, upcoming: 0, completed: 0, totalPending: 0 }

  let query = supabase
    .from('followups')
    .select('status, due_at')
    .eq('organization_id', organizationId)
  query = applyBranchScope(query, branchContext) as typeof query

  if (assignedTo) {
    query = query.eq('assigned_to', assignedTo)
  }

  const { data, error } = await query as { data: Array<{ status: string; due_at: string }> | null, error: any }

  if (error || !data) {
    return { overdue: 0, today: 0, upcoming: 0, completed: 0, totalPending: 0 }
  }

  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

  let overdue = 0
  let today = 0
  let upcoming = 0
  let completed = 0
  let totalPending = 0

  data.forEach((item) => {
    if (item.status === 'completed') {
      completed++
    } else if (item.status === 'pending') {
      totalPending++
      const due = new Date(item.due_at)
      if (due < now) {
        overdue++
      } else if (due >= todayStart && due <= todayEnd) {
        today++
      } else {
        upcoming++
      }
    }
  })

  return { overdue, today, upcoming, completed, totalPending }
}
