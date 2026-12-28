import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getOrganizationRolesAction } from '@/modules/roles/actions'
import UserInviteForm from '@/components/settings/user-invite-form'
import { isAdminLike } from '@/lib/permissions'
import { getBranchById, getBranchesForOrg } from '@/modules/branches/queries'
import { getBranchContext } from '@/modules/branches/context'
import { getOrgMembersAction } from '@/modules/team/actions'

type UserManagementProfile = { role_id: string | null; organization_id: string; role: string; branch_id: string | null }

export default async function SettingsUsersPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const branchContext = await getBranchContext()
  if (!branchContext) redirect('/login')
  let profile: UserManagementProfile | null = null
  let profileError: unknown = null
  let role: { role_key: string; permissions: Record<string, boolean> } | null = null
  let roleLookupError: unknown = null
  try {
    const profileResult = await supabase.from('profiles').select('role_id, organization_id, role, branch_id').eq('id', user.id).single() as unknown as { data: UserManagementProfile | null; error: unknown }
    profile = profileResult.data
    profileError = profileResult.error
    if (profile?.role_id) {
      const result = await supabase.from('roles').select('role_key, permissions').eq('id', profile.role_id).single() as unknown as { data: { role_key: string; permissions: Record<string, boolean> } | null; error: unknown }
      role = result.data
      roleLookupError = result.error
    } else if (profile) roleLookupError = new Error('User has no assigned role')
  } catch (error) {
    roleLookupError = error
  }
  const permissionLookupFailed = Boolean(profileError || roleLookupError || !profile)
  const isOwner = user.email === 'sonu.owner@estateflow.in'
  if (!isOwner && !permissionLookupFailed && !isAdminLike(profile?.role) && !isAdminLike(role?.role_key) && !role?.permissions?.can_manage_users) redirect('/settings')
  const rolesResult = await getOrganizationRolesAction()
  const usersResult = await getOrgMembersAction()
  const users = usersResult.success ? usersResult.data : []
  const canManageUsers = isOwner || isAdminLike(profile?.role) || isAdminLike(role?.role_key) || role?.permissions?.can_manage_users === true
  const isSuperadmin = branchContext.isSuperadmin
  let branches = isSuperadmin ? await getBranchesForOrg(branchContext.organizationId) : []
  if (!isSuperadmin && branchContext.branchId) {
    const branch = await getBranchById(branchContext.branchId)
    if (branch) branches = [branch]
  }
  return <div className="space-y-5"><header><h1 className="text-2xl font-semibold text-slate-900">User Management</h1><p className="mt-1 text-sm text-slate-500">Manage organization members and their assigned roles.</p></header>{rolesResult.success ? <UserInviteForm roles={rolesResult.data} users={users} currentUserId={user.id} canManageUsers={canManageUsers} isSuperadmin={isSuperadmin} branches={branches.map(({ id, name }) => ({ id, name }))} creatorBranchId={branchContext.branchId} showBranchLabel={isSuperadmin && !branchContext.branchId} /> : <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{rolesResult.error}</p>}</div>
}

