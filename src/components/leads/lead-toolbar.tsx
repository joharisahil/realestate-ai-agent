'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Clock3, Columns3, Search, Table2, X } from 'lucide-react'

interface LeadToolbarProps {
  search?: string
  view?: 'table' | 'kanban'
}

function getSupportedParams(searchParams: { get: (key: string) => string | null }) {
  const params = new URLSearchParams()
  for (const key of ['search', 'view', 'limit']) {
    const value = searchParams.get(key)
    if (value) params.set(key, value)
  }
  return params
}

export default function LeadToolbar({ search: initialSearch = '', view = 'table' }: LeadToolbarProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [search, setSearch] = useState(initialSearch)
  const currentSearch = searchParams.get('search') ?? searchParams.get('q') ?? ''

  useEffect(() => setSearch(currentSearch), [currentSearch])

  useEffect(() => {
    if (search.trim() === currentSearch) return
    const timeout = window.setTimeout(() => {
      const params = getSupportedParams(searchParams)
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

  const setView = (nextView: 'table' | 'kanban') => {
    const params = getSupportedParams(searchParams)
    params.set('view', nextView)
    params.delete('page')
    const query = params.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm" aria-label="Lead toolbar">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/call-board" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100">
            <Clock3 className="h-3.5 w-3.5" />Call Pending
          </Link>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1" aria-label="Lead view">
            <button type="button" onClick={() => setView('table')} aria-pressed={view === 'table'} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ${view === 'table' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
              <Table2 className="h-3.5 w-3.5" />Table
            </button>
            <button type="button" onClick={() => setView('kanban')} aria-pressed={view === 'kanban'} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ${view === 'kanban' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`} title="Kanban view is coming soon">
              <Columns3 className="h-3.5 w-3.5" />Kanban
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
