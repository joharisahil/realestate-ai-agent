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
    <div className="relative flex items-center">
      {loading ? (
        <Loader2 className="w-4 h-4 text-slate-500 animate-spin" />
      ) : (
        <>
          <select
            defaultValue={currentStatus}
            onChange={handleChange}
            className="text-xs bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-slate-700 appearance-none pr-6 cursor-pointer hover:border-zinc-600 transition-colors focus:outline-none focus:ring-1 focus:ring-rose-500/50"
          >
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-500 pointer-events-none" />
        </>
      )}
    </div>
  )
}
