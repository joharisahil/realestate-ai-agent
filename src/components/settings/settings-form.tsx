'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Settings, User, Shield, Info, Loader2, Check,
  ToggleLeft, ToggleRight, Radio, Server, AlertTriangle
} from 'lucide-react'
import {
  updateOrgSettingsAction,
  toggleAgentAvailabilityAction
} from '@/modules/dashboard/actions'

interface SettingsFormProps {
  initialMode: 'round_robin' | 'least_busy'
  initialAvailability: boolean
  fallbackAgentId: string | null
  userRole: string
  agents: Array<{ id: string; full_name: string }>
}

export default function SettingsForm({
  initialMode,
  initialAvailability,
  fallbackAgentId,
  userRole,
  agents,
}: SettingsFormProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [availLoading, setAvailLoading] = useState(false)
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Settings State
  const [availability, setAvailability] = useState(initialAvailability)
  const [mode, setMode] = useState<'round_robin' | 'least_busy'>(initialMode)
  const [fallbackAgent, setFallbackAgent] = useState(fallbackAgentId || '')

  const isAdmin = userRole === 'admin' || userRole === 'sales_manager'

  const handleAvailabilityToggle = async () => {
    setAvailLoading(true)
    setStatusMessage(null)
    const nextVal = !availability
    
    const result = await toggleAgentAvailabilityAction(nextVal)
    if (result.success) {
      setAvailability(nextVal)
      setStatusMessage({ type: 'success', text: result.message || 'Availability updated' })
      router.refresh()
    } else {
      setStatusMessage({ type: 'error', text: result.error || 'Failed to update' })
    }
    setAvailLoading(false)
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setStatusMessage(null)

    const result = await updateOrgSettingsAction({
      lead_assignment_mode: mode,
      lead_assignment_fallback_agent: fallbackAgent || undefined,
    })

    if (result.success) {
      setStatusMessage({ type: 'success', text: result.message || 'Settings updated successfully!' })
      router.refresh()
    } else {
      setStatusMessage({ type: 'error', text: result.error || 'Failed to save settings.' })
    }
    setLoading(false)
  }

  return (
    <div className="space-y-6">
      {statusMessage && (
        <div
          className={`p-4 rounded-2xl border text-xs font-semibold animate-fade-in ${
            statusMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* ── Section: Agent Availability ───────────────── */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex items-start gap-3 border-b border-zinc-900 pb-3">
          <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-400">
            <User className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-white font-bold text-sm">Agent Availability</h3>
            <p className="text-zinc-500 text-xs">Toggle your status for incoming leads</p>
          </div>
        </div>

        <div className="flex items-center justify-between p-3.5 bg-zinc-900/40 rounded-2xl border border-zinc-850">
          <div className="space-y-1">
            <p className="text-white font-semibold text-sm flex items-center gap-2">
              Status:
              <span className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full ${
                availability ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${availability ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`} />
                {availability ? 'Available (Online)' : 'Unavailable (Busy)'}
              </span>
            </p>
            <p className="text-zinc-500 text-xs leading-normal">
              {availability
                ? 'You are active in the routing queue and will receive fresh leads.'
                : 'Incoming leads will bypass you and route to other available agents.'}
            </p>
          </div>

          <button
            onClick={handleAvailabilityToggle}
            disabled={availLoading}
            className="text-zinc-400 hover:text-white transition-colors shrink-0"
          >
            {availLoading ? (
              <Loader2 className="w-8 h-8 animate-spin text-zinc-600" />
            ) : availability ? (
              <ToggleRight className="w-9 h-9 text-rose-500" />
            ) : (
              <ToggleLeft className="w-9 h-9 text-zinc-600" />
            )}
          </button>
        </div>
      </div>

      {/* ── Section: Admin Routing Settings ────────────── */}
      {isAdmin ? (
        <form onSubmit={handleSaveSettings} className="glass-card rounded-2xl p-5 space-y-5">
          <div className="flex items-start gap-3 border-b border-zinc-900 pb-3">
            <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-400">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-white font-bold text-sm">Lead Assignment & Workload Settings</h3>
              <p className="text-zinc-500 text-xs">Configure how incoming leads are distributed (Admins/Managers)</p>
            </div>
          </div>

          {/* Mode Selection */}
          <div className="space-y-3">
            <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">
              Distribution Algorithm
            </label>
            
            <div className="grid grid-cols-1 gap-3">
              {/* Option 1: Round Robin */}
              <button
                type="button"
                onClick={() => setMode('round_robin')}
                className={`p-4 rounded-2xl border text-left flex gap-3 transition-all ${
                  mode === 'round_robin'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-300 shadow-glow-rose'
                    : 'bg-zinc-900/40 border-zinc-850 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <div className="w-5 h-5 rounded-full border-2 border-current flex items-center justify-center shrink-0 mt-0.5">
                  {mode === 'round_robin' && <span className="w-2.5 h-2.5 rounded-full bg-current" />}
                </div>
                <div>
                  <p className="text-white font-semibold text-sm">Round Robin (Sequential)</p>
                  <p className="text-zinc-500 text-xs mt-1 leading-normal">
                    Distributes incoming leads sequentially to available agents. Ensures an equal volume of opportunities over time.
                  </p>
                </div>
              </button>

              {/* Option 2: Least Busy */}
              <button
                type="button"
                onClick={() => setMode('least_busy')}
                className={`p-4 rounded-2xl border text-left flex gap-3 transition-all ${
                  mode === 'least_busy'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-300 shadow-glow-rose'
                    : 'bg-zinc-900/40 border-zinc-850 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <div className="w-5 h-5 rounded-full border-2 border-current flex items-center justify-center shrink-0 mt-0.5">
                  {mode === 'least_busy' && <span className="w-2.5 h-2.5 rounded-full bg-current" />}
                </div>
                <div>
                  <p className="text-white font-semibold text-sm">Least Busy (Load Balancing)</p>
                  <p className="text-zinc-500 text-xs mt-1 leading-normal">
                    Routes fresh leads to the active agent who currently holds the lowest amount of active, open client tasks. Prevents agent burnout.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Fallback Agent */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">
              Emergency Fallback Agent
            </label>
            <p className="text-zinc-500 text-xs leading-normal">
              If all agents are offline/unavailable, leads will route to this backup agent.
            </p>
            <select
              value={fallbackAgent}
              onChange={(e) => setFallbackAgent(e.target.value)}
              className="input-field cursor-pointer h-11"
            >
              <option value="">-- Choose fallback agent (Oldest admin default) --</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>{a.full_name}</option>
              ))}
            </select>
          </div>

          {/* Submit */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={loading}
              className="w-full gradient-brand text-white font-semibold rounded-2xl py-3.5 text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-glow-rose disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving Configuration...
                </>
              ) : (
                'Save Settings'
              )}
            </button>
          </div>
        </form>
      ) : (
        <div className="glass-card rounded-2xl p-5 border border-amber-500/10 bg-amber-500/5 text-amber-300 text-xs flex gap-3">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <p className="leading-relaxed">
            Note: Admin privileges are required to configure organization lead routing modes or fallback assignments. Toggling your personal availability is allowed for your sales profile.
          </p>
        </div>
      )}
    </div>
  )
}
