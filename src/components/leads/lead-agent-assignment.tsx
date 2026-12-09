'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LoaderCircle, UserRoundCog } from 'lucide-react'
import { assignLeadAgentAction } from '@/modules/leads/actions'

type AgentOption = { id: string; full_name: string }

export default function LeadAgentAssignment({ leadId, currentAgentId, agents }: {
  leadId: string
  currentAgentId: string | null
  agents: AgentOption[]
}) {
  const router = useRouter()
  const [agentId, setAgentId] = useState(currentAgentId || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const result = await assignLeadAgentAction(leadId, agentId || null)
      if (!result.success) {
        setError(result.error)
        return
      }
      setMessage(result.message || 'Assignment saved.')
      router.refresh()
    } catch {
      setError('Could not update the assigned agent.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
    <label className="block text-xs font-medium text-slate-600" htmlFor={`assigned-agent-${leadId}`}>Reassign agent</label>
    <div className="flex gap-2">
      <select id={`assigned-agent-${leadId}`} value={agentId} onChange={event => setAgentId(event.target.value)} disabled={busy} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100">
        <option value="">Unassigned</option>
        {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.full_name}</option>)}
      </select>
      <button type="button" onClick={save} disabled={busy || agentId === (currentAgentId || '')} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <UserRoundCog className="h-3.5 w-3.5" />}Edit Agent
      </button>
    </div>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    {message && <p role="status" className="text-xs text-emerald-700">{message}</p>}
  </div>
}
