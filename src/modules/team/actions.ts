'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { ActionResult, Profile } from '@/types'

// ─────────────────────────────────────────────────────────────────────────────
// FETCH ALL MEMBERS
// ─────────────────────────────────────────────────────────────────────────────
export async function getOrgMembersAction(): Promise<ActionResult<Profile[]>> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    // Get active user organization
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

    return { success: true, data: members || [] }
  } catch (err: any) {
    console.error('Fatal error getOrgMembersAction:', err)
    return { success: false, error: err.message || 'An unexpected error occurred' }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TOGGLE AVAILABILITY (Round Robin/Call assignment status)
// ─────────────────────────────────────────────────────────────────────────────
export async function toggleAvailabilityAction(
  memberId: string,
  isAvailable: boolean
): Promise<ActionResult> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    // Retrieve active user profile to authorize manager check
    const { data: currentUserProfile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single() as { data: { organization_id: string; role: string } | null }

    if (!currentUserProfile) return { success: false, error: 'User profile not found' }

    // Users can edit themselves. Managers/Admins can edit anyone in their organization.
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
  role: 'admin' | 'sales_manager' | 'sales_agent' | 'field_executive' | 'social_media_manager'
): Promise<ActionResult> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    // Only admins can promote/change roles
    const { data: currentUserProfile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single() as { data: { organization_id: string; role: string } | null }

    if (!currentUserProfile || currentUserProfile.role !== 'admin') {
      return { success: false, error: 'Only administrative accounts can modify team roles.' }
    }

    const { error } = await supabase
      .from('profiles')
      .update({ role } as never)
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
  role: 'admin' | 'sales_manager' | 'sales_agent' | 'field_executive' | 'social_media_manager'
}): Promise<ActionResult> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not authenticated' }

    // Authorize: Only admins and sales managers can invite/add team members
    const { data: currentUserProfile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single() as { data: { organization_id: string; role: string } | null }

    if (!currentUserProfile || !['admin', 'sales_manager'].includes(currentUserProfile.role)) {
      return { success: false, error: 'Only managers or administrators can invite team members.' }
    }

    const adminClient = createAdminClient()

    // 1. Create auth account with generic temporary password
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

    // 2. Insert profile record
    const { error: profileError } = await adminClient
      .from('profiles')
      .insert({
        id: newUserId,
        organization_id: currentUserProfile.organization_id,
        full_name: input.full_name,
        email: input.email,
        phone: input.phone || null,
        role: input.role,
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
