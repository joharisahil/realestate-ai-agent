'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Check, LoaderCircle } from 'lucide-react'
import { setActiveBranch } from '@/modules/branches/actions'
import type { BranchSummary } from '@/modules/branches/queries'

export default function BranchCards({ branches }: { branches: BranchSummary[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  function openBranch(id: string | null) {
    startTransition(async () => {
      const result = await setActiveBranch(id)
      if (result.success) { router.push('/dashboard'); router.refresh() }
    })
  }
  const metrics = (branch: BranchSummary) => [
    ['Total leads', branch.totalLeads], ['Active leads', branch.activeLeads], ['Agents', branch.totalAgents],
    ["Today's calls", branch.todaysCalls], ['Pending follow-ups', branch.pendingFollowups], ['Conversions', branch.conversions],
  ] as const
  return <div className="space-y-5">
    <button type="button" disabled={pending} onClick={() => openBranch(null)} className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50">
      {pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Building2 className="h-4 w-4" />} View All Branches
    </button>
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {branches.map(branch => <button type="button" key={branch.id} disabled={pending} onClick={() => openBranch(branch.id)} className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md disabled:opacity-50">
        <div className="mb-4 flex items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600"><Building2 className="h-5 w-5" /></span><div><h2 className="font-semibold text-slate-900">{branch.name}</h2><p className="text-xs text-slate-500">{branch.address || 'Branch office'}</p></div></div>{branch.is_default && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700"><Check className="mr-1 inline h-3 w-3" />Default</span>}</div>
        <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">{metrics(branch).map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-0.5 text-lg font-semibold text-slate-900">{value}</dd></div>)}</dl>
      </button>)}
      {!branches.length && <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No active branches found.</p>}
    </div>
  </div>
}
