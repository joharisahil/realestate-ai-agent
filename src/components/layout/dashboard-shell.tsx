'use client'

import { useEffect, useState } from 'react'
import AppHeader from '@/components/layout/app-header'
import Sidebar from '@/components/layout/sidebar'
import UserNav from '@/components/layout/user-nav'
import Link from 'next/link'
import BranchSwitcher, { type BranchOption } from '@/components/branches/branch-switcher'
import { createClient } from '@/lib/supabase/client'
import PostCallWrapUpModal from '@/components/calls/post-call-wrap-up-modal'
import AvailabilityToggle from '@/components/layout/availability-toggle'

interface DashboardShellProps {
  children: React.ReactNode
  userId: string
  userName: string
  userEmail: string
  orgName: string
  avatarUrl: string | null
  isAvailable: boolean
  userRole: string
  isSuperadmin?: boolean
  branches?: BranchOption[]
  activeBranchId?: string | null
}

type PendingWrapUpRow = {
  id: string
  wrap_up_status: string | null
  status?: string
}

type OpenWrapUpEvent = CustomEvent<{ callId?: string }>

export default function DashboardShell({
  children,
  userId,
  userName,
  userEmail,
  orgName,
  avatarUrl,
  isAvailable,
  userRole,
  isSuperadmin = false,
  branches = [],
  activeBranchId = null,
}: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [wrapUpCallId, setWrapUpCallId] = useState<string | null>(null)
  const isReceptionist = userRole?.toLowerCase() === 'receptionist'

  useEffect(() => {
    if (!userId) return
    const supabase = createClient()

    const loadPending = async () => {
      const { data } = await supabase
        .from('calls')
        .select('id, status, wrap_up_status')
        .eq('wrap_up_agent_id', userId)
        .eq('wrap_up_status', 'pending')
        .eq('status', 'completed')
        .order('created_at', { ascending: false })
        .limit(1) as { data: PendingWrapUpRow[] | null }

      if (data?.length) {
        setWrapUpCallId(current => current ?? data[0].id)
      }
    }
    void loadPending()
    const pollId = window.setInterval(() => { void loadPending() }, 10_000)

    const channel = supabase
      .channel('wrap-up-calls')
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'calls',
          filter: `wrap_up_agent_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as { id?: string; status?: string; wrap_up_status?: string }
          if (row?.id && row.status === 'completed' && row.wrap_up_status === 'pending') {
            setWrapUpCallId(current => current ?? row.id!)
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'calls',
          filter: `wrap_up_agent_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as { id?: string; status?: string; wrap_up_status?: string }
          if (row?.id && row.status === 'completed' && row.wrap_up_status === 'pending') {
            setWrapUpCallId(current => current ?? row.id!)
          }
        }
      )
      .subscribe((status) => {
        console.log('[wrap-up] Realtime subscription status:', status)
      })

    return () => {
      window.clearInterval(pollId)
      supabase.removeChannel(channel)
    }
  }, [userId])

  useEffect(() => {
    const onOpenWrapUp = (event: Event) => {
      const callId = (event as OpenWrapUpEvent).detail?.callId
      if (callId) setWrapUpCallId(current => current ?? callId)
    }
    window.addEventListener('estateflow:open-wrap-up', onOpenWrapUp)
    return () => window.removeEventListener('estateflow:open-wrap-up', onOpenWrapUp)
  }, [])

  return (
    <div className="h-dvh overflow-hidden bg-slate-50">
      {!isReceptionist && (
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          role={userRole}
          isSuperadmin={isSuperadmin}
        />
      )}
      <div className={`flex h-full min-w-0 flex-col ${isReceptionist ? '' : 'lg:pl-64'}`}>
        {isReceptionist ? (
          <header className="app-header sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
            <Link href="/reception" className="text-sm font-semibold text-slate-900">Reception</Link>
            <div className="flex items-center gap-3"><AvailabilityToggle initialAvailable={isAvailable} userId={userId} /><UserNav fullName={userName} email={userEmail} avatarUrl={avatarUrl} /></div>
          </header>
        ) : (
          <AppHeader
            userId={userId}
            userName={userName}
            userEmail={userEmail}
            orgName={orgName}
            avatarUrl={avatarUrl}
            isAvailable={isAvailable}
            onMenuClick={() => setSidebarOpen(true)}
            branchSwitcher={isSuperadmin ? <BranchSwitcher branches={branches} activeBranchId={activeBranchId} /> : undefined}
          />
        )}
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="page-container page-content">{children}</div>
        </main>
      </div>

      {wrapUpCallId && (
        <PostCallWrapUpModal
          callId={wrapUpCallId}
          onFinish={() => setWrapUpCallId(null)}
        />
      )}
    </div>
  )
}
