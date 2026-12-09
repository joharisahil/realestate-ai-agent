'use client'

import { useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import LifecycleCard from '@/components/leads/lifecycle-card'
import type { LifecycleSummary } from '@/modules/leads/lifecycle-queries'

export default function LifecycleHistoryList({ leadId, initialLifecycle }: {
  leadId: string
  initialLifecycle: LifecycleSummary | null
}) {
  const [lifecycles, setLifecycles] = useState(initialLifecycle ? [initialLifecycle] : [])
  const [loading, setLoading] = useState(false)
  const [hasMore, setHasMore] = useState(Boolean(initialLifecycle && initialLifecycle.lifecycle_number > 1))
  const [error, setError] = useState<string | null>(null)

  async function loadPrevious() {
    const current = lifecycles[lifecycles.length - 1]
    if (!current) return
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/leads/${encodeURIComponent(leadId)}/lifecycles/previous?before=${current.lifecycle_number}`, { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Could not load previous lifecycle.')
      if (!result.lifecycle) setHasMore(false)
      else {
        setLifecycles(items => [...items, result.lifecycle])
        setHasMore(result.lifecycle.lifecycle_number > 1)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load previous lifecycle.')
    } finally {
      setLoading(false)
    }
  }

  if (!initialLifecycle) return <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">No lifecycle history is available for this lead yet.</p>

  return (
    <div className="space-y-3">
      {lifecycles.map(lifecycle => <LifecycleCard key={lifecycle.id} leadId={leadId} lifecycle={lifecycle} />)}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {hasMore && <button type="button" onClick={() => void loadPrevious()} disabled={loading} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
        {loading && <LoaderCircle className="h-4 w-4 animate-spin" />}Load Previous Lifecycle
      </button>}
    </div>
  )
}
