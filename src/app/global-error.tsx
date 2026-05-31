'use client'

import { useEffect } from 'react'
import { AlertCircle, RefreshCw } from 'lucide-react'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('Fatal global layout error:', error)
  }, [error])

  return (
    <html lang="en" className="dark">
      <body className="bg-zinc-950 text-zinc-100 min-h-screen antialiased flex flex-col items-center justify-center p-4">
        {/* Glowing aura */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 rounded-full bg-rose-500/10 blur-[130px] pointer-events-none" />

        <div className="bg-zinc-900/80 border border-zinc-800/80 backdrop-blur-md rounded-2xl p-6 sm:p-8 max-w-md w-full text-center space-y-6 shadow-2xl relative z-10">
          
          {/* Critical Error Icon */}
          <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center mx-auto shadow-lg">
            <AlertCircle className="w-8 h-8 animate-pulse" />
          </div>

          {/* Messages */}
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-white tracking-tight">Critical System Incident</h1>
            <p className="text-zinc-400 text-sm leading-relaxed">
              A fatal application engine error occurred. The system could not initialize the shell environment.
            </p>
          </div>

          {/* Action */}
          <button
            onClick={() => reset()}
            className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-gradient-to-r from-red-500 to-orange-500 text-white shadow-lg shadow-red-500/15 hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-4 h-4 animate-spin" style={{ animationDuration: '3s' }} />
            Re-initialize Application
          </button>
        </div>
      </body>
    </html>
  )
}
