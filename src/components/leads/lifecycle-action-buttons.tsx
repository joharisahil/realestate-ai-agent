'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { RotateCcw, Sparkles } from 'lucide-react'
import { revertToLastLifecycle, startNewLifecycle } from '@/modules/leads/lifecycle-actions'

export default function LifecycleActionButtons({ leadId, canRevert }: { leadId: string; canRevert: boolean }) {
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null)
  const router = useRouter()

  async function run(action: 'start' | 'revert') {
    const message = action === 'start'
      ? 'Start a new lifecycle for this lead?'
      : 'Revert this lead to the previous lifecycle? Current lifecycle data will be moved back.'
    if (!window.confirm(message)) return
    setPending(true)
    try {
      const result = action === 'start'
        ? await startNewLifecycle(leadId, 'manual_inactivity')
        : await revertToLastLifecycle(leadId)
      if (!result.success) throw new Error(result.error || 'Lifecycle update failed.')
      setNotice({ message: action === 'start' ? 'New lifecycle started.' : 'Lifecycle reverted.', error: false })
      router.refresh()
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : 'Lifecycle update failed.', error: true })
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} onClick={() => void run('start')} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
        <Sparkles className="h-3.5 w-3.5" />Start New Lifecycle
      </button>
      {canRevert && <button type="button" disabled={pending} onClick={() => void run('revert')} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
        <RotateCcw className="h-3.5 w-3.5" />Revert to Last Lifecycle
      </button>}
      </div>
      {notice && <p role={notice.error ? 'alert' : 'status'} className={`text-xs ${notice.error ? 'text-rose-700' : 'text-emerald-700'}`}>{notice.message}</p>}
    </div>
  )
}
