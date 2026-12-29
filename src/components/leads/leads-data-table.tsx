'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowUpRight, MapPin, PhoneCall, UserRound, History } from 'lucide-react'
import { callWithAinvox } from '@/lib/ainvox-dialer'
import { formatCurrency, formatRelative, getInitials } from '@/lib/utils'
import type { LeadListItem, LeadsStats } from '@/modules/leads/queries'
import LeadsKanbanBoard from '@/components/leads/leads-kanban-board'

interface LeadsDataTableProps {
  leads: LeadListItem[]
  totalCount: number
  stats: LeadsStats
  page: number
  limit: number
  view?: 'table' | 'kanban'
}

function PriorityBadge({ priority }: { priority: string }) {
  const styles: Record<string, string> = {
    hot: 'bg-rose-50 text-rose-700 ring-rose-200',
    high: 'bg-orange-50 text-orange-700 ring-orange-200',
    medium: 'bg-amber-50 text-amber-700 ring-amber-200',
    low: 'bg-slate-100 text-slate-600 ring-slate-200',
  }
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ring-1 ring-inset ${styles[priority] ?? styles.medium}`}>{priority}</span>
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    new: 'bg-blue-50 text-blue-700 ring-blue-200',
    contacted: 'bg-violet-50 text-violet-700 ring-violet-200',
    interested: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
    site_visit_scheduled: 'bg-amber-50 text-amber-700 ring-amber-200',
    site_visit_done: 'bg-orange-50 text-orange-700 ring-orange-200',
    negotiation: 'bg-purple-50 text-purple-700 ring-purple-200',
    converted: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    lost: 'bg-slate-100 text-slate-600 ring-slate-200',
    junk: 'bg-red-50 text-red-700 ring-red-200',
  }
  const label = status.replaceAll('_', ' ')
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium capitalize ring-1 ring-inset ${styles[status] ?? styles.new}`}>{label}</span>
}

export default function LeadsDataTable({ leads, totalCount, stats, page, limit, view = 'table' }: LeadsDataTableProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [callingId, setCallingId] = useState<string | null>(null)
  const searchParams = useSearchParams()
  const router = useRouter()
  const pageCount = Math.max(1, Math.ceil(totalCount / limit))
  const currentPage = Math.min(Math.max(page, 1), pageCount)
  const allSelected = leads.length > 0 && leads.every(lead => selectedIds.has(lead.id))

  useEffect(() => setSelectedIds(new Set()), [leads])

  const toggleAll = (checked: boolean) => setSelectedIds(checked ? new Set(leads.map(lead => lead.id)) : new Set())
  const toggleOne = (id: string, checked: boolean) => setSelectedIds(previous => {
    const next = new Set(previous)
    if (checked) next.add(id)
    else next.delete(id)
    return next
  })

  const changePage = (nextPage: number) => {
    const params = new URLSearchParams(searchParams.toString())
    if (nextPage <= 1) params.delete('page')
    else params.set('page', String(nextPage))
    const query = params.toString()
    router.push(query ? `/leads?${query}` : '/leads', { scroll: false })
  }

  const handleCall = async (lead: LeadListItem) => {
    if (!lead.phone) return
    setCallingId(lead.id)
    try {
      await callWithAinvox(lead.phone)
    } catch (error) {
      console.error('Ainvox browser call failed:', error)
    } finally {
      setCallingId(null)
    }
  }

  if (view === 'kanban') {
    return <LeadsKanbanBoard leads={leads} />
  }

  if (!leads.length) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
        <UserRound className="mx-auto h-8 w-8 text-slate-300" />
        <h2 className="mt-3 text-sm font-semibold text-slate-900">No leads match these filters</h2>
        <p className="mt-1 text-sm text-slate-500">Try a different search or clear your filters.</p>
      </div>
    )
  }

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="Leads table" data-total-leads={stats.total}>
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Lead directory</h2>
          <p className="mt-0.5 text-xs text-slate-500">{selectedIds.size ? `${selectedIds.size} selected` : `${totalCount.toLocaleString()} records`}</p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1050px] border-collapse text-left">
          <thead className="bg-slate-50">
            <tr className="border-b border-slate-200">
              <th scope="col" className="w-11 px-4 py-3">
                <input type="checkbox" aria-label="Select all leads on this page" checked={allSelected} onChange={event => toggleAll(event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
              </th>
              <th scope="col" className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Customer</th>
              <th scope="col" className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Requirement</th>
              <th scope="col" className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Budget</th>
              <th scope="col" className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Priority</th>
              <th scope="col" className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Status</th>
              <th scope="col" className="px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Assigned agent</th>
              <th scope="col" className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wide text-slate-500">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {leads.map(lead => (
              <tr key={lead.id} className={`transition-colors hover:bg-slate-50 ${selectedIds.has(lead.id) ? 'bg-blue-50/50' : 'bg-white'}`}>
                <td className="px-4 py-3 align-middle">
                  <input type="checkbox" aria-label={`Select ${lead.full_name}`} checked={selectedIds.has(lead.id)} onChange={event => toggleOne(lead.id, event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                </td>
                <td className="max-w-[230px] px-3 py-3 align-middle">
                  <div className="flex min-w-0 items-center gap-2">
                    <Link href={`/leads/${lead.id}`} className="truncate text-sm font-semibold text-slate-900 hover:text-blue-700">{lead.full_name}</Link>
                    {lead.callNotPicked && <Link href={`/leads/${lead.id}`} className="inline-flex shrink-0 items-center rounded-full bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-800 ring-1 ring-inset ring-rose-200">Call Not Picked</Link>}
                    {lead.inboundReviewRequired ? (
                      <Link href={`/leads/${lead.id}`} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200" aria-label={`Inbound call review required for ${lead.full_name}`}>
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-600" />Action Required: Inbound Call
                      </Link>
                    ) : lead.aiReviewRequired && (
                      <Link href={`/leads/${lead.id}`} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200" aria-label={`Review AI analysis for ${lead.full_name}`}>
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-600" />Review Required
                      </Link>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{lead.phone || 'No phone'}{lead.email ? ` · ${lead.email}` : ''}</p>
                </td>
                <td className="max-w-[190px] px-3 py-3 align-middle">
                  <p className="truncate text-sm text-slate-700">{lead.interested_in || '—'}</p>
                  {lead.location_preference && <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500"><MapPin className="h-3 w-3 shrink-0" />{lead.location_preference}</p>}
                </td>
                <td className="whitespace-nowrap px-3 py-3 align-middle text-sm font-medium text-slate-700">
                  {lead.budget_min != null || lead.budget_max != null
                    ? `${lead.budget_min != null ? formatCurrency(lead.budget_min) : '—'} – ${lead.budget_max != null ? formatCurrency(lead.budget_max) : '—'}`
                    : '—'}
                </td>
                <td className="px-3 py-3 align-middle"><PriorityBadge priority={lead.priority} /></td>
                <td className="px-3 py-3 align-middle"><StatusBadge status={lead.status} /></td>
                <td className="px-3 py-3 align-middle">
                  {lead.profiles?.full_name ? (
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-100 text-[10px] font-semibold text-blue-700">{getInitials(lead.profiles.full_name)}</span>
                      <span className="max-w-[130px] truncate text-xs font-medium text-slate-700">{lead.profiles.full_name}</span>
                    </div>
                  ) : <span className="text-xs text-slate-400">Unassigned</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-3 align-middle">
                  <div className="flex items-center justify-end gap-1.5">
                    <Link href={`/leads/${lead.id}`} className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-blue-50 hover:text-blue-700">
                      View <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link href={`/leads/${lead.id}/history`} className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900" aria-label={`View history for ${lead.full_name}`}>
                      <History className="h-3.5 w-3.5" />History
                    </Link>
                    <button type="button" onClick={() => handleCall(lead)} disabled={!lead.phone || callingId === lead.id} aria-label={`Call ${lead.full_name}`} title={lead.phone ? 'Call lead' : 'No phone number'} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50">
                      <PhoneCall className="h-3.5 w-3.5" />{callingId === lead.id ? 'Calling…' : 'Call'}
                    </button>
                  </div>
                  <p className="mt-1 text-right text-[10px] text-slate-400">{formatRelative(lead.created_at)}</p>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400 sm:px-5">Selecting leads is ready for future bulk actions.</div>
    </section>
  )
}
