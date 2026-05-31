import { createAdminClient } from '@/lib/supabase/admin'

export interface CreateNotificationOptions {
  organizationId: string
  userId: string // recipient agent profile ID
  type: 'lead_assigned' | 'lead_activity' | 'followup_due' | 'call_missed' | 'other'
  title: string
  body: string
  data?: Record<string, any>
}

/**
 * Realtime Notification Dispatcher Service for EstateFlow CRM.
 * Saves notification records in database using service role client to bypass RLS.
 */
export class NotificationService {
  /**
   * Dispatches a realtime notification to a specific agent.
   */
  static async sendNotification(options: CreateNotificationOptions): Promise<string | null> {
    const admin = createAdminClient()

    try {
      const { data, error } = await admin
        .from('notifications')
        .insert({
          organization_id: options.organizationId,
          user_id: options.userId,
          type: options.type,
          title: options.title,
          body: options.body,
          data: options.data || {},
          is_read: false,
        } as never)
        .select('id')
        .single() as { data: { id: string } | null; error: any }

      if (error || !data) {
        console.error('❌ Failed to record notification in Supabase:', error)
        return null
      }

      console.log(`🔔 Notification dispatched to User ${options.userId}: "${options.title}"`)
      return data.id
    } catch (err) {
      console.error('Fatal dispatching notification:', err)
      return null
    }
  }
}
