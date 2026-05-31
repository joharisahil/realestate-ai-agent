'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

export interface RealtimeNotification {
  id: string
  created_at: string
  type: 'lead_assigned' | 'lead_activity' | 'followup_due' | 'call_missed' | 'other'
  title: string
  body: string
  is_read: boolean
  data: Record<string, any>
}

/**
 * Custom React hook to subscribe to live notifications using Supabase Realtime.
 * Automatically counts unread messages, triggers in-app speech synthesis, and syncs updates.
 */
export function useRealtimeNotifications(currentUserId: string) {
  const [notifications, setNotifications] = useState<RealtimeNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const supabase = createClient()

  // Fetch initial unread notifications
  useEffect(() => {
    if (!currentUserId) return

    async function fetchInitialNotifications() {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', currentUserId)
        .order('created_at', { ascending: false })
        .limit(20)

      if (!error && data) {
        const typedData = data as RealtimeNotification[]
        setNotifications(typedData)
        setUnreadCount(typedData.filter((n) => !n.is_read).length)
      }
    }

    fetchInitialNotifications()
  }, [currentUserId, supabase])

  // Subscribe to realtime database inserts/updates
  useEffect(() => {
    if (!currentUserId) return

    const channel = supabase
      .channel(`notifications:user_id=eq.${currentUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${currentUserId}`,
        },
        (payload) => {
          console.log('🔔 Supabase Realtime Notification Event:', payload)

          if (payload.eventType === 'INSERT') {
            const newNotif = payload.new as RealtimeNotification
            
            setNotifications((prev) => [newNotif, ...prev.slice(0, 19)])
            setUnreadCount((prev) => prev + 1)

            // ─── PREMIUM TTS / AUDIO NOTIFICATION ───────────────────────────
            try {
              // Play a clean synthesis chime
              if ('speechSynthesis' in window) {
                const utterance = new SpeechSynthesisUtterance(newNotif.title + '. ' + newNotif.body)
                utterance.volume = 0.8
                utterance.rate = 1.0
                window.speechSynthesis.speak(utterance)
              }
            } catch (err) {
              console.error('Audio chime failed:', err)
            }
          } 
          else if (payload.eventType === 'UPDATE') {
            const updatedNotif = payload.new as RealtimeNotification
            
            setNotifications((prev) =>
              prev.map((n) => (n.id === updatedNotif.id ? updatedNotif : n))
            )
            
            // Recalculate unread count
            setNotifications((prev) => {
              setUnreadCount(prev.filter((n) => !n.is_read).length)
              return prev
            })
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [currentUserId, supabase])

  return {
    notifications,
    unreadCount,
    setUnreadCount,
  }
}
