'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRightLeft, Loader2 } from 'lucide-react'
import { transferLeadBranchAction } from '@/modules/leads/actions'

export default function LeadBranchTransfer({ leadId, currentBranchId, branches }: {
  leadId: string
  currentBranchId: string | null
  branches: Array<{ id: string; name: string }>
}) {
  const router = useRouter()
  const [branchId, setBranchId] = useState(currentBranchId || '')
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState('')

  function submit() {
    if (!branchId || branchId === currentBranchId) return
    if (!window.confirm(`Transfer this lead to ${branches.find((branch) => branch.id === branchId)?.name || 'the selected branch'}?`)) return
    startTransition(async () => {
      const result = await transferLeadBranchAction(leadId, branchId)
      setMessage(result.success ? result.message || 'Branch updated.' : result.error)
      if (result.success) router.refresh()
    })
  }

  return <div className="flex flex-wrap items-center gap-2">
    <label className="sr-only" htmlFor={`lead-branch-${leadId}`}>Transfer lead to branch</label>
    <select id={`lead-branch-${leadId}`} value={branchId} onChange={(event) => setBranchId(event.target.value)} className="max-w-48 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700">
      <option value="">Choose branch</option>
      {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
    </select>
    <button type="button" onClick={submit} disabled={pending || !branchId || branchId === currentBranchId} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50">
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}Transfer to Branch
    </button>
    {message && <span role="status" className="w-full text-xs text-slate-500">{message}</span>}
  </div>
}
