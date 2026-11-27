import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import SettingsForm from '@/components/settings/settings-form'

interface OrgSettings {
  lead_assignment_mode?: 'round_robin' | 'least_busy'
  lead_assignment_fallback_agent?: string
}

export default async function SettingsPage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Fetch profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role, is_available')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string; is_available: boolean } | null }

  if (!profile) redirect('/login')

  // Fetch organization settings
  const { data: org } = await supabase
    .from('organizations')
    .select('settings')
    .eq('id', profile.organization_id)
    .single() as { data: { settings: OrgSettings | null } | null }

  const settings = org?.settings || {}
  const assignmentMode = settings.lead_assignment_mode || 'round_robin'
  const fallbackAgentId = settings.lead_assignment_fallback_agent || null

  // Fetch list of agents in the org for the fallback dropdown
  const { data: agents } = await supabase
    .from('profiles')
    .select('id, full_name')
    .eq('organization_id', profile.organization_id)
    .eq('is_active', true)
    .order('full_name') as { data: Array<{ id: string; full_name: string }> | null }

  return (
    <div className="animate-fade-in-up space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
        <p className="text-slate-500 text-sm mt-0.5">
          Manage your personal availability and auto lead assignment settings
        </p>
      </div>

      {/* Settings Form */}
      <SettingsForm
        initialMode={assignmentMode}
        initialAvailability={profile.is_available}
        fallbackAgentId={fallbackAgentId}
        userRole={profile.role}
        agents={agents || []}
      />
    </div>
  )
}
