import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { isSuperadmin as isSuperadminRole } from '@/lib/permissions'

export const ACTIVE_BRANCH_COOKIE = 'active_branch_id'
export const LEGACY_ACTIVE_BRANCH_COOKIE = 'estateflow_active_branch'
const NO_BRANCH_ID = '00000000-0000-0000-0000-000000000000'

export interface BranchContext {
  supabase: Awaited<ReturnType<typeof createClient>>
  userId: string
  organizationId: string
  role: string
  isSuperadmin: boolean
  branchId: string | null
  hasBranchSelection: boolean
}

export async function getBranchContext(): Promise<BranchContext | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase.from('profiles')
    .select('organization_id, branch_id, role, role_id')
    .eq('id', user.id)
    .maybeSingle() as { data: { organization_id: string; branch_id: string | null; role: string | null; role_id: string | null } | null }
  if (!profile) return null

  // FIX: profile.role === 'superadmin' must take precedence over roles.role_key
  const profileRole = (profile.role || '').trim().toLowerCase()
  let role = profile.role || ''
  if (profile.role_id && profileRole !== 'superadmin') {
    const { data: assignedRole } = await supabase.from('roles')
      .select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
    role = assignedRole?.role_key || role
  }

  const superadmin = isSuperadminRole(role)
  const cookieStore = await cookies()
  const selectedBranch = cookieStore.get(ACTIVE_BRANCH_COOKIE)?.value || cookieStore.get(LEGACY_ACTIVE_BRANCH_COOKIE)?.value || null

  return {
    supabase,
    userId: user.id,
    organizationId: profile.organization_id,
    role,
    isSuperadmin: superadmin,
    branchId: superadmin ? (selectedBranch === 'all' ? null : selectedBranch) : profile.branch_id,
    hasBranchSelection: !superadmin || selectedBranch !== null,
  }
}

/** Applies the current user's branch boundary to a Supabase query. */
export function applyBranchScope<T>(query: T, context: Pick<BranchContext, 'isSuperadmin' | 'branchId'>): T {
  if (context.isSuperadmin && !context.branchId) return query
  const scoped = query as { eq: (column: string, value: string) => unknown }
  return scoped.eq('branch_id', context.branchId || NO_BRANCH_ID) as T
}