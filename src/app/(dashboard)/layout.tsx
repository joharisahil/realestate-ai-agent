import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import DashboardShell from '@/components/layout/dashboard-shell'
import type { Profile, Organization } from '@/types'
import { getBranchContext } from '@/modules/branches/context'
import { getBranchesForOrg } from '@/modules/branches/queries'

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
    .select('full_name, email, avatar_url, role, role_id, branch_id, organization_id, is_available')
    .eq('id', user.id)
    .single() as { data: Pick<Profile, 'full_name' | 'email' | 'avatar_url' | 'role' | 'role_id' | 'branch_id' | 'organization_id' | 'is_available'> | null }

  const branchContext = await getBranchContext()
  const branches = branchContext?.isSuperadmin && profile?.organization_id
    ? await getBranchesForOrg(profile.organization_id)
    : []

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
        userRole={branchContext?.role ?? profile?.role ?? ''}
        isSuperadmin={branchContext?.isSuperadmin ?? false}
        branches={branches.map(branch => ({ id: branch.id, name: branch.name, is_default: branch.is_default }))}
        activeBranchId={branchContext?.branchId ?? null}
      isAvailable={profile?.is_available ?? false}
    >{children}</DashboardShell>
  )
}
