import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import DashboardShell from '@/components/layout/dashboard-shell'
import type { Profile, Organization } from '@/types'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email, avatar_url, role, organization_id')
    .eq('id', user.id)
    .single() as { data: Pick<Profile, 'full_name' | 'email' | 'avatar_url' | 'role' | 'organization_id'> | null }

  const { data: org } = profile?.organization_id
    ? await supabase
        .from('organizations')
        .select('name')
        .eq('id', profile.organization_id)
        .single() as { data: Pick<Organization, 'name'> | null }
    : { data: null }

  return (
    <DashboardShell
        userId={user.id}
        userName={profile?.full_name ?? user.email ?? 'User'}
        userEmail={profile?.email ?? user.email ?? ''}
        orgName={org?.name ?? 'Your Organization'}
        avatarUrl={profile?.avatar_url ?? null}
        userRole={profile?.role ?? ''}
        >{children}</DashboardShell>
  )
}
