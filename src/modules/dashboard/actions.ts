'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult } from '@/types'

// Helper to get profile and org
async function getContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role, is_available')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string; is_available: boolean } | null }

  return profile ? { supabase, user, profile } : null
}

export async function updateOrgSettingsAction(input: {
  lead_assignment_mode: 'round_robin' | 'least_busy'
  lead_assignment_fallback_agent?: string
}): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile, supabase } = ctx

  // Verify only admins/managers can update organization settings
  if (profile.role !== 'admin' && profile.role !== 'sales_manager') {
    return { success: false, error: 'Unauthorized. Admins or Managers only.' }
  }

  // Fetch current settings to merge
  const { data: org } = await supabase
    .from('organizations')
    .select('settings')
    .eq('id', profile.organization_id)
    .single() as { data: { settings: Record<string, any> | null } | null }

  const currentSettings = org?.settings || {}
  const newSettings = {
    ...currentSettings,
    lead_assignment_mode: input.lead_assignment_mode,
    lead_assignment_fallback_agent: input.lead_assignment_fallback_agent || null,
  }

  const { error } = await supabase
    .from('organizations')
    .update({ settings: newSettings } as never)
    .eq('id', profile.organization_id)

  if (error) {
    console.error('Failed to update organization settings:', error)
    return { success: false, error: 'Failed to update settings.' }
  }

  revalidatePath('/settings')
  revalidatePath('/dashboard')
  return { success: true, data: undefined, message: 'Organization settings updated successfully!' }
}

export async function toggleAgentAvailabilityAction(
  isAvailable: boolean
): Promise<ActionResult<{ is_available: boolean }>> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile, supabase } = ctx

  const { error } = await supabase
    .from('profiles')
    .update({ is_available: isAvailable } as never)
    .eq('id', profile.id)

  if (error) {
    console.error('Failed to toggle agent availability:', error)
    return { success: false, error: 'Failed to toggle availability.' }
  }

  revalidatePath('/settings')
  revalidatePath('/dashboard')
  return {
    success: true,
    data: { is_available: isAvailable },
    message: `You are now ${isAvailable ? 'available (Online) 🟢' : 'unavailable (Busy) 🔴'}.`,
  }
}
