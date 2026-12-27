import { createAdminClient } from '@/lib/supabase/admin'

export interface RoutableAgent {
  id: string
  full_name: string
  phone: string
  routing_priority: number
}

const ROUTABLE_LEGACY_ROLES = ['sales_agent', 'sales_manager', 'admin', 'field_executive']

/** Resolve an explicit property reference without changing lead assignment data. */
export async function getLeadRoutingPropertyId(
  organizationId: string,
  interestedIn: string | null,
  metadata: unknown,
  branchId?: string | null
): Promise<string | null> {
  const admin = createAdminClient()
  const propertyId = metadata && typeof metadata === 'object' && 'property_id' in metadata
    ? (metadata as { property_id?: unknown }).property_id
    : null

  if (typeof propertyId === 'string' && /^[0-9a-f-]{36}$/i.test(propertyId)) {
    let query = admin.from('properties').select('id')
      .eq('id', propertyId).eq('organization_id', organizationId)
    if (branchId) query = query.eq('branch_id', branchId)
    const { data } = await query.maybeSingle() as { data: { id: string } | null }
    if (data?.id) return data.id
  }

  const interest = interestedIn?.trim()
  if (!interest) return null
  if (/^[0-9a-f-]{36}$/i.test(interest)) {
    let query = admin.from('properties').select('id')
      .eq('id', interest).eq('organization_id', organizationId)
    if (branchId) query = query.eq('branch_id', branchId)
    const { data } = await query.maybeSingle() as { data: { id: string } | null }
    return data?.id ?? null
  }
  let query = admin.from('properties').select('id')
    .eq('organization_id', organizationId).ilike('title', interest)
  if (branchId) query = query.eq('branch_id', branchId)
  const { data } = await query.maybeSingle() as { data: { id: string } | null }
  return data?.id ?? null
}

/** Selects the next available agent for automated calls only. */
export async function getNextAutoCallAgent(
  organizationId: string,
  propertyId: string | null,
  excludedAgentIds: string[] = [],
  branchId?: string | null
): Promise<RoutableAgent | null> {
  const admin = createAdminClient()
  const excluded = new Set(excludedAgentIds)
  console.log('[auto-call-routing] Selecting available agent:', {
    organizationId,
    propertyId,
    branchId: branchId ?? null,
    excludedAgentIds,
    emptyExclusionListDoesNotExcludeAnyAgents: excluded.size === 0,
    filters: {
      organization_id: organizationId,
      is_active: true,
      is_available: true,
      role_in: ROUTABLE_LEGACY_ROLES,
      ...(branchId ? { branch_id: branchId } : {}),
    },
  })
  let profileQuery = admin.from('profiles')
    .select('id, full_name, phone, role, routing_priority, is_active, is_available')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .eq('is_available', true)
    .in('role', ROUTABLE_LEGACY_ROLES)
  if (branchId) profileQuery = profileQuery.eq('branch_id', branchId)
  const { data: profiles, error } = await profileQuery as {
      data: Array<{ id: string; full_name: string; phone: string | null; role: string; routing_priority: number; is_active: boolean; is_available: boolean }> | null
      error: { message: string; code?: string } | null
    }

  if (error) {
    console.error('[auto-call-routing] Agent query failed:', error)
    throw error
  }

  const eligible = (profiles || []).filter((agent) => agent.phone && !excluded.has(agent.id))
  console.log('[auto-call-routing] Agent candidates:', {
    returnedProfileCount: profiles?.length || 0,
    eligibleAgentIds: eligible.map((agent) => agent.id),
    excludedAgentIds,
  })
  if (!eligible.length) {
    console.warn('[auto-call-routing] No eligible active, available agent with a phone number was found.')
    return null
  }
  const byId = new Map(eligible.map((agent) => [agent.id, agent]))

  if (propertyId) {
    const { data: rules } = await admin.from('property_routing_rules')
      .select('agent_id, priority')
      .eq('organization_id', organizationId)
      .eq('property_id', propertyId)
      .order('priority', { ascending: true })
      .order('created_at', { ascending: true }) as {
        data: Array<{ agent_id: string; priority: number }> | null
      }
    if (rules?.length) {
      const propertyOrdered = rules.flatMap((rule) => {
        const agent = byId.get(rule.agent_id)
        return agent ? [{ ...rule, agent }] : []
      }).sort((a, b) => a.priority - b.priority)
      if (propertyOrdered.length) {
        const agent = propertyOrdered[0].agent
        console.log('[auto-call-routing] Selected property-rule agent:', agent.id)
        return { id: agent.id, full_name: agent.full_name, phone: agent.phone!, routing_priority: propertyOrdered[0].priority }
      }
      // A property override exists, but none of its agents can currently take the call.
      return null
    }
  }

  const agent = [...eligible].sort((a, b) => a.routing_priority - b.routing_priority || a.id.localeCompare(b.id))[0]
  console.log('[auto-call-routing] Selected global-priority agent:', agent.id, 'routing_priority:', agent.routing_priority)
  return { id: agent.id, full_name: agent.full_name, phone: agent.phone!, routing_priority: agent.routing_priority }
}
