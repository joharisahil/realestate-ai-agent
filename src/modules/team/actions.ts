'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeIndiaPhone } from '@/lib/phone'
import type { ActionResult, Profile } from '@/types'
import { isManagerLike, isAdminLike } from '@/lib/permissions'
import { getBranchContext } from '@/modules/branches/context'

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

function normalizePhone(phone?: string | null): string {
  return typeof phone === 'string' ? normalizeIndiaPhone(phone).replace(/\D/g, '') : ''
}

function normalizeEmail(email?: string | null): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

function hasSuperadminRole(roleKey?: string | null, permissions?: Record<string, unknown> | null) {
  const normalizedRole = (roleKey || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  return normalizedRole === 'superadmin' || permissions?.is_superadmin === true ||
    permissions?.superadmin === true || permissions?.can_manage_all_branches === true
}

async function hasDuplicateOrganizationEmail(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  email: string | null | undefined,
  excludeUserId?: string,
): Promise<boolean> {
  const normalized = normalizeEmail(email)
  if (!normalized) return false
  const { data, error } = await admin.from('profiles').select('id, email')
    .eq('organization_id', organizationId).ilike('email', normalized) as {
      data: Array<{ id: string; email: string | null }> | null
      error: { message: string } | null
    }
  if (error) throw error
  return (data || []).some((profile) => profile.id !== excludeUserId && normalizeEmail(profile.email) === normalized)
}

async function hasDuplicateOrganizationPhone(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  phone: string | null | undefined,
  excludeUserId?: string,
): Promise<boolean> {
  const normalized = normalizePhone(phone)
  if (!normalized) return false
  const { data, error } = await admin.from('profiles').select('id, phone')
    .eq('organization_id', organizationId).not('phone', 'is', null) as {
      data: Array<{ id: string; phone: string | null }> | null
      error: { message: string } | null
    }
  if (error) throw error
  return (data || []).some((profile) => profile.id !== excludeUserId && normalizePhone(profile.phone) === normalized)
}

// ─────────────────────────────────────────────────────────────────────────────
// FETCH ALL MEMBERS
// ─────────────────────────────────────────────────────────────────────────────
export interface TeamMember extends Profile {
  assigned_role_key: string | null
  assigned_role_name: string | null
  branch_id: string | null
  branch_name: string | null
}

export async function getOrgMembersAction(): Promise<ActionResult<TeamMember[]>> {
  try {
    const context = await getBranchContext()
    if (!context) return { success: false, error: 'Not authenticated' }
    const supabase = context.supabase
    let memberQuery = supabase
      .from('profiles')
      .select('*')
      .eq('organization_id', context.organizationId)
    if (context.branchId) {
      memberQuery = memberQuery.eq('branch_id', context.branchId)
    } else if (!context.isSuperadmin) {
      memberQuery = memberQuery.eq('branch_id', '00000000-0000-0000-0000-000000000000')
    }
    const { data: members, error } = await memberQuery.order('full_name', { ascending: true }) as {
      data: Array<Profile & { branch_id: string | null }> | null
      error: { message?: string } | null
    }

    if (error) {
      console.error('Error fetching org members:', error)
      return { success: false, error: error.message || 'Failed to fetch team members' }
    }

    const roleIds = Array.from(new Set((members || []).map((member) => member.role_id).filter((id): id is string => Boolean(id))))
    const { data: roles } = roleIds.length
      ? await supabase.from('roles').select('id, role_key, name').in('id', roleIds) as { data: Array<{ id: string; role_key: string; name: string }> | null }
      : { data: [] as Array<{ id: string; role_key: string; name: string }> }
    const roleById = new Map((roles || []).map((role) => [role.id, role]))
    const branchIds = Array.from(new Set((members || []).map((member) => member.branch_id).filter((id): id is string => Boolean(id))))
    const admin = createAdminClient()
    const { data: branches, error: branchError } = branchIds.length
      ? await admin.from('branches').select('id, name').eq('organization_id', context.organizationId).in('id', branchIds) as { data: Array<{ id: string; name: string }> | null; error: { message?: string } | null }
      : { data: [] as Array<{ id: string; name: string }>, error: null }
    if (branchError) console.error('Error fetching team branch labels:', branchError)
    const branchById = new Map((branches || []).map((branch) => [branch.id, branch.name]))

    return {
      success: true,
      data: (members || []).map((member) => ({
        ...member,
        assigned_role_key: member.role_id ? roleById.get(member.role_id)?.role_key || null : null,
        assigned_role_name: member.role_id ? roleById.get(member.role_id)?.name || null : null,
        branch_name: member.branch_id ? branchById.get(member.branch_id) || null : null,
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
      .select('organization_id, role, role_id')
      .eq('id', user.id)
      .single() as { data: { organization_id: string; role: string; role_id: string | null } | null }

    const { data: assignedRole } = currentUserProfile?.role_id
      ? await supabase.from('roles').select('role_key').eq('id', currentUserProfile.role_id).maybeSingle() as { data: { role_key: string } | null }
      : { data: null }

    if (!currentUserProfile) return { success: false, error: 'User profile not found' }

    const isEditingSelf = user.id === memberId
    const isAuthorized = isEditingSelf || isManagerLike(assignedRole?.role_key || currentUserProfile.role)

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
      ? await supabase.from('roles').select('role_key, permissions').eq('id', currentUserProfile.role_id).single() as { data: { role_key: string; permissions: Record<string, boolean> } | null }
      : { data: null }
    if (!currentUserProfile || (!isManagerLike(currentRole?.role_key || currentUserProfile.role) && !currentRole?.permissions?.can_manage_users)) {
      return { success: false, error: 'Manage Users permission is required to modify team roles.' }
    }

    const { data: assignedRole } = await supabase.from('roles').select('id, role_key')
      .eq('organization_id', currentUserProfile.organization_id).eq('role_key', role).single() as { data: { id: string; role_key: string } | null }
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
  branch_id: string | null
  role?: 'admin' | 'superadmin' | 'sales_manager' | 'sales_agent' | 'field_executive' | 'social_media_manager' | 'receptionist'
}): Promise<ActionResult> {
  try {
    if (typeof input.phone !== 'string') return { success: false, error: 'Enter a valid phone number.' }
    const normalizedPhone = input.phone ? normalizeIndiaPhone(input.phone) : ''
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    const { data: currentUserProfile } = await supabase
      .from('profiles')
      .select('organization_id, role, role_id, branch_id')
      .eq('id', user.id)
      .single() as { data: { organization_id: string; role: string; role_id: string | null; branch_id: string | null } | null }

    const { data: currentRole } = currentUserProfile
      && currentUserProfile.role_id
      ? await supabase.from('roles').select('role_key, permissions').eq('id', currentUserProfile.role_id).single() as { data: { role_key: string; permissions: Record<string, boolean> } | null }
      : { data: null }
    const creatorIsSuperadmin = hasSuperadminRole(currentUserProfile?.role, currentRole?.permissions) ||
      hasSuperadminRole(currentRole?.role_key, currentRole?.permissions)
    if (!currentUserProfile || (!creatorIsSuperadmin && !currentRole?.permissions?.can_manage_users && !isManagerLike(currentRole?.role_key || currentUserProfile.role))) {
      return { success: false, error: 'Only managers or administrators can invite team members.' }
    }

    const adminClient = createAdminClient()
    const { data: requestedRole } = (input.role_id
      ? await adminClient.from('roles').select('id, role_key, permissions').eq('id', input.role_id).eq('organization_id', currentUserProfile.organization_id).single()
      : await adminClient.from('roles').select('id, role_key, permissions').eq('organization_id', currentUserProfile.organization_id).eq('role_key', input.role || 'sales_agent').single()) as { data: { id: string; role_key: string; permissions: Record<string, unknown> | null } | null }
    if (!requestedRole) return { success: false, error: 'Choose a valid role in your organization.' }
    const targetIsSuperadmin = hasSuperadminRole(requestedRole.role_key, requestedRole.permissions)
    if (targetIsSuperadmin && !creatorIsSuperadmin) return { success: false, error: 'Not authorized to assign Superadmin role.' }
    let assignedRole = requestedRole
    if (targetIsSuperadmin) {
      const { data: canonicalRole } = await adminClient.from('roles').select('id, role_key, permissions')
        .eq('organization_id', currentUserProfile.organization_id).ilike('role_key', 'superadmin').maybeSingle() as {
          data: { id: string; role_key: string; permissions: Record<string, unknown> | null } | null
        }
      if (!canonicalRole) return { success: false, error: 'The organization Superadmin role is not configured.' }
      assignedRole = canonicalRole
    }
    let targetBranchId: string | null = null
    if (!targetIsSuperadmin) {
      if (typeof input.branch_id !== 'string' || !input.branch_id.trim()) {
        return { success: false, error: 'Please assign a branch.' }
      }
      targetBranchId = creatorIsSuperadmin
        ? input.branch_id
        : currentUserProfile.branch_id
      if (!targetBranchId) return { success: false, error: 'Please assign a branch.' }
      const { data: targetBranch } = await adminClient.from('branches').select('id').eq('id', targetBranchId)
        .eq('organization_id', currentUserProfile.organization_id).eq('is_active', true).maybeSingle()
      if (!targetBranch) return { success: false, error: 'Select an active branch in your organization.' }
    }

    if (await hasDuplicateOrganizationPhone(adminClient, currentUserProfile.organization_id, normalizedPhone)) {
      return { success: false, error: 'This phone number is already registered to another user in your organization.' }
    }
    const normalizedEmail = normalizeEmail(input.email)
    if (!normalizedEmail) return { success: false, error: 'Enter a valid email address.' }
    if (await hasDuplicateOrganizationEmail(adminClient, currentUserProfile.organization_id, normalizedEmail)) {
      return { success: false, error: 'This email is already registered to another user in your organization.' }
    }

    const tempPassword = 'EstateFlowTempPassword123!'
    const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
      email: normalizedEmail,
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
        email: normalizedEmail,
        phone: normalizedPhone || null,
        role_id: assignedRole.id,
        role: normalizeProfileRole(assignedRole.role_key),
        branch_id: targetBranchId,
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
    .select('id, organization_id, role_id, role, branch_id').eq('id', user.id).single() as {
      data: { id: string; organization_id: string; role_id: string | null; role: string; branch_id: string | null } | null
    }
  if (!profile) return { error: 'User profile not found' as const }

  const { data: role } = profile.role_id
    ? await supabase.from('roles').select('role_key, permissions').eq('id', profile.role_id).single() as {
        data: { role_key: string; permissions: Record<string, unknown> | null } | null
      }
    : { data: null }
  const canManageUsers = isAdminLike(profile.role) || isAdminLike(role?.role_key) || role?.permissions?.can_manage_users === true
  if (!canManageUsers) return { error: 'Manage Users permission is required.' as const }

  return { supabase, profile, admin: createAdminClient(), isSuperadmin: hasSuperadminRole(profile.role, role?.permissions) || hasSuperadminRole(role?.role_key, role?.permissions) }
}

export async function updateManagedUserAction(
  memberId: string,
  roleId: string,
  isActive: boolean,
  phone?: string | null,
  email?: string | null,
  branchId?: string | null,
): Promise<ActionResult> {
  try {
    const context = await getUserManagementContext()
    if ('error' in context && context.error) return { success: false, error: context.error }
    if (!memberId || !roleId || typeof isActive !== 'boolean') return { success: false, error: 'Invalid user update.' }
    if (phone !== undefined && phone !== null && typeof phone !== 'string') return { success: false, error: 'Enter a valid phone number.' }
    if (email !== undefined && email !== null && typeof email !== 'string') return { success: false, error: 'Enter a valid email address.' }

    const { data: requestedRole } = await context.admin.from('roles').select('id, role_key, permissions')
      .eq('id', roleId).eq('organization_id', context.profile.organization_id).maybeSingle() as { data: { id: string; role_key: string; permissions: Record<string, unknown> | null } | null }
    if (!requestedRole) return { success: false, error: 'Select a role from your organization.' }
    const requestedRoleIsSuperadmin = hasSuperadminRole(requestedRole.role_key, requestedRole.permissions)
    if (requestedRoleIsSuperadmin && !context.isSuperadmin) {
      return { success: false, error: 'Not authorized to assign Superadmin role.' }
    }
    let role = requestedRole
    if (requestedRoleIsSuperadmin) {
      const { data: canonicalRole } = await context.admin.from('roles').select('id, role_key, permissions')
        .eq('organization_id', context.profile.organization_id).ilike('role_key', 'superadmin').maybeSingle() as {
          data: { id: string; role_key: string; permissions: Record<string, unknown> | null } | null
        }
      if (!canonicalRole) return { success: false, error: 'The organization Superadmin role is not configured.' }
      role = canonicalRole
    }

    const { data: target } = await context.admin.from('profiles').select('id, branch_id, email, role, role_id')
      .eq('id', memberId).eq('organization_id', context.profile.organization_id).maybeSingle() as { data: { id: string; branch_id: string | null; email: string | null; role: string | null; role_id: string | null } | null }
    if (!target) return { success: false, error: 'User not found in your organization.' }
    let targetRoleIsSuperadmin = hasSuperadminRole(target.role)
    if (target.role_id) {
      const { data: currentTargetRole } = await context.admin.from('roles').select('role_key, permissions')
        .eq('id', target.role_id).eq('organization_id', context.profile.organization_id).maybeSingle() as {
          data: { role_key: string; permissions: Record<string, unknown> | null } | null
        }
      targetRoleIsSuperadmin = targetRoleIsSuperadmin || hasSuperadminRole(currentTargetRole?.role_key, currentTargetRole?.permissions)
    }
    if (targetRoleIsSuperadmin && !context.isSuperadmin) {
      return { success: false, error: 'Only a superadmin can edit a Superadmin user.' }
    }
    if (!context.isSuperadmin && target.branch_id !== context.profile.branch_id) return { success: false, error: 'You can only manage users in your branch.' }
    const normalizedPhone = phone === undefined || phone === null ? phone : normalizeIndiaPhone(phone)
    if (normalizedPhone !== undefined && normalizedPhone !== null && await hasDuplicateOrganizationPhone(context.admin, context.profile.organization_id, normalizedPhone, memberId)) {
      return { success: false, error: 'This phone number is already registered to another user in your organization.' }
    }
    const normalizedEmail = email === undefined ? undefined : normalizeEmail(email)
    if (normalizedEmail !== undefined && !normalizedEmail) return { success: false, error: 'Enter a valid email address.' }
    if (normalizedEmail && await hasDuplicateOrganizationEmail(context.admin, context.profile.organization_id, normalizedEmail, memberId)) {
      return { success: false, error: 'This email is already registered to another user in your organization.' }
    }
    const targetBranchId: string | null = requestedRoleIsSuperadmin
      ? null
      : context.isSuperadmin
        ? branchId?.trim() || ''
        : context.profile.branch_id
    if (!requestedRoleIsSuperadmin && !targetBranchId) return { success: false, error: 'Choose an active branch before assigning this role.' }
    if (!requestedRoleIsSuperadmin && targetBranchId) {
      const { data: validBranch } = await context.admin.from('branches').select('id')
        .eq('id', targetBranchId).eq('organization_id', context.profile.organization_id)
        .eq('is_active', true).maybeSingle()
      if (!validBranch) return { success: false, error: 'Select an active branch in your organization.' }
    }

    const emailChanged = normalizedEmail !== undefined && normalizedEmail !== normalizeEmail(target.email)
    if (emailChanged) {
      const { error: authEmailError } = await context.admin.auth.admin.updateUserById(memberId, {
        email: normalizedEmail,
        email_confirm: true,
      })
      if (authEmailError) {
        if (authEmailError.message.toLowerCase().includes('already') || authEmailError.message.toLowerCase().includes('exists')) {
          return { success: false, error: 'A user account with this email is already registered.' }
        }
        return { success: false, error: authEmailError.message }
      }
    }

    const { error } = await context.admin.from('profiles')
      .update({
        role_id: role.id,
        role: normalizeProfileRole(role.role_key),
        branch_id: targetBranchId,
        is_active: isActive,
        ...(phone !== undefined ? { phone: normalizedPhone?.trim() || null } : {}),
        ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
      } as never)
      .eq('id', memberId).eq('organization_id', context.profile.organization_id)
    if (error) {
      if (emailChanged && target.email) {
        const { error: rollbackError } = await context.admin.auth.admin.updateUserById(memberId, { email: target.email, email_confirm: true })
        if (rollbackError) console.error('Failed to roll back Auth email after profile update failure:', rollbackError)
      }
      return { success: false, error: error.message }
    }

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
    if ('error' in context && context.error) return { success: false, error: context.error }
    if (!memberId || memberId === context.profile.id) return { success: false, error: 'You cannot remove your own account here.' }

    const { data: target } = await context.admin.from('profiles').select('id, branch_id, role, role_id')
      .eq('id', memberId).eq('organization_id', context.profile.organization_id).maybeSingle() as {
        data: { id: string; branch_id: string | null; role: string | null; role_id: string | null } | null
      }
    if (!target) return { success: false, error: 'User not found in your organization.' }
    let targetIsSuperadmin = hasSuperadminRole(target.role)
    if (target.role_id) {
      const { data: targetRole } = await context.admin.from('roles').select('role_key, permissions')
        .eq('id', target.role_id).eq('organization_id', context.profile.organization_id).maybeSingle() as {
          data: { role_key: string; permissions: Record<string, unknown> | null } | null
        }
      targetIsSuperadmin ||= hasSuperadminRole(targetRole?.role_key, targetRole?.permissions)
    }
    if (targetIsSuperadmin && !context.isSuperadmin) return { success: false, error: 'Only a superadmin can delete a Superadmin user.' }
    if (!context.isSuperadmin && target.branch_id !== context.profile.branch_id) return { success: false, error: 'You can only manage users in your branch.' }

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
