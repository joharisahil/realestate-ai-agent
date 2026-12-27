'use server'

import { createClient } from '@/lib/supabase/server'
import { AttendanceService } from '@/services/attendance.service'
import type { Attendance, ActionResult } from '@/types'
import { revalidatePath } from 'next/cache'
import { isManagerLike } from '@/lib/permissions'

/**
 * Helper to fetch authenticated user context
 */
async function getContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role, role_id')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string; role_id: string | null } | null }

  if (!profile) return null
  const { data: role } = profile.role_id
    ? await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
    : { data: null }
  return { supabase, user, profile: { ...profile, role: role?.role_key || profile.role } }
}

/**
 * Fetches the user's attendance status for today
 */
export async function getTodayAttendanceAction(): Promise<ActionResult<Attendance | null>> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  try {
    const data = await AttendanceService.getTodayAttendance(ctx.supabase, ctx.profile.id)
    return { success: true, data }
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to fetch status' }
  }
}

/**
 * Performs check-in for the current user
 */
export async function checkInAction(input: {
  lat: number | null
  lng: number | null
  selfieUrl: string | null
  notes?: string
}): Promise<ActionResult<Attendance>> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  try {
    const res = await AttendanceService.checkIn(
      ctx.supabase,
      ctx.profile.id,
      ctx.profile.organization_id,
      input.lat,
      input.lng,
      input.selfieUrl,
      input.notes
    )

    if (!res.success || !res.data) {
      return { success: false, error: res.error || 'Failed to check in' }
    }

    revalidatePath('/attendance')
    return { success: true, data: res.data, message: 'Successfully checked in!' }
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to check in' }
  }
}

/**
 * Performs check-out for the current user
 */
export async function checkOutAction(input: {
  lat: number | null
  lng: number | null
  notes?: string
}): Promise<ActionResult<Attendance>> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  try {
    const res = await AttendanceService.checkOut(
      ctx.supabase,
      ctx.profile.id,
      input.lat,
      input.lng,
      input.notes
    )

    if (!res.success || !res.data) {
      return { success: false, error: res.error || 'Failed to check out' }
    }

    revalidatePath('/attendance')
    return { success: true, data: res.data, message: 'Successfully checked out!' }
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to check out' }
  }
}

/**
 * Fetches the user's historical attendance records
 */
export async function getAttendanceHistoryAction(limit = 10): Promise<ActionResult<Attendance[]>> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  try {
    const data = await AttendanceService.getAttendanceHistory(ctx.supabase, ctx.profile.id, limit)
    return { success: true, data }
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to fetch history' }
  }
}

/**
 * Fetches today's attendance log for the entire organization (Admins/Managers only)
 */
export async function getOrgAttendanceTodayAction(): Promise<
  ActionResult<Array<Attendance & { profiles: { full_name: string; avatar_url: string | null } | null }>>
> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  if (!isManagerLike(ctx.profile.role)) {
    return { success: false, error: 'Unauthorized. Managers and admins only.' }
  }

  try {
    const data = await AttendanceService.getOrgAttendanceToday(ctx.supabase, ctx.profile.organization_id)
    return { success: true, data }
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to fetch org logs' }
  }
}
