'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult, Json } from '@/types'
import { isAdminLike } from '@/lib/permissions'

export interface RoleRecord {
  id: string
  organization_id: string
  role_key: string
  permissions: Record<string, boolean>
}

const PERMISSION_KEYS = ['can_view_leads', 'can_edit_leads', 'can_view_reception', 'can_view_reports', 'can_manage_users'] as const

async function getRoleAdminContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase.from('profiles').select('organization_id, role_id, role').eq('id', user.id).single()
  if (!profile) return null
  const { data: role } = profile.role_id
    ? await supabase.from('roles').select('role_key, permissions').eq('id', profile.role_id).single() as { data: { role_key: string; permissions: Record<string, boolean> } | null }
    : { data: null }
  if (!isAdminLike(profile.role) && !isAdminLike(role?.role_key) && !role?.permissions?.can_manage_users) return null
  return { supabase, organizationId: profile.organization_id }
}

export async function getOrganizationRolesAction(): Promise<ActionResult<RoleRecord[]>> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }
  const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user.id).single()
  if (!profile) return { success: false, error: 'Profile not found' }
  const { data, error } = await supabase.from('roles').select('id, organization_id, role_key, permissions')
    .eq('organization_id', profile.organization_id).order('role_key') as { data: RoleRecord[] | null; error: { message: string } | null }
  if (error) return { success: false, error: error.message }
  return { success: true, data: data || [] }
}

export async function createOrganizationRoleAction(input: { name: string; permissions: Record<string, boolean> }): Promise<ActionResult> {
  const context = await getRoleAdminContext()
  if (!context) return { success: false, error: 'Only users with Manage Users permission can create roles.' }
  const name = input.name.trim()
  if (!name || name.length > 60) return { success: false, error: 'Enter a role name up to 60 characters.' }
  const roleKey = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  const permissions = Object.fromEntries(PERMISSION_KEYS.map((key) => [key, input.permissions[key] === true]))
  const { error } = await context.supabase.from('roles').insert({
    organization_id: context.organizationId,
    role_key: roleKey,
    permissions: permissions as Json,
  } as never)
  if (error) return { success: false, error: error.code === '23505' ? 'A role with this name already exists.' : error.message }
  revalidatePath('/settings/roles')
  revalidatePath('/settings/users')
  return { success: true, data: undefined, message: 'Role created.' }
}

