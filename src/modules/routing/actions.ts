'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { ActionResult } from '@/types'
import { isAdminLike } from '@/lib/permissions'

export interface RoutingAgent {
  id: string
  full_name: string
  email: string
  routing_priority: number
}

export interface RoutingProperty {
  id: string
  title: string
  location: string
}

export interface PropertyRoutingRule {
  property_id: string
  agent_id: string
  priority: number
}

async function getRoutingAdminContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' as const }
  const { data: profile } = await supabase.from('profiles')
    .select('id, organization_id, role_id, role').eq('id', user.id).maybeSingle() as {
      data: { id: string; organization_id: string; role_id: string | null; role: string } | null
    }
  if (!profile) return { error: 'User profile not found' as const }

  const { data: role } = profile.role_id
    ? await supabase.from('roles').select('role_key, permissions').eq('id', profile.role_id).maybeSingle() as {
        data: { role_key: string; permissions: Record<string, boolean> } | null
      }
    : { data: null }
  const allowed = isAdminLike(profile.role) || isAdminLike(role?.role_key) || role?.permissions?.can_manage_users === true
  if (!allowed) return { error: 'Manage Users permission is required to configure call routing.' as const }
  return { admin: createAdminClient(), organizationId: profile.organization_id }
}

export async function getRoutingSettingsDataAction(): Promise<ActionResult<{
  agents: RoutingAgent[]
  properties: RoutingProperty[]
  propertyRules: PropertyRoutingRule[]
}>> {
  try {
    const context = await getRoutingAdminContext()
    if ('error' in context) return { success: false, error: context.error }
    const { data: agents, error: agentError } = await context.admin.from('profiles')
      .select('id, full_name, email, routing_priority, role, is_active')
      .eq('organization_id', context.organizationId).eq('is_active', true)
      .in('role', ['sales_agent', 'sales_manager', 'admin', 'field_executive'])
      .order('routing_priority', { ascending: true }).order('full_name') as {
        data: Array<RoutingAgent & { role: string; is_active: boolean }> | null
        error: { message: string } | null
      }
    if (agentError) return { success: false, error: agentError.message }

    const [{ data: properties, error: propertyError }, { data: propertyRules, error: ruleError }] = await Promise.all([
      context.admin.from('properties').select('id, title, location')
        .eq('organization_id', context.organizationId).order('title') as PromiseLike<{ data: RoutingProperty[] | null; error: { message: string } | null }>,
      context.admin.from('property_routing_rules').select('property_id, agent_id, priority')
        .eq('organization_id', context.organizationId).order('priority') as PromiseLike<{ data: PropertyRoutingRule[] | null; error: { message: string } | null }>,
    ])
    if (propertyError) return { success: false, error: propertyError.message }
    if (ruleError) return { success: false, error: ruleError.message }
    return {
      success: true,
      data: {
        agents: (agents || []).map(({ id, full_name, email, routing_priority }) => ({ id, full_name, email, routing_priority })),
        properties: properties || [],
        propertyRules: propertyRules || [],
      },
    }
  } catch (error) {
    console.error('Failed to load routing settings:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not load routing settings.' }
  }
}

export async function saveGlobalRoutingOrderAction(agentIds: string[]): Promise<ActionResult> {
  try {
    const context = await getRoutingAdminContext()
    if ('error' in context) return { success: false, error: context.error }
    if (!Array.isArray(agentIds) || new Set(agentIds).size !== agentIds.length) {
      return { success: false, error: 'Invalid agent order.' }
    }
    const { data: agents, error: lookupError } = await context.admin.from('profiles')
      .select('id').eq('organization_id', context.organizationId).eq('is_active', true)
      .in('role', ['sales_agent', 'sales_manager', 'admin', 'field_executive']) as {
        data: Array<{ id: string }> | null; error: { message: string } | null
      }
    if (lookupError) return { success: false, error: lookupError.message }
    const allowed = new Set((agents || []).map((agent) => agent.id))
    if (agentIds.length !== allowed.size || agentIds.some((id) => !allowed.has(id))) {
      return { success: false, error: 'The agent list changed. Refresh the page and try again.' }
    }
    const results = await Promise.all(agentIds.map((id, index) => context.admin.from('profiles')
      .update({ routing_priority: index + 1 } as never).eq('id', id).eq('organization_id', context.organizationId)))
    const failed = results.find((result) => result.error)
    if (failed?.error) return { success: false, error: failed.error.message }
    revalidatePath('/settings/routing')
    revalidatePath('/team')
    return { success: true, data: undefined, message: 'Global agent priority saved.' }
  } catch (error) {
    console.error('Failed to save global routing order:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not save agent priority.' }
  }
}

export async function savePropertyRoutingOrderAction(propertyId: string, agentIds: string[]): Promise<ActionResult> {
  try {
    const context = await getRoutingAdminContext()
    if ('error' in context) return { success: false, error: context.error }
    if (!propertyId || !Array.isArray(agentIds) || new Set(agentIds).size !== agentIds.length) {
      return { success: false, error: 'Select a property and provide a valid agent order.' }
    }

    const [{ data: property }, { data: agents, error: agentError }] = await Promise.all([
      context.admin.from('properties').select('id').eq('id', propertyId).eq('organization_id', context.organizationId).maybeSingle(),
      agentIds.length
        ? context.admin.from('profiles').select('id').eq('organization_id', context.organizationId).eq('is_active', true)
            .in('role', ['sales_agent', 'sales_manager', 'admin', 'field_executive']).in('id', agentIds)
        : Promise.resolve({ data: [], error: null }),
    ])
    if (!property) return { success: false, error: 'Property not found in your organization.' }
    if (agentError) return { success: false, error: agentError.message }
    if ((agents || []).length !== agentIds.length) return { success: false, error: 'One or more agents are unavailable.' }

    const { error: deleteError } = await context.admin.from('property_routing_rules')
      .delete().eq('organization_id', context.organizationId).eq('property_id', propertyId)
    if (deleteError) return { success: false, error: deleteError.message }
    if (agentIds.length) {
      const { error: insertError } = await context.admin.from('property_routing_rules').insert(agentIds.map((agent_id, index) => ({
        organization_id: context.organizationId,
        property_id: propertyId,
        agent_id,
        priority: index + 1,
      })) as never)
      if (insertError) return { success: false, error: insertError.message }
    }
    revalidatePath('/settings/routing')
    return { success: true, data: undefined, message: 'Property routing priority saved.' }
  } catch (error) {
    console.error('Failed to save property routing order:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not save property routing.' }
  }
}
