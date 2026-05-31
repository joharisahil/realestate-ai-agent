import Link from 'next/link'
import { Settings, Users, BarChart3, Bell, HelpCircle, LogOut, ChevronRight, Clock } from 'lucide-react'
import { signOutAction } from '@/modules/auth/actions'

const MORE_ITEMS = [
  { href: '/attendance', label: 'Attendance', icon: Clock, desc: 'Check in/out and view history' },
  { href: '/reports', label: 'Reports & Analytics', icon: BarChart3, desc: 'Lead sources & conversion stats' },
  { href: '/team', label: 'Team Members', icon: Users, desc: 'Manage agents and roles' },
  { href: '/notifications', label: 'Notifications', icon: Bell, desc: 'Alerts and updates', soon: true },
  { href: '/settings', label: 'Settings', icon: Settings, desc: 'Account and org settings' },
  { href: '/help', label: 'Help & Support', icon: HelpCircle, desc: 'Docs and contact support', soon: true },
]

export default function MorePage() {
  return (
    <div className="animate-fade-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">More</h1>
        <p className="text-zinc-400 text-sm mt-1">Settings, team, and tools</p>
      </div>

      <div className="glass-card rounded-2xl divide-y divide-zinc-800/60 overflow-hidden">
        {MORE_ITEMS.map((item) => {
          const Icon = item.icon
          const content = (
            <>
              <div className="w-10 h-10 rounded-xl bg-zinc-850 flex items-center justify-center shrink-0 group-hover:bg-zinc-800 transition-colors">
                <Icon className="w-5 h-5 text-zinc-400 group-hover:text-zinc-300 transition-colors" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-white font-medium text-sm">{item.label}</p>
                <p className="text-zinc-500 text-xs">{item.desc}</p>
              </div>
              {item.soon ? (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  Soon
                </span>
              ) : (
                <ChevronRight className="w-4 h-4 text-zinc-650 group-hover:text-white transition-colors" />
              )}
            </>
          )

          if (item.soon) {
            return (
              <div key={item.href} className="flex items-center gap-4 px-5 py-4 opacity-60">
                {content}
              </div>
            )
          }

          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center gap-4 px-5 py-4 hover:bg-zinc-900/40 transition-colors group"
            >
              {content}
            </Link>
          )
        })}
      </div>

      {/* Sign out */}
      <form action={signOutAction}>
        <button
          type="submit"
          className="w-full flex items-center gap-4 px-5 py-4 glass-card rounded-2xl text-left hover:border-red-500/30 transition-colors group"
        >
          <div className="w-10 h-10 rounded-xl bg-red-500/10 flex items-center justify-center shrink-0">
            <LogOut className="w-5 h-5 text-red-400" />
          </div>
          <div>
            <p className="text-red-400 font-medium text-sm">Sign Out</p>
            <p className="text-zinc-600 text-xs">Log out of EstateFlow</p>
          </div>
        </button>
      </form>
    </div>
  )
}
