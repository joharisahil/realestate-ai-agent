'use client'

import { useEffect, useState } from 'react'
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
  const [selectedStatus, setSelectedStatus] = useState(currentStatus)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    setSelectedStatus(currentStatus)
  }, [currentStatus])

  const handleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newStatus = e.target.value
    if (newStatus === selectedStatus) return
    const previousStatus = selectedStatus
    setSelectedStatus(newStatus)
    setErrorMessage(null)
    setLoading(true)
    try {
      const result = await updateLeadStatusAction({ id: leadId, status: newStatus as never })
      if (!result.success) {
        setSelectedStatus(previousStatus)
        setErrorMessage(result.error)
        return
      }
      router.refresh()
    } catch {
      setSelectedStatus(previousStatus)
      setErrorMessage('Could not update the lead status. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col items-start">
      <div className="relative flex h-10 items-center">
        <select
          value={selectedStatus}
          disabled={loading}
          onChange={handleChange}
          className="h-10 appearance-none rounded-lg border border-slate-200 bg-white px-3 pr-9 text-xs text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:cursor-wait disabled:opacity-70"
        >
          {STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        {loading ? (
          <Loader2 className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-500" />
        ) : (
          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        )}
      </div>
      {errorMessage && <p role="alert" className="mt-1 max-w-56 text-xs text-rose-700">{errorMessage}</p>}
    </div>
  )
}
