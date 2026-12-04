'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Loader2 } from 'lucide-react'
import { updateLeadStatusAction } from '@/modules/leads/actions'

const STATUSES = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'interested', label: 'Interested' },
  { value: 'site_visit_scheduled', label: 'Visit Scheduled' },
  { value: 'site_visit_done', label: 'Visit Done' },
  { value: 'negotiation', label: 'Negotiation' },
  { value: 'converted', label: 'Converted ✅' },
  { value: 'lost', label: 'Lost' },
  { value: 'junk', label: 'Junk 🗑️' },
]

export default function LeadStatusUpdater({
  leadId,
  currentStatus,
}: {
  leadId: string
  currentStatus: string
}) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  const handleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newStatus = e.target.value
    if (newStatus === currentStatus) return
    setLoading(true)
    await updateLeadStatusAction({ id: leadId, status: newStatus as never })
    router.refresh()
    setLoading(false)
  }

  return (
    <div className="relative flex h-10 items-center">
      {loading ? (
        <Loader2 className="w-4 h-4 text-slate-500 animate-spin" />
      ) : (
        <>
          <select
            defaultValue={currentStatus}
            onChange={handleChange}
            className="h-10 appearance-none rounded-lg border border-slate-200 bg-white px-3 pr-9 text-xs text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        </>
      )}
    </div>
  )
}
