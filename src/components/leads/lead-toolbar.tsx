'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Search, Table2, Columns3, X } from 'lucide-react'

interface LeadToolbarProps {
  search?: string
  status?: string
  priority?: string
  source?: string
  view?: 'table' | 'kanban'
}

const SELECT_CLASS = 'h-10 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100'

export default function LeadToolbar({ search: initialSearch = '', status = '', priority = '', source = '', view = 'table' }: LeadToolbarProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [search, setSearch] = useState(initialSearch)
  const currentSearch = searchParams.get('search') ?? searchParams.get('q') ?? ''

  useEffect(() => setSearch(currentSearch), [currentSearch])

  useEffect(() => {
    if (search.trim() === currentSearch) return
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString())
      const value = search.trim()
      if (value) params.set('search', value)
      else {
        params.delete('search')
        params.delete('q')
      }
      params.delete('page')
      const query = params.toString()
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
    }, 350)

    return () => window.clearTimeout(timeout)
  }, [search, currentSearch, pathname, router, searchParams])

  const setFilter = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value) params.set(key, value)
    else params.delete(key)
    params.delete('page')
    const query = params.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  const clearFilters = () => {
    setSearch('')
    router.replace(pathname, { scroll: false })
  }

  const hasFilters = Boolean(currentSearch || status || priority || source || searchParams.get('assigned_to') || view === 'kanban')

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm" aria-label="Lead filters">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search leads</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search name, phone, or email..."
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-9 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
          {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-3.5 w-3.5" /></button>}
        </label>

        <div className="grid grid-cols-3 gap-2 xl:flex">
          <label className="min-w-0">
            <span className="sr-only">Filter by status</span>
            <select aria-label="Filter by status" value={status} onChange={event => setFilter('status', event.target.value)} className={SELECT_CLASS}>
              <option value="">All statuses</option>
              <option value="new">New</option><option value="contacted">Contacted</option><option value="interested">Interested</option>
              <option value="site_visit_scheduled">Visit scheduled</option><option value="site_visit_done">Visit done</option>
              <option value="negotiation">Negotiation</option><option value="converted">Converted</option><option value="lost">Lost</option><option value="junk">Junk</option>
            </select>
          </label>
          <label className="min-w-0">
            <span className="sr-only">Filter by priority</span>
            <select aria-label="Filter by priority" value={priority} onChange={event => setFilter('priority', event.target.value)} className={SELECT_CLASS}>
              <option value="">All priorities</option><option value="hot">Hot</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
            </select>
          </label>
          <label className="min-w-0">
            <span className="sr-only">Filter by source</span>
            <select aria-label="Filter by source" value={source} onChange={event => setFilter('source', event.target.value)} className={SELECT_CLASS}>
              <option value="">All sources</option><option value="facebook">Facebook</option><option value="instagram">Instagram</option>
              <option value="whatsapp">WhatsApp</option><option value="website">Website</option><option value="manual">Manual</option>
              <option value="referral">Referral</option><option value="magicbricks">Magicbricks</option><option value="housing">Housing</option><option value="99acres">99acres</option><option value="api">API</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 xl:border-0 xl:pt-0">
          {hasFilters ? (
            <button type="button" onClick={clearFilters} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900">
              <X className="h-3.5 w-3.5" />Clear filters
            </button>
          ) : <span className="hidden xl:block" />}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1" aria-label="Lead view">
            <button type="button" onClick={() => setFilter('view', 'table')} aria-pressed={view === 'table'} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ${view === 'table' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
              <Table2 className="h-3.5 w-3.5" />Table
            </button>
            <button type="button" onClick={() => setFilter('view', 'kanban')} aria-pressed={view === 'kanban'} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ${view === 'kanban' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`} title="Kanban view is coming soon">
              <Columns3 className="h-3.5 w-3.5" />Kanban
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
