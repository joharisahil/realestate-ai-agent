'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BarChart3, Bell, Building2, CalendarCheck, ClipboardCheck, LayoutDashboard, Settings, Users, X, ConciergeBell, PhoneCall } from 'lucide-react'
import { cn } from '@/lib/utils'

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/call-board', label: 'Call Board', icon: PhoneCall },
  { href: '/leads', label: 'Leads', icon: Users },
  { href: '/properties', label: 'Properties', icon: Building2 },
  { href: '/followups', label: 'Follow-ups', icon: CalendarCheck },
  { href: '/reception', label: 'Reception', icon: ConciergeBell },
  { href: '/attendance', label: 'Attendance', icon: ClipboardCheck },
  { href: '/reports', label: 'Reports', icon: BarChart3 },
  { href: '/team', label: 'Team', icon: Users },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/settings', label: 'Settings', icon: Settings },
]

interface SidebarProps { open?: boolean; onClose?: () => void; role?: string | null; isSuperadmin?: boolean }

export default function Sidebar({ open = false, onClose = () => {}, role }: SidebarProps) {
  const pathname = usePathname()
  const isReceptionist = (role || '').toLowerCase() === 'receptionist'
  const visibleItems = isReceptionist ? NAV_ITEMS.filter(item => item.href === '/reception') : NAV_ITEMS
  const brandHref = isReceptionist ? '/reception' : '/dashboard'

  return (
    <>
      <button aria-label="Close navigation" onClick={onClose} className={cn('fixed inset-0 z-40 bg-slate-900/30 transition-opacity lg:hidden', open ? 'opacity-100' : 'pointer-events-none opacity-0')} />
      <aside className={cn('fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <Link href={brandHref} onClick={onClose} className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-base font-bold text-white">E</span>
            <span className="text-base font-semibold tracking-tight text-slate-900">EstateFlow</span>
          </Link>
          <button onClick={onClose} aria-label="Close menu" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"><X className="h-5 w-5" /></button>
        </div>
        <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
          {visibleItems.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`))
            return <Link key={href} href={href} onClick={onClose} aria-current={active ? 'page' : undefined} className={cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors', active ? 'bg-blue-50 text-blue-600 font-medium' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900')}><Icon className="h-5 w-5 shrink-0" /><span>{label}</span></Link>
          })}
        </nav>
        <div className="border-t border-slate-200 px-5 py-4 text-xs text-slate-500">Real estate, made simpler.</div>
      </aside>
    </>
  )
}
