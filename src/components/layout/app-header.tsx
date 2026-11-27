'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bell, ChevronDown, Check, UserPlus, PhoneOff, Calendar, Activity, Info, Inbox, Menu } from 'lucide-react'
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
  onMenuClick: () => void
}

const getNotificationIcon = (type: string) => {
  switch (type) {
    case 'lead_assigned':
      return <UserPlus className="w-4 h-4 text-blue-600" />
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

export default function AppHeader({ userId, userName, orgName, avatarUrl, onMenuClick }: AppHeaderProps) {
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
    <header className="app-header sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
      {/* Left: Org + user info */}
      <div className="flex min-w-0 items-center gap-3">
        <button onClick={onMenuClick} aria-label="Open navigation" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"><Menu className="h-5 w-5" /></button>
        <div className="flex items-center gap-2">
          {/* Logo mark */}
          <div className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 sm:flex">
            <span className="text-sm font-bold text-white">E</span>
          </div>
          <div className="hidden sm:block">
            <p className="text-xs leading-none text-slate-500">EstateFlow</p>
            <p className="max-w-[140px] truncate text-sm font-semibold leading-tight text-slate-900">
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
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800 hover:border-slate-300'
            }`}
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            
            {/* Glowing Unread badge */}
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-white bg-blue-600 px-1 animate-pulse">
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
                className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:w-96"
              >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">Realtime Alerts</span>
                    {unreadCount > 0 && (
                      <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                        {unreadCount} new
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      onClick={handleMarkAllRead}
                      className="flex items-center gap-1 text-xs font-medium text-blue-600 transition-colors hover:text-blue-700"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Mark all read
                    </button>
                  )}
                </div>

                {/* Notification List */}
                <div className="max-h-[360px] divide-y divide-slate-100 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-12 flex flex-col items-center justify-center text-center">
                      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                        <Inbox className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-slate-700">All caught up!</p>
                      <p className="mt-0.5 text-xs text-slate-500">We&apos;ll alert you here when new events happen.</p>
                    </div>
                  ) : (
                    notifications.map((item) => (
                      <button
                        key={item.id}
                        onClick={() => handleNotificationClick(item.id, item.is_read, item.data)}
                        className={`w-full px-4 py-3 flex items-start gap-3 hover:bg-slate-50 transition-all text-left ${
                          !item.is_read ? 'bg-blue-50/50' : ''
                        }`}
                      >
                        {/* Icon status container */}
                        <div className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center border ${getNotificationBg(item.type)}`}>
                          {getNotificationIcon(item.type)}
                        </div>

                        {/* Text contents */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-1">
                            <p className={`text-xs font-semibold truncate ${!item.is_read ? 'text-slate-900' : 'text-slate-600'}`}>
                              {item.title}
                            </p>
                            {!item.is_read && (
                              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                            )}
                          </div>
                          <p className={`text-xs mt-0.5 line-clamp-2 leading-relaxed ${!item.is_read ? 'text-slate-700' : 'text-slate-500'}`}>
                            {item.body}
                          </p>
                          <p className="mt-1.5 text-[10px] text-slate-400">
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
                  className="block w-full border-t border-slate-200 bg-slate-50 py-2.5 text-center text-xs font-medium text-slate-600 transition-colors hover:text-blue-700"
                >
                  View all notifications
                </Link>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* User avatar */}
        <Link href="/settings" className="flex items-center gap-2 group">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-600">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt={userName} className="w-full h-full object-cover" />
            ) : (
              <span className="text-white text-xs font-bold">{getInitials(userName)}</span>
            )}
          </div>
          <ChevronDown className="hidden h-3.5 w-3.5 text-slate-500 transition-colors group-hover:text-slate-700 sm:block" />
        </Link>
      </div>
    </header>
  )
}
