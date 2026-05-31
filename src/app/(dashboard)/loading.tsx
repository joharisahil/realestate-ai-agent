import { Clock, RefreshCw } from 'lucide-react'

export default function DashboardLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      
      {/* ── Top Header / Clock Skeleton ───────────────────────── */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="space-y-2">
          {/* Page Title skeleton */}
          <div className="h-7 w-48 bg-zinc-800 rounded-xl" />
          {/* Subtitle skeleton */}
          <div className="h-4 w-64 bg-zinc-900 rounded-lg" />
        </div>

        {/* Digital Clock card skeleton */}
        <div className="glass-card rounded-2xl px-5 py-3 flex items-center gap-4 border border-zinc-800/80 w-full md:w-56 shrink-0 shadow-lg bg-zinc-900/40">
          <div className="w-10 h-10 rounded-xl bg-zinc-850 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 text-zinc-700 animate-spin" style={{ animationDuration: '4s' }} />
          </div>
          <div className="space-y-1.5 flex-1">
            <div className="h-5 w-24 bg-zinc-800 rounded-md" />
            <div className="h-3 w-32 bg-zinc-850 rounded-sm" />
          </div>
        </div>
      </div>

      {/* ── Tabs Selector skeleton ──────────────────────────────── */}
      <div className="h-9 w-60 bg-zinc-900/50 rounded-xl border border-zinc-800/60" />

      {/* ── Main Stat Grid skeletons ──────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="glass-card rounded-2xl p-4.5 border border-zinc-800/80 bg-zinc-900/30 relative overflow-hidden space-y-3.5">
            <div className="flex justify-between items-center">
              <div className="h-3.5 w-20 bg-zinc-800 rounded-md" />
              <div className="w-7 h-7 rounded-lg bg-zinc-850" />
            </div>
            <div className="h-7 w-12 bg-zinc-750 rounded-lg" />
            <div className="absolute inset-0 bg-gradient-to-br from-zinc-800/5 to-transparent pointer-events-none" />
          </div>
        ))}
      </div>

      {/* ── Main Body Double Columns skeletons ────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Large Left Column skeleton */}
        <div className="lg:col-span-2 space-y-6">
          <div className="glass-card rounded-2xl p-6 border border-zinc-800/80 bg-zinc-900/25 space-y-4">
            <div className="flex justify-between items-center">
              <div className="h-4.5 w-40 bg-zinc-800 rounded-md" />
              <div className="h-3 w-16 bg-zinc-850 rounded-md" />
            </div>
            
            {/* Long visual rows represent charts/forms */}
            <div className="space-y-3 pt-2">
              <div className="h-16 w-full bg-zinc-950/40 border border-zinc-850 rounded-2xl" />
              <div className="h-16 w-full bg-zinc-950/40 border border-zinc-850 rounded-2xl" />
              <div className="h-28 w-full bg-zinc-950/40 border border-zinc-850 rounded-2xl flex items-center justify-center">
                <RefreshCw className="w-6 h-6 text-zinc-850 animate-spin" />
              </div>
            </div>
          </div>
        </div>

        {/* Sidebar skeleton */}
        <div className="space-y-6">
          <div className="glass-card rounded-2xl p-5 border border-zinc-800/80 bg-zinc-900/25 space-y-4">
            <div className="h-4 w-32 bg-zinc-800 rounded-md" />
            
            {/* Simple listed rows */}
            <div className="space-y-3 pt-1">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3.5 p-2 bg-zinc-950/30 border border-zinc-850/60 rounded-xl">
                  <div className="w-9 h-9 rounded-lg bg-zinc-800 shrink-0" />
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="h-3 w-28 bg-zinc-800 rounded-sm" />
                    <div className="h-2 w-16 bg-zinc-850 rounded-sm" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

      </div>

    </div>
  )
}
