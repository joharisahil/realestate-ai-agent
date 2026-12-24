'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { CalendarDays, Check, Clock3, Loader2, UserPlus, Users, X } from 'lucide-react'
import WalkInLeadModal from '@/components/reception/walk-in-lead-modal'
import { markVisitorNoShow, markVisitorVisited } from '@/modules/reception/actions'

export type ReceptionVisitor = {
  id: string
  leadId: string
  followupId: string | null
  scheduledAt: string
  checkInTime: string | null
  clientName: string
  phone: string | null
  agentId: string | null
  agentName: string
  agentPhone: string | null
  loggedInAgentName: string
  status: string
  isPersisted: boolean
}

type Agent = { id: string; full_name: string }

export default function ReceptionPageClient({
  visitors,
  agents,
  dateFilter,
  dateFrom,
  dateTo,
  statusFilter,
  agentFilter,
}: {
  visitors: ReceptionVisitor[]
  agents: Agent[]
  dateFilter: string
  dateFrom: string
  dateTo: string
  statusFilter: string
  agentFilter: string
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [modalOpen, setModalOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  function updateFilter(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString())
    if (value) params.set(key, value)
    else params.delete(key)
    if (key === 'date_filter' && value !== 'custom') {
      params.delete('date_from')
      params.delete('date_to')
    }
    router.push(`/reception${params.size ? `?${params.toString()}` : ''}`)
  }

  async function updateVisitor(visitor: ReceptionVisitor, action: 'visited' | 'no_show') {
    setBusyId(visitor.id)
    setError('')
    const result = action === 'visited'
      ? await markVisitorVisited({ id: visitor.isPersisted ? visitor.id : undefined, leadId: visitor.leadId, followupId: visitor.followupId, agentId: visitor.agentId })
      : await markVisitorNoShow({ id: visitor.isPersisted ? visitor.id : undefined, leadId: visitor.leadId, followupId: visitor.followupId, agentId: visitor.agentId })
    if (!result.success) setError(result.error || 'Could not update visitor status.')
    else router.refresh()
    setBusyId(null)
  }

  const statusLabel: Record<string, string> = {
    expected: 'Expected', visited: 'Visited', no_show: 'No-show',
  }

  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Reception</h1>
        <p className="mt-1 text-sm text-slate-500">Track scheduled site visits and walk-in enquiries.</p>
      </div>
      <button onClick={() => setModalOpen(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">
        <UserPlus className="h-4 w-4" /> Add Walk-in Lead
      </button>
    </header>

    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900"><CalendarDays className="h-4 w-4 text-blue-600" /> Visitor schedule</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-medium text-slate-600">Date
          <select value={dateFilter} onChange={event => updateFilter('date_filter', event.target.value)} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
            <option value="today">Today</option><option value="week">This Week</option><option value="custom">Custom</option>
          </select>
        </label>
        {dateFilter === 'custom' && <>
          <label className="text-xs font-medium text-slate-600">From
            <input type="date" value={dateFrom} onChange={event => updateFilter('date_from', event.target.value)} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900" />
          </label>
          <label className="text-xs font-medium text-slate-600">To
            <input type="date" value={dateTo} onChange={event => updateFilter('date_to', event.target.value)} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900" />
          </label>
        </>}
        <label className="text-xs font-medium text-slate-600">Status
          <select value={statusFilter} onChange={event => updateFilter('status', event.target.value)} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
            <option value="">All statuses</option><option value="expected">Expected</option><option value="visited">Visited</option><option value="no_show">No-show</option>
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">Agent
          <select value={agentFilter} onChange={event => updateFilter('agent_id', event.target.value)} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
            <option value="">All agents</option>{agents.map(agent => <option key={agent.id} value={agent.id}>{agent.full_name}</option>)}
          </select>
        </label>
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </section>

    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4 sm:px-5">
        <div><h2 className="font-semibold text-slate-900">Visitors</h2><p className="mt-0.5 text-xs text-slate-500">Scheduled visits and check-ins in the selected date range.</p></div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{visitors.length}</span>
      </div>
      {visitors.length === 0 ? <div className="flex flex-col items-center px-4 py-14 text-center"><Users className="h-8 w-8 text-slate-300"/><p className="mt-3 text-sm font-medium text-slate-700">No visitors for this period</p><p className="mt-1 text-xs text-slate-500">Try another date or clear a filter.</p></div> : <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 font-semibold">Time</th><th className="px-4 py-3 font-semibold">Client Name</th><th className="px-4 py-3 font-semibold">Phone</th><th className="px-4 py-3 font-semibold">Assigned Agent</th><th className="px-4 py-3 font-semibold">Logged-in Agent</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 font-semibold">Actions</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {visitors.map(visitor => {
              const isExpected = visitor.status === 'expected'
              const pending = busyId === visitor.id
              const time = visitor.checkInTime || visitor.scheduledAt
              return <tr key={visitor.id} className="hover:bg-slate-50/70">
                <td className="whitespace-nowrap px-4 py-3 text-slate-600"><span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5 text-slate-400"/>{time ? new Date(time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'}</span></td>
                <td className="px-4 py-3 font-medium text-slate-900">{visitor.clientName}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">{visitor.phone || '—'}</td>
                <td className="px-4 py-3 text-slate-700"><div className="font-medium">{visitor.agentName}</div><div className="mt-0.5 text-xs text-slate-500">{visitor.agentPhone || 'Phone unavailable'}</div></td>
                <td className="px-4 py-3 text-slate-700">{visitor.loggedInAgentName}</td>
                <td className="px-4 py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${visitor.status === 'visited' ? 'bg-green-50 text-green-700' : visitor.status === 'no_show' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>{statusLabel[visitor.status] || visitor.status}</span></td>
                <td className="px-4 py-3"><div className="flex items-center gap-2">
                  <button disabled={!isExpected || pending} onClick={() => updateVisitor(visitor, 'visited')} className="inline-flex items-center gap-1 rounded-md bg-green-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40"><Check className="h-3.5 w-3.5"/>{pending ? <Loader2 className="h-3.5 w-3.5 animate-spin"/> : 'Mark Visited'}</button>
                  <button disabled={!isExpected || pending} onClick={() => updateVisitor(visitor, 'no_show')} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><X className="h-3.5 w-3.5"/>No-Show</button>
                </div></td>
              </tr>
            })}
          </tbody>
        </table>
      </div>}
    </section>
    <WalkInLeadModal open={modalOpen} onClose={() => setModalOpen(false)} />
  </div>
}
