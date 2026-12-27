import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import SettingsNavigation from '@/components/settings/settings-navigation'
import { getBranchContext } from '@/modules/branches/context'
import { isAdminLike } from '@/lib/permissions'

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  let profile: { role_id: string | null; role: string } | null = null
  let assignedRole: { role_key: string; permissions: Record<string, boolean> } | null = null
  try {
    const profileResult = await supabase.from('profiles').select('role_id, role').eq('id', user.id).single()
    profile = profileResult.data
    if (profile?.role_id) {
      const roleResult = await supabase.from('roles').select('role_key, permissions').eq('id', profile.role_id).single() as { data: { role_key: string; permissions: Record<string, boolean> } | null; error: unknown }
      assignedRole = roleResult.data
    }
  } catch (error) {
    console.error('Settings role permission lookup failed:', error)
  }

  const canManageUsers = user.email === 'sonu.owner@estateflow.in'
    || isAdminLike(profile?.role)
    || isAdminLike(assignedRole?.role_key)
    || assignedRole?.permissions?.can_manage_users === true
  const branchContext = await getBranchContext()

  return <div className="space-y-5">
    <SettingsNavigation canManageUsers={canManageUsers} isSuperadmin={branchContext?.isSuperadmin ?? false} />
    {children}
  </div>
}
