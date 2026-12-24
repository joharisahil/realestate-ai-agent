'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { ActionResult, Profile } from '@/types'

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Normalize role key for profiles.role
// Converts "Sales Agent" / "sales-agent" → "sales_agent"
// ─────────────────────────────────────────────────────────────────────────────
function normalizeProfileRole(roleKey: string): string {
  return roleKey
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

// ─────────────────────────────────────────────────────────────────────────────
// FETCH ALL MEMBERS
// ─────────────────────────────────────────────────────────────────────────────
export interface TeamMember extends Profile {
  assigned_role_key: string | null
  assigned_role_name: string | null
}

export async function getOrgMembersAction(): Promise<ActionResult<TeamMember[]>> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .single() as { data: { organization_id: string } | null }

    if (!profile) return { success: false, error: 'User profile not found' }

    const { data: members, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('organization_id', profile.organization_id)
      .order('full_name', { ascending: true }) as { data: Profile[] | null; error: any }

    if (error) {
      console.error('Error fetching org members:', error)
      return { success: false, error: error.message || 'Failed to fetch team members' }
    }

    const roleIds = Array.from(new Set((members || []).map((member) => member.role_id).filter((id): id is string => Boolean(id))))
    const { data: roles } = roleIds.length
      ? await supabase.from('roles').select('id, role_key, name').in('id', roleIds) as { data: Array<{ id: string; role_key: string; name: string }> | null }
      : { data: [] as Array<{ id: string; role_key: string; name: string }> }
    const roleById = new Map((roles || []).map((role) => [role.id, role]))

    return {
      success: true,
      data: (members || []).map((member) => ({
        ...member,
        assigned_role_key: member.role_id ? roleById.get(member.role_id)?.role_key || null : null,
        assigned_role_name: member.role_id ? roleById.get(member.role_id)?.name || null : null,
      }))
    }
  } catch (err: any) {
    console.error('Fatal error getOrgMembersAction:', err)
    return { success: false, error: err.message || 'An unexpected error occurred' }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TOGGLE AVAILABILITY
// ─────────────────────────────────────────────────────────────────────────────
export async function toggleAvailabilityAction(
  memberId: string,
  isAvailable: boolean
): Promise<ActionResult> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    const { data: currentUserProfile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single() as { data: { organization_id: string; role: string } | null }

    if (!currentUserProfile) return { success: false, error: 'User profile not found' }

    const isEditingSelf = user.id === memberId
    const isAuthorized = isEditingSelf || ['admin', 'sales_manager'].includes(currentUserProfile.role)

    if (!isAuthorized) {
      return { success: false, error: 'You are not authorized to update this member.' }
    }

    const { error } = await supabase
      .from('profiles')
      .update({ is_available: isAvailable } as never)
      .eq('id', memberId)
      .eq('organization_id', currentUserProfile.organization_id)

    if (error) {
      console.error('Error updating availability:', error)
      return { success: false, error: error.message || 'Failed to update availability status' }
    }

    revalidatePath('/team')
    return { success: true, data: undefined, message: 'Availability status updated successfully' }
  } catch (err: any) {
    console.error('Fatal error toggleAvailabilityAction:', err)
    return { success: false, error: err.message || 'An unexpected error occurred' }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// UPDATE ROLE
// ─────────────────────────────────────────────────────────────────────────────
export async function updateMemberRoleAction(
  memberId: string,
  role: 'admin' | 'sales_manager' | 'sales_agent' | 'field_executive' | 'social_media_manager' | 'receptionist'
): Promise<ActionResult> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    const { data: currentUserProfile } = await supabase
      .from('profiles')
      .select('organization_id, role, role_id')
      .eq('id', user.id)
      .single() as { data: { organization_id: string; role: string; role_id: string | null } | null }

    const { data: currentRole } = currentUserProfile
      && currentUserProfile.role_id
      ? await supabase.from('roles').select('permissions').eq('id', currentUserProfile.role_id).single() as { data: { permissions: Record<string, boolean> } | null }
      : { data: null }
    if (!currentUserProfile || (currentUserProfile.role !== 'admin' && currentUserProfile.role !== 'sales_manager' && !currentRole?.permissions?.can_manage_users)) {
      return { success: false, error: 'Manage Users permission is required to modify team roles.' }
    }

    const { data: assignedRole } = await supabase.from('roles').select('id, role_key')
      .eq('organization_id', currentUserProfile.organization_id).eq('role_key', role).single()
    if (!assignedRole) return { success: false, error: 'The selected role is not available in this organization.' }

    const { error } = await createAdminClient()
      .from('profiles')
      .update({
        role_id: assignedRole.id,
        role: normalizeProfileRole(assignedRole.role_key),
      } as never)
      .eq('id', memberId)
      .eq('organization_id', currentUserProfile.organization_id)

    if (error) {
      console.error('Error updating role:', error)
      return { success: false, error: error.message || 'Failed to update role' }
    }

    revalidatePath('/team')
    return { success: true, data: undefined, message: 'Role updated successfully' }
  } catch (err: any) {
    console.error('Fatal error updateMemberRoleAction:', err)
    return { success: false, error: err.message || 'An unexpected error occurred' }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ADD NEW TEAM MEMBER (DIRECT CREATE)
// ─────────────────────────────────────────────────────────────────────────────
export async function addTeamMemberAction(input: {
  full_name: string
  email: string
  phone: string
  role_id?: string
  role?: 'admin' | 'sales_manager' | 'sales_agent' | 'field_executive' | 'social_media_manager' | 'receptionist'
}): Promise<ActionResult> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    const { data: currentUserProfile } = await supabase
      .from('profiles')
      .select('organization_id, role, role_id')
      .eq('id', user.id)
      .single() as { data: { organization_id: string; role: string; role_id: string | null } | null }

    const { data: currentRole } = currentUserProfile
      && currentUserProfile.role_id
      ? await supabase.from('roles').select('permissions').eq('id', currentUserProfile.role_id).single() as { data: { permissions: Record<string, boolean> } | null }
      : { data: null }
    if (!currentUserProfile || (!currentRole?.permissions?.can_manage_users && !['admin', 'sales_manager'].includes(currentUserProfile.role))) {
      return { success: false, error: 'Only managers or administrators can invite team members.' }
    }

    const adminClient = createAdminClient()
    const { data: assignedRole } = input.role_id
      ? await adminClient.from('roles').select('id, role_key').eq('id', input.role_id).eq('organization_id', currentUserProfile.organization_id).single()
      : await adminClient.from('roles').select('id, role_key').eq('organization_id', currentUserProfile.organization_id).eq('role_key', input.role || 'sales_agent').single()
    if (!assignedRole) return { success: false, error: 'Choose a valid role in your organization.' }

    const tempPassword = 'EstateFlowTempPassword123!'
    const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
      email: input.email,
      password: tempPassword,
      email_confirm: true,
      user_metadata: { full_name: input.full_name }
    })

    if (authError || !authData.user) {
      if (authError?.message?.includes('already registered')) {
        return { success: false, error: 'A user account with this email is already registered.' }
      }
      return { success: false, error: authError?.message || 'Failed to initialize security credentials' }
    }

    const newUserId = authData.user.id

    const { data: highestPriorityProfile } = await adminClient.from('profiles')
      .select('routing_priority')
      .eq('organization_id', currentUserProfile.organization_id)
      .order('routing_priority', { ascending: false })
      .limit(1)
      .maybeSingle() as { data: { routing_priority: number } | null }
    const routingPriority = (highestPriorityProfile?.routing_priority || 0) + 1

    const { error: profileError } = await adminClient
      .from('profiles')
      .insert({
        id: newUserId,
        organization_id: currentUserProfile.organization_id,
        full_name: input.full_name,
        email: input.email,
        phone: input.phone || null,
        role_id: assignedRole.id,
        role: normalizeProfileRole(assignedRole.role_key),
        routing_priority: routingPriority,
        is_available: true,
        is_active: true
      } as never)

    if (profileError) {
      console.error('Failed to create profile for invited member, bailing auth user:', profileError)
      await adminClient.auth.admin.deleteUser(newUserId)
      return { success: false, error: profileError.message || 'Failed to register team profile details.' }
    }

    revalidatePath('/team')
    return {
      success: true,
      data: undefined,
      message: `Successfully invited ${input.full_name}! Temporary Password is: ${tempPassword}`
    }
  } catch (err: any) {
    console.error('Fatal error addTeamMemberAction:', err)
    return { success: false, error: err.message || 'An unexpected error occurred' }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// USER MANAGEMENT CONTEXT
// ─────────────────────────────────────────────────────────────────────────────
async function getUserManagementContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' as const }

  const { data: profile } = await supabase.from('profiles')
    .select('id, organization_id, role_id, role').eq('id', user.id).single() as {
      data: { id: string; organization_id: string; role_id: string | null; role: string } | null
    }
  if (!profile) return { error: 'User profile not found' as const }

  const { data: role } = profile.role_id
    ? await supabase.from('roles').select('role_key, permissions').eq('id', profile.role_id).single() as {
        data: { role_key: string; permissions: Record<string, boolean> } | null
      }
    : { data: null }
  const canManageUsers = profile.role === 'admin' || role?.role_key.toLowerCase() === 'admin' || role?.permissions?.can_manage_users === true
  if (!canManageUsers) return { error: 'Manage Users permission is required.' as const }

  return { supabase, profile, admin: createAdminClient() }
}

export async function updateManagedUserAction(
  memberId: string,
  roleId: string,
  isActive: boolean
): Promise<ActionResult> {
  try {
    const context = await getUserManagementContext()
    if ('error' in context) return { success: false, error: context.error }
    if (!memberId || !roleId || typeof isActive !== 'boolean') return { success: false, error: 'Invalid user update.' }

    const { data: role } = await context.admin.from('roles').select('id, role_key')
      .eq('id', roleId).eq('organization_id', context.profile.organization_id).maybeSingle()
    if (!role) return { success: false, error: 'Select a role from your organization.' }

    const { data: target } = await context.admin.from('profiles').select('id')
      .eq('id', memberId).eq('organization_id', context.profile.organization_id).maybeSingle()
    if (!target) return { success: false, error: 'User not found in your organization.' }

    const { error } = await context.admin.from('profiles')
      .update({
        role_id: role.id,
        role: normalizeProfileRole(role.role_key),
        is_active: isActive,
      } as never)
      .eq('id', memberId).eq('organization_id', context.profile.organization_id)
    if (error) return { success: false, error: error.message }

    revalidatePath('/settings/users')
    revalidatePath('/team')
    return { success: true, data: undefined, message: 'User updated.' }
  } catch (error) {
    console.error('Failed to update managed user:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not update this user.' }
  }
}

export async function deleteManagedUserAction(memberId: string): Promise<ActionResult> {
  try {
    const context = await getUserManagementContext()
    if ('error' in context) return { success: false, error: context.error }
    if (!memberId || memberId === context.profile.id) return { success: false, error: 'You cannot remove your own account here.' }

    const { data: target } = await context.admin.from('profiles').select('id')
      .eq('id', memberId).eq('organization_id', context.profile.organization_id).maybeSingle()
    if (!target) return { success: false, error: 'User not found in your organization.' }

    const { error } = await context.admin.auth.admin.deleteUser(memberId)
    if (error) return { success: false, error: error.message }

    revalidatePath('/settings/users')
    revalidatePath('/team')
    return { success: true, data: undefined, message: 'User removed.' }
  } catch (error) {
    console.error('Failed to delete managed user:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not remove this user.' }
  }
}