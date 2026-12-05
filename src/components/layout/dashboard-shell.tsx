'use client'

import { useState } from 'react'
import AppHeader from '@/components/layout/app-header'
import Sidebar from '@/components/layout/sidebar'

interface DashboardShellProps {
  children: React.ReactNode
  userId: string
  userName: string
  userEmail: string
  orgName: string
  avatarUrl: string | null
}

export default function DashboardShell({ children, userId, userName, userEmail, orgName, avatarUrl }: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  return (
    <div className="h-dvh overflow-hidden bg-slate-50">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex h-full min-w-0 flex-col lg:pl-64">
        <AppHeader userId={userId} userName={userName} userEmail={userEmail} orgName={orgName} avatarUrl={avatarUrl} onMenuClick={() => setSidebarOpen(true)} />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="page-container page-content">{children}</div>
        </main>
      </div>
    </div>
  )
}
