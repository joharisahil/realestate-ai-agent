import type { Attendance } from '@/types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SupabaseClientAny = any

/**
 * Attendance Tracking Service for EstateFlow CRM.
 * Manages daily attendance check-ins and check-outs with GPS coordinates and selfies.
 */
export class AttendanceService {
  /**
   * Retrieves the attendance record for a user for the current date.
   */
  static async getTodayAttendance(
    supabase: SupabaseClientAny,
    userId: string
  ): Promise<Attendance | null> {
    const todayStr = new Date().toISOString().split('T')[0]

    try {
      const { data, error } = await supabase
        .from('attendance')
        .select('*')
        .eq('user_id', userId)
        .eq('date', todayStr)
        .maybeSingle() as { data: Attendance | null; error: any }

      if (error) {
        console.error('Error fetching today\'s attendance:', error)
        return null
      }

      return data
    } catch (err) {
      console.error('Fatal error fetching today\'s attendance:', err)
      return null
    }
  }

  /**
   * Performs check-in for an agent.
   */
  static async checkIn(
    supabase: SupabaseClientAny,
    userId: string,
    organizationId: string,
    lat: number | null,
    lng: number | null,
    selfieUrl: string | null,
    notes?: string
  ): Promise<{ success: boolean; data?: Attendance; error?: string }> {
    const todayStr = new Date().toISOString().split('T')[0]

    try {
      // 1. Verify if today's check-in already exists
      const existing = await this.getTodayAttendance(supabase, userId)
      if (existing) {
        return { success: false, error: 'You are already checked in for today.' }
      }

      // 2. Perform insert
      const { data, error } = await supabase
        .from('attendance')
        .insert({
          organization_id: organizationId,
          user_id: userId,
          date: todayStr,
          check_in_at: new Date().toISOString(),
          check_in_lat: lat,
          check_in_lng: lng,
          selfie_url: selfieUrl,
          notes: notes || null,
        } as never)
        .select('*')
        .single() as { data: Attendance | null; error: any }

      if (error || !data) {
        console.error('Error checking in database:', error)
        return { success: false, error: error?.message || 'Failed to record check-in' }
      }

      return { success: true, data }
    } catch (err: any) {
      console.error('Fatal error in checkIn:', err)
      return { success: false, error: err.message || 'An unexpected error occurred during check-in.' }
    }
  }

  /**
   * Performs check-out for an agent.
   */
  static async checkOut(
    supabase: SupabaseClientAny,
    userId: string,
    lat: number | null,
    lng: number | null,
    notes?: string
  ): Promise<{ success: boolean; data?: Attendance; error?: string }> {
    const todayStr = new Date().toISOString().split('T')[0]

    try {
      // 1. Verify if today's check-in exists
      const existing = await this.getTodayAttendance(supabase, userId)
      if (!existing) {
        return { success: false, error: 'No check-in record found for today.' }
      }

      if (existing.check_out_at) {
        return { success: false, error: 'You have already checked out for today.' }
      }

      // 2. Update existing check-out details
      const { data, error } = await supabase
        .from('attendance')
        .update({
          check_out_at: new Date().toISOString(),
          check_out_lat: lat,
          check_out_lng: lng,
          notes: notes ? `${existing.notes ? existing.notes + ' | ' : ''}${notes}` : existing.notes,
        } as never)
        .eq('id', existing.id)
        .select('*')
        .single() as { data: Attendance | null; error: any }

      if (error || !data) {
        console.error('Error checking out database:', error)
        return { success: false, error: error?.message || 'Failed to record check-out' }
      }

      return { success: true, data }
    } catch (err: any) {
      console.error('Fatal error in checkOut:', err)
      return { success: false, error: err.message || 'An unexpected error occurred during check-out.' }
    }
  }

  /**
   * Retrieves historical attendance records for an agent.
   */
  static async getAttendanceHistory(
    supabase: SupabaseClientAny,
    userId: string,
    limit = 30
  ): Promise<Attendance[]> {
    try {
      const { data, error } = await supabase
        .from('attendance')
        .select('*')
        .eq('user_id', userId)
        .order('date', { ascending: false })
        .limit(limit) as { data: Attendance[] | null; error: any }

      if (error) {
        console.error('Error fetching attendance history:', error)
        return []
      }

      return data || []
    } catch (err) {
      console.error('Fatal error fetching attendance history:', err)
      return []
    }
  }

  /**
   * Retrieves today's attendance log organization-wide (Admins & Managers)
   */
  static async getOrgAttendanceToday(
    supabase: SupabaseClientAny,
    organizationId: string
  ): Promise<Array<Attendance & { profiles: { full_name: string; avatar_url: string | null } | null }>> {
    const todayStr = new Date().toISOString().split('T')[0]

    try {
      const { data, error } = await supabase
        .from('attendance')
        .select('*, profiles:user_id (full_name, avatar_url)')
        .eq('organization_id', organizationId)
        .eq('date', todayStr) as { data: any[] | null; error: any }

      if (error) {
        console.error('Error fetching org today attendance:', error)
        return []
      }

      return data || []
    } catch (err) {
      console.error('Fatal error fetching org today attendance:', err)
      return []
    }
  }
}
