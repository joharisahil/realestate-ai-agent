import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getOrganizationRolesAction } from '@/modules/roles/actions'
import RolesManager from '@/components/settings/roles-manager'
import { isAdminLike } from '@/lib/permissions'

export default async function RolesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  let role: { role_key: string; permissions: Record<string, boolean> } | null = null
  let permissionLookupFailed = false
  try {
    const { data: profile, error: profileError } = await supabase.from('profiles').select('role_id').eq('id', user.id).single()
    permissionLookupFailed = Boolean(profileError || !profile)
    if (profile?.role_id) {
      const roleResult = await supabase.from('roles').select('role_key, permissions').eq('id', profile.role_id).single() as { data: { role_key: string; permissions: Record<string, boolean> } | null; error: unknown }
      role = roleResult.data
      permissionLookupFailed ||= Boolean(roleResult.error || !roleResult.data)
    } else permissionLookupFailed = true
  } catch (error) {
    console.error('Role page permission lookup failed:', error)
    permissionLookupFailed = true
  }
  const isOwner = user.email === 'sonu.owner@estateflow.in'
  if (!isOwner && !permissionLookupFailed && !isAdminLike(role?.role_key) && !role?.permissions?.can_manage_users) redirect('/settings')
  const result = await getOrganizationRolesAction()
  return <div className="space-y-5"><header><h1 className="text-2xl font-semibold text-slate-900">Roles &amp; Permissions</h1><p className="mt-1 text-sm text-slate-500">Create organization roles and configure their access permissions.</p></header>{result.success ? <RolesManager roles={result.data} /> : <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{result.error}</p>}</div>
}

