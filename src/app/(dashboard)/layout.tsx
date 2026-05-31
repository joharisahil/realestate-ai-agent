import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import AppHeader from '@/components/layout/app-header'
import BottomNav from '@/components/layout/bottom-nav'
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
    <div className="min-h-screen bg-zinc-950">
      <AppHeader
        userId={user.id}
        userName={profile?.full_name ?? user.email ?? 'User'}
        orgName={org?.name ?? 'Your Organization'}
        avatarUrl={profile?.avatar_url ?? null}
      />
      <main className="page-content page-container">
        {children}
      </main>
      <BottomNav />
    </div>
  )
}
