import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getBranchContext } from '@/modules/branches/context'
import { signOutAction } from '@/modules/auth/actions'

export default async function BranchesLayout({ children }: { children: ReactNode }) {
  const context = await getBranchContext()
  if (!context) redirect('/login')
  if (!context.isSuperadmin) redirect('/dashboard')

  const { data: profile } = await context.supabase
    .from('profiles')
    .select('full_name')
    .eq('id', context.userId)
    .maybeSingle() as { data: { full_name: string | null } | null }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-base font-bold text-white">E</span>
          <span className="text-base font-semibold tracking-tight text-slate-900">EstateFlow</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="hidden text-sm text-slate-600 sm:inline">{profile?.full_name || 'Superadmin'}</span>
          <form action={signOutAction}>
            <button type="submit" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">
              Log out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
    </div>
  )
}
