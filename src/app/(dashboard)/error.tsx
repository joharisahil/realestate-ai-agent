'use client'

import { useEffect } from 'react'
import { AlertCircle, RefreshCw, ArrowLeft } from 'lucide-react'

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('Dashboard component error:', error)
  }, [error])

  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center animate-fade-in-up">
      {/* Container */}
      <div className="glass-card max-w-md w-full rounded-2xl p-6 border border-zinc-800/80 shadow-xl space-y-6">
        
        {/* Warning Icon */}
        <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6 animate-pulse" />
        </div>

        {/* Text */}
        <div className="space-y-1.5">
          <h2 className="text-base font-bold text-white">Failed to load content</h2>
          <p className="text-zinc-400 text-xs leading-relaxed max-w-xs mx-auto">
            This module encountered an issue while retrieving realtime records.
          </p>
        </div>

        {/* Diagnostic Snippet */}
        <div className="bg-zinc-950/60 rounded-xl p-3 border border-zinc-850 font-mono text-[10px] text-zinc-500 text-left select-all truncate">
          <span className="font-semibold text-rose-400 mr-1">Error:</span>
          {error.message || 'Data retrieval failure'}
        </div>

        {/* Controls */}
        <div className="flex gap-2.5 pt-1">
          <button
            onClick={() => reset()}
            className="flex-1 py-2.5 px-3 bg-zinc-800 hover:bg-zinc-750 text-white rounded-xl text-xs font-bold transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 shadow"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reload Module
          </button>
          
          <button
            onClick={() => window.history.back()}
            className="flex-1 py-2.5 px-3 border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-850 text-zinc-300 hover:text-white rounded-xl text-xs font-semibold transition-all active:scale-[0.98] flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Go Back
          </button>
        </div>

      </div>
    </div>
  )
}
