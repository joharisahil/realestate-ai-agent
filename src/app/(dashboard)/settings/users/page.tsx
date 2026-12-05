import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getOrganizationRolesAction } from '@/modules/roles/actions'
import UserInviteForm from '@/components/settings/user-invite-form'

export default async function SettingsUsersPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  let profile: { role_id: string | null; organization_id: string; role: string } | null = null
  let profileError: unknown = null
  let role: { role_key: string; permissions: Record<string, boolean> } | null = null
  let roleLookupError: unknown = null
  try {
    const profileResult = await supabase.from('profiles').select('role_id, organization_id, role').eq('id', user.id).single()
    profile = profileResult.data
    profileError = profileResult.error
    if (profile?.role_id) {
      const result = await supabase.from('roles').select('role_key, permissions').eq('id', profile.role_id).single() as { data: { role_key: string; permissions: Record<string, boolean> } | null; error: unknown }
      role = result.data
      roleLookupError = result.error
    } else if (profile) roleLookupError = new Error('User has no assigned role')
  } catch (error) {
    roleLookupError = error
  }
  const permissionLookupFailed = Boolean(profileError || roleLookupError || !profile)
  const isOwner = user.email === 'sonu.owner@estateflow.in'
  if (!isOwner && !permissionLookupFailed && profile?.role !== 'admin' && role?.role_key !== 'admin' && !role?.permissions?.can_manage_users) redirect('/settings')
  const rolesResult = await getOrganizationRolesAction()
  const { data: users } = profile ? await supabase.from('profiles').select('id, full_name, email, role, role_id, is_active, is_available').eq('organization_id', profile.organization_id).order('full_name') as { data: Array<{ id: string; full_name: string; email: string; role: string; role_id: string | null; is_active: boolean; is_available: boolean }> | null } : { data: null }
  const canManageUsers = isOwner || profile?.role === 'admin' || role?.role_key.toLowerCase() === 'admin' || role?.permissions?.can_manage_users === true
  return <div className="space-y-5"><header><h1 className="text-2xl font-semibold text-slate-900">User Management</h1><p className="mt-1 text-sm text-slate-500">Manage organization members and their assigned roles.</p></header>{rolesResult.success ? <UserInviteForm roles={rolesResult.data} users={users || []} currentUserId={user.id} canManageUsers={canManageUsers} /> : <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{rolesResult.error}</p>}</div>
}

