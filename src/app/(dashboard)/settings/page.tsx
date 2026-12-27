import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import SettingsForm from '@/components/settings/settings-form'
import BusinessHoursForm from '@/components/settings/business-hours-form'
import type { BusinessHoursFormValues } from '@/components/settings/business-hours-form'
import OfficeDetailsForm from '@/components/settings/office-details-form'
import { isAdminLike } from '@/lib/permissions'

interface OrgSettings {
  lead_assignment_mode?: 'round_robin' | 'least_busy'
  lead_assignment_fallback_agent?: string
  business_hours?: { start?: string; end?: string; timezone?: string }
  breaks?: Array<{ start?: string; end?: string; label?: string }>
  office_address?: string | null
  office_map_url?: string | null
  ainvox_inbound_number?: string | null
}

export default async function SettingsPage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Fetch profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role, role_id, is_available')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string; role_id: string | null; is_available: boolean } | null }

  if (!profile) redirect('/login')

  const { data: assignedRole } = profile.role_id
    ? await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
    : { data: null }
  const effectiveRole = assignedRole?.role_key || profile.role

  // Fetch organization settings
  const { data: org } = await supabase
    .from('organizations')
    .select('settings')
    .eq('id', profile.organization_id)
    .single() as { data: { settings: OrgSettings | null } | null }

  const settings = org?.settings || {}
  const assignmentMode = settings.lead_assignment_mode || 'round_robin'
  const fallbackAgentId = settings.lead_assignment_fallback_agent || null
  const businessHours = settings.business_hours || {}
  const firstBreak = settings.breaks?.[0] || {}
  const businessHoursValues: BusinessHoursFormValues = {
    start: businessHours.start || '09:00',
    end: businessHours.end || '18:00',
    breakStart: firstBreak.start || '13:00',
    breakEnd: firstBreak.end || '14:00',
    timezone: businessHours.timezone || 'Asia/Kolkata',
  }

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
        userRole={effectiveRole}
        agents={agents || []}
      />
      {isAdminLike(effectiveRole) && <>
        <BusinessHoursForm initialValues={businessHoursValues} />
        <OfficeDetailsForm initialValues={{
          officeAddress: settings.office_address || '',
          officeMapUrl: settings.office_map_url || '',
          inboundNumber: settings.ainvox_inbound_number || '',
        }} />
      </>}
    </div>
  )
}
