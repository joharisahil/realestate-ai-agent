import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import LeadKpiCards from '@/components/leads/lead-kpi-cards'
import LeadToolbar from '@/components/leads/lead-toolbar'
import LeadsDataTable from '@/components/leads/leads-data-table'
import LeadPagination from '@/components/leads/lead-pagination'
import { getLeadsWithFilters, getPendingCallQueueCount, type PaginatedLeadFilters } from '@/modules/leads/queries'

type SearchParams = Record<string, string | string[] | undefined>

interface LeadsPageProps {
  searchParams: Promise<SearchParams>
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function readPageNumber(value: string | undefined, fallback: number) {
  if (!value || !/^\d+$/.test(value)) return fallback
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, 1_000_000) : fallback
}

export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const rawParams = await searchParams
  const rawSearch = firstValue(rawParams.search) ?? firstValue(rawParams.q)
  const filters: PaginatedLeadFilters = {
    search: rawSearch?.trim().slice(0, 120) || undefined,
    page: readPageNumber(firstValue(rawParams.page), 1),
    limit: Math.min(100, readPageNumber(firstValue(rawParams.limit), 50)),
  }

  const [{ leads, totalCount, stats }, pendingCallCount] = await Promise.all([
    getLeadsWithFilters(filters),
    getPendingCallQueueCount(),
  ])
  const view = firstValue(rawParams.view) === 'kanban' ? 'kanban' : 'table'

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 animate-fade-in-up">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Leads</h1>
          <p className="mt-0.5 text-sm text-slate-500">Manage your pipeline and customer relationships</p>
        </div>
        <Link
          href="/leads/new"
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:scale-95"
        >
          <Plus className="h-4 w-4" />
          Add Lead
        </Link>
      </div>

      <div className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
        <span className="h-2 w-2 rounded-full bg-blue-600" />
        <span>Call Queue:</span><strong>{pendingCallCount} Pending</strong>
      </div>

      <LeadKpiCards stats={stats} />
      <LeadToolbar search={filters.search} view={view} />
      <LeadsDataTable leads={leads} totalCount={totalCount} stats={stats} page={filters.page ?? 1} limit={filters.limit ?? 50} view={view} />
      {view === 'table' && <LeadPagination page={filters.page ?? 1} totalCount={totalCount} limit={filters.limit ?? 50} />}
    </div>
  )
}
