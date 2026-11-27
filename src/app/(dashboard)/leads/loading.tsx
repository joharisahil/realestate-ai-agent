import Skeleton from '@/components/ui/skeleton'

export default function LeadsLoading() {
  return (
    <div aria-label="Loading leads" className="space-y-5">
      {/* Page title and primary action */}
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-32 rounded-lg" />
          <Skeleton className="h-4 w-40 rounded-md" />
        </div>
        <Skeleton className="h-10 w-28 rounded-xl" />
      </div>

      {/* Status filters and search */}
      <div className="flex gap-2 overflow-hidden">
        {[0, 1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-9 w-24 shrink-0 rounded-xl" />)}
      </div>
      <Skeleton className="h-11 w-full rounded-xl" />

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <Skeleton className="h-3 w-24 rounded-md" />
            <Skeleton className="mt-3 h-8 w-14 rounded-lg" />
            <Skeleton className="mt-2 h-3 w-20 rounded-md" />
          </div>
        ))}
      </div>

      {/* Lead list and secondary panel */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-40 max-w-full rounded-md" />
                <Skeleton className="h-3 w-56 max-w-full rounded-md" />
                <Skeleton className="h-3 w-32 max-w-full rounded-md" />
              </div>
              <Skeleton className="hidden h-8 w-20 rounded-lg sm:block" />
            </div>
          ))}
        </div>
        <aside className="hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:block">
          <Skeleton className="h-4 w-32 rounded-md" />
          <div className="mt-5 space-y-4">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-28 rounded-md" />
                  <Skeleton className="h-3 w-20 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}
