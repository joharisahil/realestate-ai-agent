'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { AlertTriangle, RefreshCw, Home, ShieldAlert } from 'lucide-react'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // Log the error to an analytics service
    console.error('Unhandled application error:', error)
  }, [error])

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center p-4">
      {/* Decorative background glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 rounded-full bg-rose-500/10 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 left-1/3 w-64 h-64 rounded-full bg-amber-500/5 blur-[100px] pointer-events-none" />

      <div className="glass-card max-w-md w-full rounded-2xl p-6 sm:p-8 border border-zinc-800/80 shadow-2xl relative z-10 text-center space-y-6">
        
        {/* Error Icon */}
        <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mx-auto shadow-lg shadow-rose-950/20">
          <AlertTriangle className="w-8 h-8 animate-bounce" />
        </div>

        {/* Header */}
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-white tracking-tight">Something went wrong</h1>
          <p className="text-zinc-400 text-sm leading-relaxed">
            An unexpected error occurred. The development team has been automatically notified.
          </p>
        </div>

        {/* Error Details (Glass Box) */}
        <div className="bg-zinc-950/80 rounded-xl border border-zinc-850 p-4 text-left font-mono text-xs text-rose-300 overflow-x-auto max-h-[140px] select-text">
          <div className="flex gap-2 items-center text-zinc-500 mb-1.5 pb-1 border-b border-zinc-900">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span className="font-semibold uppercase tracking-wider text-[10px]">Diagnostics</span>
          </div>
          <p className="font-semibold truncate">{error.name || 'Error'}: {error.message || 'Unknown crash'}</p>
          {error.digest && (
            <p className="text-[10px] text-zinc-500 mt-1">Digest: {error.digest}</p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            onClick={() => reset()}
            className="flex-1 py-3 px-4 rounded-xl font-bold text-sm bg-gradient-to-r from-rose-500 to-amber-500 text-white shadow-lg shadow-rose-500/10 hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Try again
          </button>
          
          <Link
            href="/"
            className="flex-1 py-3 px-4 rounded-xl font-semibold text-sm border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:bg-zinc-850 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
          >
            <Home className="w-4 h-4" />
            Go Home
          </Link>
        </div>
      </div>
    </div>
  )
}
