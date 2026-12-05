import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import SettingsNavigation from '@/components/settings/settings-navigation'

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
    || profile?.role === 'admin'
    || assignedRole?.role_key === 'admin'
    || assignedRole?.permissions?.can_manage_users === true

  return <div className="space-y-5">
    <SettingsNavigation canManageUsers={canManageUsers} />
    {children}
  </div>
}
