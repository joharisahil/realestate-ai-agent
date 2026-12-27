import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getRoutingSettingsDataAction } from '@/modules/routing/actions'
import RoutingManager from '@/components/settings/routing-manager'
import { isAdminLike } from '@/lib/permissions'

export default async function RoutingSettingsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase.from('profiles')
    .select('role_id, role').eq('id', user.id).maybeSingle() as {
      data: { role_id: string | null; role: string } | null
    }
  let role: { role_key: string; permissions: Record<string, boolean> } | null = null
  if (profile?.role_id) {
    const { data } = await supabase.from('roles').select('role_key, permissions')
      .eq('id', profile.role_id).maybeSingle() as {
        data: { role_key: string; permissions: Record<string, boolean> } | null
      }
    role = data
  }
  const canManageUsers = isAdminLike(profile?.role)
    || isAdminLike(role?.role_key)
    || role?.permissions?.can_manage_users === true
  if (!canManageUsers) redirect('/settings')

  const result = await getRoutingSettingsDataAction()
  return <div className="space-y-5">
    <header>
      <h1 className="text-2xl font-semibold text-slate-900">Automated Call Routing</h1>
      <p className="mt-1 text-sm text-slate-500">Set which available agent Ainvox should call first. Manual lead assignment continues to use your existing assignment mode.</p>
    </header>
    {result.success
      ? <RoutingManager agents={result.data.agents} properties={result.data.properties} propertyRules={result.data.propertyRules} />
      : <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{result.error}</p>}
  </div>
}
