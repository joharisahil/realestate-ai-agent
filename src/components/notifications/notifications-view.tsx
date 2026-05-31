'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bell, Check, UserPlus, PhoneOff, Calendar, Activity, Info, Inbox, ArrowRight, CheckSquare } from 'lucide-react'
import { useRealtimeNotifications } from '@/hooks/use-realtime-notifications'
import { markNotificationReadAction, markAllNotificationsReadAction } from '@/modules/notifications/actions'
import { formatDistanceToNow } from 'date-fns'
import { AnimatePresence, motion } from 'framer-motion'

interface NotificationsViewProps {
  userId: string
}

const getNotificationIcon = (type: string) => {
  switch (type) {
    case 'lead_assigned':
      return <UserPlus className="w-5 h-5 text-rose-400" />
    case 'call_missed':
      return <PhoneOff className="w-5 h-5 text-red-400" />
    case 'followup_due':
      return <Calendar className="w-5 h-5 text-amber-400" />
    case 'lead_activity':
      return <Activity className="w-5 h-5 text-emerald-400" />
    default:
      return <Info className="w-5 h-5 text-blue-400" />
  }
}

const getNotificationColors = (type: string, isRead: boolean) => {
  if (isRead) {
    return {
      bg: 'bg-zinc-900/40 border-zinc-800/40 hover:bg-zinc-800/20 hover:border-zinc-800 transition-all duration-300',
      iconBg: 'bg-zinc-800/50 border-zinc-700/20',
    }
  }

  switch (type) {
    case 'lead_assigned':
      return {
        bg: 'bg-rose-950/10 border-rose-500/20 hover:border-rose-500/40 hover:bg-rose-950/20 transition-all duration-300',
        iconBg: 'bg-rose-500/10 border-rose-500/20',
      }
    case 'call_missed':
      return {
        bg: 'bg-red-950/10 border-red-500/20 hover:border-red-500/40 hover:bg-red-950/20 transition-all duration-300',
        iconBg: 'bg-red-500/10 border-red-500/20',
      }
    case 'followup_due':
      return {
        bg: 'bg-amber-950/10 border-amber-500/20 hover:border-amber-500/40 hover:bg-amber-950/20 transition-all duration-300',
        iconBg: 'bg-amber-500/10 border-amber-500/20',
      }
    case 'lead_activity':
      return {
        bg: 'bg-emerald-950/10 border-emerald-500/20 hover:border-emerald-500/40 hover:bg-emerald-950/20 transition-all duration-300',
        iconBg: 'bg-emerald-500/10 border-emerald-500/20',
      }
    default:
      return {
        bg: 'bg-blue-950/10 border-blue-500/20 hover:border-blue-500/40 hover:bg-blue-950/20 transition-all duration-300',
        iconBg: 'bg-blue-500/10 border-blue-500/20',
      }
  }
}

export default function NotificationsView({ userId }: NotificationsViewProps) {
  const [activeTab, setActiveTab] = useState<'all' | 'unread'>('all')
  const [isProcessing, setIsProcessing] = useState(false)
  const router = useRouter()

  // Realtime Notifications Hook
  const { notifications, unreadCount } = useRealtimeNotifications(userId)

  // Filter based on active tab
  const filteredNotifications = activeTab === 'all'
    ? notifications
    : notifications.filter(n => !n.is_read)

  const handleMarkRead = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    await markNotificationReadAction(id)
  }

  const handleMarkAllRead = async () => {
    if (isProcessing) return
    setIsProcessing(true)
    try {
      await markAllNotificationsReadAction()
    } finally {
      setIsProcessing(false)
    }
  }

  const handleCardClick = async (id: string, isRead: boolean, data?: Record<string, any>) => {
    if (!isRead) {
      await markNotificationReadAction(id)
    }

    if (data?.lead_id) {
      router.push(`/leads/${data.lead_id}`)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Panel */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
            Notification Center
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Manage your live event feeds, lead assignments, and CRM alerts.
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            onClick={handleMarkAllRead}
            disabled={isProcessing}
            className="self-start sm:self-auto px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800/80 text-zinc-300 hover:text-white text-sm font-medium transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 shrink-0"
          >
            <CheckSquare className="w-4 h-4 text-rose-400" />
            Mark all as read
          </button>
        )}
      </div>

      {/* Control Tabs */}
      <div className="flex border-b border-zinc-800/80 relative">
        <button
          onClick={() => setActiveTab('all')}
          className={`px-4 py-3 text-sm font-medium transition-all relative ${
            activeTab === 'all' ? 'text-rose-400' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          All Notifications
          {notifications.length > 0 && (
            <span className="ml-2 px-1.5 py-0.5 rounded bg-zinc-850 text-zinc-400 text-xs font-semibold border border-zinc-700/40">
              {notifications.length}
            </span>
          )}
          {activeTab === 'all' && (
            <motion.div
              layoutId="activeTabUnderline"
              className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-rose-500 to-amber-500"
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            />
          )}
        </button>

        <button
          onClick={() => setActiveTab('unread')}
          className={`px-4 py-3 text-sm font-medium transition-all relative ${
            activeTab === 'unread' ? 'text-rose-400' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Unread
          {unreadCount > 0 && (
            <span className="ml-2 px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 text-xs font-semibold border border-rose-500/20">
              {unreadCount}
            </span>
          )}
          {activeTab === 'unread' && (
            <motion.div
              layoutId="activeTabUnderline"
              className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-rose-500 to-amber-500"
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            />
          )}
        </button>
      </div>

      {/* Notifications List */}
      <div className="space-y-3">
        <AnimatePresence mode="popLayout">
          {filteredNotifications.length === 0 ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="glass-card rounded-2xl p-12 flex flex-col items-center justify-center text-center"
            >
              <div className="w-14 h-14 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500 mb-4">
                <Inbox className="w-6 h-6" />
              </div>
              <p className="text-base font-semibold text-zinc-200">No notifications found</p>
              <p className="text-sm text-zinc-500 mt-1 max-w-md">
                {activeTab === 'unread'
                  ? "You've read all your notifications! Excellent job keeping up-to-date."
                  : 'You have no alerts. Realtime notifications regarding leads or activities will show up here.'}
              </p>
            </motion.div>
          ) : (
            filteredNotifications.map((item) => {
              const colors = getNotificationColors(item.type, item.is_read)
              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.2 }}
                  onClick={() => handleCardClick(item.id, item.is_read, item.data)}
                  className={`glass-card rounded-xl p-4 flex gap-4 items-start relative overflow-hidden transition-all duration-300 group ${
                    item.data?.lead_id ? 'cursor-pointer' : ''
                  } ${colors.bg} ${!item.is_read ? 'shadow-[0_2px_12px_rgba(0,0,0,0.15)]' : ''}`}
                >
                  {/* Glowing left accent border for unread cards */}
                  {!item.is_read && (
                    <div className="absolute top-0 bottom-0 left-0 w-1 bg-gradient-to-b from-rose-500 to-amber-500" />
                  )}

                  {/* Left Side: Category Icon */}
                  <div className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center border ${colors.iconBg}`}>
                    {getNotificationIcon(item.type)}
                  </div>

                  {/* Center: Contents */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className={`text-sm font-semibold truncate ${!item.is_read ? 'text-white' : 'text-zinc-300'}`}>
                        {item.title}
                      </h3>
                      <span className="text-xs text-zinc-500 shrink-0 self-start mt-0.5">
                        {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
                      </span>
                    </div>

                    <p className={`text-sm mt-1 leading-relaxed ${!item.is_read ? 'text-zinc-200' : 'text-zinc-400'}`}>
                      {item.body}
                    </p>

                    {/* Actionable buttons if lead_id is present */}
                    {item.data?.lead_id && (
                      <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-rose-400 group-hover:text-rose-300 transition-colors">
                        View Lead Record
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    )}
                  </div>

                  {/* Right Side: Mark Read Trigger */}
                  {!item.is_read && (
                    <button
                      onClick={(e) => handleMarkRead(item.id, e)}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 transition-all shrink-0 self-center"
                      title="Mark as read"
                      aria-label="Mark notification as read"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  )}
                </motion.div>
              )
            })
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
