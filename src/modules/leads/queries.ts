import { applyBranchScope, getBranchContext } from '@/modules/branches/context'

export interface PaginatedLeadFilters {
  search?: string
  page?: number
  limit?: number
}

export interface LeadsStats {
  total: number
  new: number
  hot: number
  converted: number
  contacted: number
  interested: number
  statusCounts: Record<string, number>
}

export interface LeadListItem {
  id: string
  full_name: string
  phone: string | null
  email: string | null
  source: string
  status: string
  priority: string
  interested_in: string | null
  budget_min: number | null
  budget_max: number | null
  location_preference: string | null
  created_at: string
  last_activity_at: string | null
  assigned_to: string | null
  metadata: Record<string, unknown> | null
  profiles: { full_name: string; avatar_url: string | null } | null
  aiReviewRequired: boolean
  inboundReviewRequired: boolean
  callNotPicked: boolean
}

async function getOrganizationContext() {
  return getBranchContext()
}

function isAgentScopedRole(role: string | null | undefined) {
  const normalized = (role || '').trim().toLowerCase().replace(/[ -]+/g, '_')
  return normalized === 'sales_agent' || normalized === 'field_executive'
}

export async function getPendingCallQueueCount(): Promise<number> {
  const context = await getOrganizationContext()
  if (!context) return 0
  let leadIds: string[] | null = null
  if (!context.isSuperadmin || context.branchId) {
    if (!context.branchId) return 0
    let branchLeadQuery = context.supabase.from('leads').select('id')
      .eq('organization_id', context.organizationId)
    branchLeadQuery = applyBranchScope(branchLeadQuery, context) as typeof branchLeadQuery
    if (isAgentScopedRole(context.role)) branchLeadQuery = branchLeadQuery.eq('assigned_to', context.userId)
    const { data: branchLeads, error: leadError } = await branchLeadQuery as { data: Array<{ id: string }> | null; error: unknown }
    if (leadError) return 0
    leadIds = (branchLeads ?? []).map(lead => lead.id)
    if (!leadIds.length) return 0
  }
  let query = context.supabase.from('call_queue')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', context.organizationId)
    .eq('status', 'pending')
  if (leadIds) query = query.in('lead_id', leadIds)
  const { count, error } = await query
  if (error) {
    console.error('Could not load pending call queue count:', error)
    return 0
  }
  return count ?? 0
}

export async function getLeadStats(organizationId?: string): Promise<LeadsStats> {
  const context = await getOrganizationContext()
  if (!context || (organizationId && organizationId !== context.organizationId)) {
    return { total: 0, new: 0, hot: 0, converted: 0, contacted: 0, interested: 0, statusCounts: {} }
  }

  const { supabase } = context
  const countFor = async (filter?: { column: 'status' | 'priority'; value: string }) => {
    let query = supabase
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', context.organizationId)
    query = applyBranchScope(query, context) as typeof query
    if (isAgentScopedRole(context.role)) query = query.eq('assigned_to', context.userId)
    if (filter) query = query.eq(filter.column, filter.value)
    const { count, error } = await query
    if (error) throw error
    return count ?? 0
  }

  const [total, newCount, hot, converted, contacted, interested] = await Promise.all([
    countFor(),
    countFor({ column: 'status', value: 'new' }),
    countFor({ column: 'priority', value: 'hot' }),
    countFor({ column: 'status', value: 'converted' }),
    countFor({ column: 'status', value: 'contacted' }),
    countFor({ column: 'status', value: 'interested' }),
  ])

  return {
    total,
    new: newCount,
    hot,
    converted,
    contacted,
    interested,
    statusCounts: { new: newCount, contacted, interested, converted },
  }
}

export async function getLeadsWithFilters(filters: PaginatedLeadFilters = {}) {
  const context = await getOrganizationContext()
  if (!context) {
    return {
      leads: [] as LeadListItem[],
      totalCount: 0,
      stats: { total: 0, new: 0, hot: 0, converted: 0, contacted: 0, interested: 0, statusCounts: {} } as LeadsStats,
    }
  }

  const requestedPage = Number.isInteger(filters.page) ? Number(filters.page) : 1
  const requestedLimit = Number.isInteger(filters.limit) ? Number(filters.limit) : 20
  const page = Math.max(1, requestedPage)
  const limit = Math.min(100, Math.max(1, requestedLimit))
  const start = (page - 1) * limit
  const end = page * limit - 1
  const search = typeof filters.search === 'string'
    ? filters.search.trim().replace(/[,%()"\\]/g, ' ').replace(/\s+/g, ' ').slice(0, 120)
    : ''

  const queryPromise = (async () => {
    let query: any = context.supabase
      .from('leads')
      .select(`id, full_name, phone, email, source, status, priority, interested_in, budget_min, budget_max, location_preference, created_at, last_activity_at, next_follow_up, assigned_to, metadata, profiles:assigned_to ( full_name, avatar_url )`, { count: 'exact' })
      .eq('organization_id', context.organizationId)
    query = applyBranchScope(query, context)
    if (isAgentScopedRole(context.role)) query = query.eq('assigned_to', context.userId)

    if (search) {
      query = query.or(`full_name.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%`)
    }
    const { data, count, error } = await query
      .order('last_activity_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .range(start, end) as { data: LeadListItem[] | null; count: number | null; error: unknown }

    if (error) throw error
    return { leads: data ?? [], totalCount: count ?? 0 }
  })()

  const [pageData, stats] = await Promise.all([queryPromise, getLeadStats(context.organizationId)])
  if (!pageData.leads.length) return { ...pageData, stats }

  let callsQuery = context.supabase
    .from('calls')
    .select('lead_id, ai_approved, ai_insights, created_at')
    .eq('organization_id', context.organizationId)
    .in('lead_id', pageData.leads.map(lead => lead.id))
  callsQuery = applyBranchScope(callsQuery, context) as typeof callsQuery
  const { data: analyzedCalls, error: callsError } = await callsQuery.order('created_at', { ascending: false }) as {
      data: Array<{ lead_id: string; ai_approved: boolean; ai_insights: unknown; created_at: string }> | null
      error: unknown
    }
  if (callsError) throw callsError

  const latestCallByLead = new Map<string, { ai_approved: boolean; ai_insights: unknown }>()
  for (const call of analyzedCalls ?? []) {
    if (!latestCallByLead.has(call.lead_id)) latestCallByLead.set(call.lead_id, call)
  }
  const leads = pageData.leads.map(lead => ({
    ...lead,
    callNotPicked: lead.metadata?.call_not_picked === true,
    inboundReviewRequired: lead.metadata?.source === 'inbound_call' &&
      lead.metadata?.requires_review === true && latestCallByLead.get(lead.id)?.ai_approved !== true,
    aiReviewRequired: latestCallByLead.get(lead.id)?.ai_approved === false &&
      latestCallByLead.get(lead.id)?.ai_insights != null,
  }))

  return { ...pageData, leads, stats }
}

// Compatibility export for existing page consumers while they transition to the filter query.
export const getPaginatedLeads = getLeadsWithFilters
