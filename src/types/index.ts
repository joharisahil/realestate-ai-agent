export * from './enums'
export * from './database'

// Re-export commonly used database types
import type { Database } from './database'

export type Organization = Database['public']['Tables']['organizations']['Row']
export type Profile = Database['public']['Tables']['profiles']['Row']
export type Lead = Database['public']['Tables']['leads']['Row']
export type Property = Database['public']['Tables']['properties']['Row']
export type Call = Database['public']['Tables']['calls']['Row']
export type Activity = Database['public']['Tables']['activities']['Row']
export type Followup = Database['public']['Tables']['followups']['Row']
export type Attendance = Database['public']['Tables']['attendance']['Row']
export type Notification = Database['public']['Tables']['notifications']['Row']
export type Branch = Database['public']['Tables']['branches']['Row']

// Common response type for server actions
export type ActionResult<T = void> =
  | { success: true; data: T; message?: string }
  | { success: false; error: string; fieldErrors?: Record<string, string[]> }

// Pagination
export interface PaginationParams {
  page?: number
  limit?: number
}

export interface PaginatedResult<T> {
  data: T[]
  count: number
  page: number
  limit: number
  totalPages: number
}

// Lead with joined relations
export interface LeadWithAgent extends Lead {
  agent?: Pick<Profile, 'id' | 'full_name' | 'email' | 'phone' | 'avatar_url'> | null
}

// Dashboard stats
export interface DashboardStats {
  leadsToday: number
  callsToday: number
  followupsDue: number
  hotLeads: number
  conversions: number
  activeAgents: number
  totalProperties: number
}
