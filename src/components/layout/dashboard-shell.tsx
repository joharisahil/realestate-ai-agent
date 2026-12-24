'use client'

import { useState } from 'react'
import AppHeader from '@/components/layout/app-header'
import Sidebar from '@/components/layout/sidebar'
import UserNav from '@/components/layout/user-nav'
import Link from 'next/link'

interface DashboardShellProps {
  children: React.ReactNode
  userId: string
  userName: string
  userEmail: string
  orgName: string
  avatarUrl: string | null
  userRole: string
}

export default function DashboardShell({ children, userId, userName, userEmail, orgName, avatarUrl, userRole }: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const isReceptionist = userRole?.toLowerCase() === 'receptionist'
  return (
    <div className="h-dvh overflow-hidden bg-slate-50">
      {!isReceptionist && <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} role={userRole} />}
      <div className={`flex h-full min-w-0 flex-col ${isReceptionist ? '' : 'lg:pl-64'}`}>
        {isReceptionist ? (
          <header className="app-header sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
            <Link href="/reception" className="text-sm font-semibold text-slate-900">Reception</Link>
            <UserNav fullName={userName} email={userEmail} avatarUrl={avatarUrl} />
          </header>
        ) : (
          <AppHeader userId={userId} userName={userName} userEmail={userEmail} orgName={orgName} avatarUrl={avatarUrl} onMenuClick={() => setSidebarOpen(true)} />
        )}
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="page-container page-content">{children}</div>
        </main>
      </div>
    </div>
  )
}
