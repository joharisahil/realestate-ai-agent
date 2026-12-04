'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { ChevronLeft, ChevronRight } from 'lucide-react'

interface LeadPaginationProps {
  page: number
  totalCount: number
  limit: number
}

export default function LeadPagination({ page, totalCount, limit }: LeadPaginationProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const totalPages = Math.max(1, Math.ceil(totalCount / limit))
  const currentPage = Math.min(Math.max(page, 1), totalPages)
  const firstItem = totalCount === 0 ? 0 : (currentPage - 1) * limit + 1
  const lastItem = Math.min(currentPage * limit, totalCount)

  const navigateToPage = (nextPage: number) => {
    const params = new URLSearchParams(searchParams.toString())
    if (nextPage <= 1) params.delete('page')
    else params.set('page', String(nextPage))
    const query = params.toString()
    router.push(query ? `/leads?${query}` : '/leads', { scroll: false })
  }

  return (
    <nav aria-label="Lead pagination" className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-slate-500">Showing <span className="font-semibold text-slate-700">{firstItem}–{lastItem}</span> of <span className="font-semibold text-slate-700">{totalCount.toLocaleString()}</span> leads</p>
      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <button type="button" onClick={() => navigateToPage(currentPage - 1)} disabled={currentPage <= 1} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
          <ChevronLeft className="h-4 w-4" />Previous
        </button>
        <span className="min-w-20 text-center text-xs font-medium text-slate-600">Page {currentPage} of {totalPages}</span>
        <button type="button" onClick={() => navigateToPage(currentPage + 1)} disabled={currentPage >= totalPages} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
          Next<ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </nav>
  )
}
