'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Check, ChevronDown, LoaderCircle } from 'lucide-react'
import { clearActiveBranch, setActiveBranch } from '@/modules/branches/actions'

export interface BranchOption { id: string; name: string; is_default: boolean }

export default function BranchSwitcher({ branches, activeBranchId }: { branches: BranchOption[]; activeBranchId: string | null }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const active = branches.find(branch => branch.id === activeBranchId)

  function choose(id: string | null) {
    startTransition(async () => {
      const result = await setActiveBranch(id)
      if (!result.success) return
      setOpen(false)
      router.replace('/dashboard')
      router.refresh()
    })
  }

  function switchBranch() {
    startTransition(async () => {
      const result = await clearActiveBranch()
      if (!result.success) return
      setOpen(false)
      router.replace('/branches')
      router.refresh()
    })
  }

  return <div className="relative">
    <button type="button" onClick={() => setOpen(value => !value)} disabled={pending}
      className="flex max-w-52 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
      {pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Building2 className="h-4 w-4 text-blue-600" />}
      <span className="truncate">{active?.name ?? 'All Branches'}</span><ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
    </button>
    {open && <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
      <button type="button" onClick={() => choose(null)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
        <span>All Branches</span>{!activeBranchId && <Check className="h-4 w-4 text-blue-600" />}
      </button>
      {branches.map(branch => <button key={branch.id} type="button" onClick={() => choose(branch.id)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
        <span>{branch.name}{branch.is_default ? ' · Head Office' : ''}</span>{activeBranchId === branch.id && <Check className="h-4 w-4 text-blue-600" />}
      </button>)}
      <div className="my-1 border-t border-slate-100" />
      <button type="button" onClick={switchBranch} className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-blue-700 hover:bg-blue-50">
        Switch Branch
      </button>
    </div>}
  </div>
}
