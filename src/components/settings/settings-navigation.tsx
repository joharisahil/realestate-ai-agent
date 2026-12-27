'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const ITEMS = [
  { href: '/settings', label: 'General', key: 'general' },
  { href: '/settings/users', label: 'User Management', key: 'users' },
  { href: '/settings/roles', label: 'Roles & Permissions', key: 'roles' },
  { href: '/settings/routing', label: 'Call Routing', key: 'routing' },
  { href: '/settings/branches', label: 'Branches', key: 'branches' },
]

export default function SettingsNavigation({ canManageUsers = false, isSuperadmin = false }: { canManageUsers?: boolean; isSuperadmin?: boolean }) {
  const pathname = usePathname()
  return <nav aria-label="Settings" className="flex gap-1 overflow-x-auto border-b border-slate-200">
    {ITEMS.filter((item) => item.key === 'general' || (item.key === 'branches' ? isSuperadmin : canManageUsers)).map((item) => {
      const selected = pathname === item.href || (item.href !== '/settings' && pathname.startsWith(`${item.href}/`))
      return <Link key={item.href} href={item.href} aria-current={selected ? 'page' : undefined} className={cn('whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors', selected ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800')}>
        {item.label}
      </Link>
    })}
  </nav>
}

