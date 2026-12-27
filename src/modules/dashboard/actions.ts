'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult } from '@/types'
import { isAdminLike, isManagerLike } from '@/lib/permissions'

// Helper to get profile and org
async function getContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role, role_id, is_available')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string; role_id: string | null; is_available: boolean } | null }

  if (!profile) return null
  const { data: roleRecord } = profile.role_id
    ? await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
    : { data: null }
  return { supabase, user, profile: { ...profile, role: roleRecord?.role_key || profile.role } }
}

export async function updateOrgSettingsAction(input: {
  lead_assignment_mode: 'round_robin' | 'least_busy'
  lead_assignment_fallback_agent?: string
}): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile, supabase } = ctx

  // Verify only admins/managers can update organization settings
  if (!isManagerLike(profile.role)) {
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

export async function updateBusinessHoursAction(input: {
  start: string
  end: string
  breakStart: string
  breakEnd: string
  timezone?: string
}): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }
  const { profile, supabase } = ctx
  if (!isAdminLike(profile.role)) return { success: false, error: 'Only organization admins can update business hours.' }

  const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
  const startMinute = Number(input.start?.slice(0, 2)) * 60 + Number(input.start?.slice(3))
  const endMinute = Number(input.end?.slice(0, 2)) * 60 + Number(input.end?.slice(3))
  const breakStartMinute = Number(input.breakStart?.slice(0, 2)) * 60 + Number(input.breakStart?.slice(3))
  const breakEndMinute = Number(input.breakEnd?.slice(0, 2)) * 60 + Number(input.breakEnd?.slice(3))
  const timezone = input.timezone?.trim() || 'Asia/Kolkata'
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }) } catch {
    return { success: false, error: 'Enter a valid timezone.' }
  }
  if (!validTime(input.start) || !validTime(input.end) || !validTime(input.breakStart) || !validTime(input.breakEnd)
    || startMinute >= endMinute || breakStartMinute >= breakEndMinute
    || breakStartMinute < startMinute || breakEndMinute > endMinute) {
    return { success: false, error: 'Choose valid business hours and a break fully inside them.' }
  }

  const { data: org, error: readError } = await supabase.from('organizations')
    .select('settings').eq('id', profile.organization_id).maybeSingle() as {
      data: { settings: Record<string, any> | null } | null; error: { message: string } | null
    }
  if (readError) return { success: false, error: readError.message }
  const settings = org?.settings || {}
  const updatedSettings = {
    ...settings,
    business_hours: { start: input.start, end: input.end, timezone },
    breaks: [{ start: input.breakStart, end: input.breakEnd, label: 'Lunch' }],
    after_hours_action: settings.after_hours_action || 'text_and_queue',
  }
  const { error } = await supabase.from('organizations')
    .update({ settings: updatedSettings } as never).eq('id', profile.organization_id)
  if (error) return { success: false, error: error.message }
  revalidatePath('/settings')
  revalidatePath('/settings/general')
  return { success: true, data: undefined, message: 'Business hours saved.' }
}

export async function updateOfficeDetailsAction(input: {
  officeAddress: string
  officeMapUrl: string
  inboundNumber: string
}): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }
  const { profile, supabase } = ctx
  if (!isAdminLike(profile.role)) return { success: false, error: 'Only organization admins can update office details.' }

  const officeAddress = input.officeAddress.trim().slice(0, 500)
  const officeMapUrl = input.officeMapUrl.trim().slice(0, 2000)
  const inboundNumber = input.inboundNumber.trim().slice(0, 32)
  if (officeMapUrl) {
    try {
      const url = new URL(officeMapUrl)
      if (url.protocol !== 'https:') return { success: false, error: 'Office map URL must use HTTPS.' }
    } catch {
      return { success: false, error: 'Enter a valid office map URL.' }
    }
  }
  if (inboundNumber && !/^\+?[0-9 ()-]{8,24}$/.test(inboundNumber)) {
    return { success: false, error: 'Enter a valid Ainvox inbound phone number.' }
  }

  const { data: org, error: readError } = await supabase.from('organizations')
    .select('settings').eq('id', profile.organization_id).maybeSingle() as {
      data: { settings: Record<string, unknown> | null } | null; error: { message: string } | null
    }
  if (readError) return { success: false, error: readError.message }
  const { error } = await supabase.from('organizations').update({
    settings: {
      ...(org?.settings || {}),
      office_address: officeAddress || null,
      office_map_url: officeMapUrl || null,
      ainvox_inbound_number: inboundNumber || null,
    },
  } as never).eq('id', profile.organization_id)
  if (error) return { success: false, error: error.message }
  revalidatePath('/settings')
  return { success: true, data: undefined, message: 'Office details saved.' }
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
