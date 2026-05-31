'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult } from '@/types'

// Helper to get authenticated context
async function getContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string } | null }

  return profile ? { supabase, user, profile } : null
}

export async function markNotificationReadAction(id: string): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { error } = await ctx.supabase
    .from('notifications')
    .update({ is_read: true } as never)
    .eq('id', id)
    .eq('user_id', ctx.user.id)

  if (error) {
    console.error('Failed to mark notification as read:', error)
    return { success: false, error: 'Failed to update notification.' }
  }

  revalidatePath('/notifications')
  revalidatePath('/dashboard')
  return { success: true, data: undefined }
}

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { error } = await ctx.supabase
    .from('notifications')
    .update({ is_read: true } as never)
    .eq('user_id', ctx.user.id)
    .eq('is_read', false)

  if (error) {
    console.error('Failed to mark all notifications as read:', error)
    return { success: false, error: 'Failed to update notifications.' }
  }

  revalidatePath('/notifications')
  revalidatePath('/dashboard')
  return { success: true, data: undefined, message: 'All notifications marked as read!' }
}
