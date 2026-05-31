'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bell, ChevronDown, Check, UserPlus, PhoneOff, Calendar, Activity, Info, Inbox } from 'lucide-react'
import { getInitials } from '@/lib/utils'
import { useRealtimeNotifications } from '@/hooks/use-realtime-notifications'
import { markNotificationReadAction, markAllNotificationsReadAction } from '@/modules/notifications/actions'
import { formatDistanceToNow } from 'date-fns'
import { AnimatePresence, motion } from 'framer-motion'

interface AppHeaderProps {
  userId: string
  userName: string
  orgName: string
  avatarUrl: string | null
}

const getNotificationIcon = (type: string) => {
  switch (type) {
    case 'lead_assigned':
      return <UserPlus className="w-4 h-4 text-rose-400" />
    case 'call_missed':
      return <PhoneOff className="w-4 h-4 text-red-400" />
    case 'followup_due':
      return <Calendar className="w-4 h-4 text-amber-400" />
    case 'lead_activity':
      return <Activity className="w-4 h-4 text-emerald-400" />
    default:
      return <Info className="w-4 h-4 text-blue-400" />
  }
}

const getNotificationBg = (type: string) => {
  switch (type) {
    case 'lead_assigned':
      return 'bg-rose-500/10 border-rose-500/20'
    case 'call_missed':
      return 'bg-red-500/10 border-red-500/20'
    case 'followup_due':
      return 'bg-amber-500/10 border-amber-500/20'
    case 'lead_activity':
      return 'bg-emerald-500/10 border-emerald-500/20'
    default:
      return 'bg-blue-500/10 border-blue-500/20'
  }
}

export default function AppHeader({ userId, userName, orgName, avatarUrl }: AppHeaderProps) {
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const router = useRouter()
  
  // Realtime hook
  const { notifications, unreadCount } = useRealtimeNotifications(userId)

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  const handleNotificationClick = async (id: string, isRead: boolean, data?: Record<string, any>) => {
    setIsOpen(false)
    
    // Optimistic redirect, mark as read in background
    if (!isRead) {
      await markNotificationReadAction(id)
    }

    if (data?.lead_id) {
      router.push(`/leads/${data.lead_id}`)
    } else {
      router.push('/notifications')
    }
  }

  const handleMarkAllRead = async () => {
    await markAllNotificationsReadAction()
  }

  return (
    <header className="app-header px-4 flex items-center justify-between relative z-40 bg-zinc-950/80 backdrop-blur-md border-b border-zinc-800/80">
      {/* Left: Org + user info */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          {/* Logo mark */}
          <div className="w-7 h-7 rounded-lg gradient-brand flex items-center justify-center shrink-0">
            <span className="text-white font-bold text-sm">E</span>
          </div>
          <div className="hidden sm:block">
            <p className="text-xs text-zinc-500 leading-none">EstateFlow</p>
            <p className="text-sm font-semibold text-white leading-tight truncate max-w-[140px]">
              {orgName}
            </p>
          </div>
        </div>
      </div>

      {/* Right: Notifications + Avatar */}
      <div className="flex items-center gap-3">
        {/* Notification bell container */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setIsOpen(!isOpen)}
            className={`relative w-9 h-9 rounded-xl border flex items-center justify-center transition-all active:scale-95 ${
              isOpen
                ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
            }`}
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            
            {/* Glowing Unread badge */}
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4.5 h-4.5 rounded-full bg-rose-500 flex items-center justify-center shadow-[0_0_12px_rgba(244,63,94,0.5)] border border-zinc-950 animate-pulse">
                <span className="text-white text-[9px] font-bold">{unreadCount}</span>
              </span>
            )}
          </button>

          {/* Glassmorphism Notification Dropdown */}
          <AnimatePresence>
            {isOpen && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-zinc-900/90 backdrop-blur-xl border border-zinc-800/80 shadow-2xl overflow-hidden"
              >
                {/* Header */}
                <div className="px-4 py-3 border-b border-zinc-800/80 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-zinc-200 text-sm">Realtime Alerts</span>
                    {unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 text-[10px] font-semibold border border-rose-500/20">
                        {unreadCount} new
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      onClick={handleMarkAllRead}
                      className="text-xs text-rose-400 hover:text-rose-300 font-medium transition-colors flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Mark all read
                    </button>
                  )}
                </div>

                {/* Notification List */}
                <div className="max-h-[360px] overflow-y-auto divide-y divide-zinc-800/40">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-12 flex flex-col items-center justify-center text-center">
                      <div className="w-10 h-10 rounded-full bg-zinc-800/50 flex items-center justify-center text-zinc-500 mb-3">
                        <Inbox className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-zinc-400">All caught up!</p>
                      <p className="text-xs text-zinc-600 mt-0.5">We&apos;ll alert you here when new events happen.</p>
                    </div>
                  ) : (
                    notifications.map((item) => (
                      <button
                        key={item.id}
                        onClick={() => handleNotificationClick(item.id, item.is_read, item.data)}
                        className={`w-full px-4 py-3 flex items-start gap-3 hover:bg-zinc-800/40 transition-all text-left ${
                          !item.is_read ? 'bg-zinc-900/30' : ''
                        }`}
                      >
                        {/* Icon status container */}
                        <div className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center border ${getNotificationBg(item.type)}`}>
                          {getNotificationIcon(item.type)}
                        </div>

                        {/* Text contents */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-1">
                            <p className={`text-xs font-semibold truncate ${!item.is_read ? 'text-white' : 'text-zinc-400'}`}>
                              {item.title}
                            </p>
                            {!item.is_read && (
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0 mt-1" />
                            )}
                          </div>
                          <p className={`text-xs mt-0.5 line-clamp-2 leading-relaxed ${!item.is_read ? 'text-zinc-300' : 'text-zinc-500'}`}>
                            {item.body}
                          </p>
                          <p className="text-[10px] text-zinc-600 mt-1.5">
                            {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
                          </p>
                        </div>
                      </button>
                    ))
                  )}
                </div>

                {/* Footer link */}
                <Link
                  href="/notifications"
                  onClick={() => setIsOpen(false)}
                  className="block w-full py-2.5 text-center text-xs font-medium text-zinc-400 hover:text-zinc-200 bg-zinc-950/40 border-t border-zinc-800/50 transition-colors"
                >
                  View all notifications
                </Link>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* User avatar */}
        <Link href="/settings" className="flex items-center gap-2 group">
          <div className="w-8 h-8 rounded-full overflow-hidden bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center shrink-0">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt={userName} className="w-full h-full object-cover" />
            ) : (
              <span className="text-white text-xs font-bold">{getInitials(userName)}</span>
            )}
          </div>
          <ChevronDown className="w-3.5 h-3.5 text-zinc-500 hidden sm:block group-hover:text-zinc-300 transition-colors" />
        </Link>
      </div>
    </header>
  )
}
