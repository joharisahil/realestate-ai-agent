'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, AlertCircle, Clock3, LoaderCircle, Phone, Radio, Search, Users } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

type LeadInfo = { id: string; full_name: string; phone: string | null; source: string; priority: string; assigned_to: string | null; metadata?: Record<string, unknown> | null }
type AgentInfo = { id: string; full_name: string; role?: string; is_available: boolean; is_active: boolean }
type CallRow = {
  id: string; organization_id: string; lead_id: string; agent_id: string | null; status: string
  direction: string; created_at: string; answered_at?: string | null; client_answered_at?: string | null
  client_status?: string | null; duration: number | null
  notes: string | null; ai_insights?: Record<string, unknown> | null
  lead: LeadInfo | null; agent: { id: string; full_name: string } | null
}
type QueueRow = {
  id: string; organization_id: string; lead_id: string; priority: number; status: string
  scheduled_at: string; created_at: string; lead: LeadInfo | null; assignedAgentName?: string | null
}
type SourceFilter = 'all' | 'manual' | 'inbound' | 'instagram' | 'facebook'
type PriorityFilter = 'all' | 'priority' | 'normal'
const CALL_AGENT_ROLES = ['sales_agent', 'sales_manager', 'admin', 'field_executive']
const LIVE_CALL_STATUSES = new Set(['initiated', 'ringing', 'answered', 'in-progress'])

function isTerminalInvalidClientCall(call: CallRow) {
  const outcome = String(call.ai_insights?.outcome || '')
  return ['invalid_number', 'client_unreachable'].includes(outcome) || call.client_status === 'failed'
}

function isStaleAnsweredCall(call: CallRow, now: number) {
  const clientStatus = String(call.client_status || '').toLowerCase()
  const clientAnswered = Boolean(call.client_answered_at) || ['answered', 'completed', 'in-progress', 'in_progress'].includes(clientStatus)
  const answeredAt = call.answered_at ? new Date(call.answered_at).getTime() : new Date(call.created_at).getTime()
  return call.direction === 'outbound' && ['answered', 'in-progress'].includes(call.status) &&
    !clientAnswered && clientStatus !== 'failed' && Number.isFinite(answeredAt) && now - answeredAt > 90_000
}

function isStaleUnansweredCall(call: CallRow, now: number) {
  if (call.direction !== 'outbound' || !['initiated', 'ringing'].includes(call.status)) return false
  const hasAnswer = Boolean(call.answered_at) || ['answered', 'completed', 'in-progress', 'in_progress'].includes(String(call.client_status || '').toLowerCase())
  const createdAt = new Date(call.created_at).getTime()
  return !hasAnswer && Number.isFinite(createdAt) && now - createdAt > 120_000
}

function shouldExcludeFromLiveBoard(call: CallRow, now: number) {
  return isTerminalInvalidClientCall(call) || isStaleAnsweredCall(call, now) || isStaleUnansweredCall(call, now)
}

function isLiveCall(call: CallRow, now: number) {
  return LIVE_CALL_STATUSES.has(call.status) && !shouldExcludeFromLiveBoard(call, now)
}

function isCallAgent(agent: AgentInfo) {
  return CALL_AGENT_ROLES.includes(agent.role || '')
}

function relation<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null
}

function sourceGroup(source?: string | null, direction?: string | null): Exclude<SourceFilter, 'all'> | null {
  const normalized = (source || '').toLowerCase()
  if (direction === 'inbound' || normalized === 'inbound_call' || normalized === 'inbound') return 'inbound'
  if (normalized === 'facebook') return 'facebook'
  if (normalized === 'instagram') return 'instagram'
  if (['manual', 'walk_in', 'reception', 'referral'].includes(normalized)) return 'manual'
  return null
}

function isPriorityCall(call: CallRow) {
  return /queue priority\s+1/i.test(call.notes || '')
}

function elapsedLabel(startAt: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - new Date(startAt).getTime()) / 1000))
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
}

function statusClasses(status: string) {
  if (status === 'no-answer') return 'bg-rose-50 text-rose-700 ring-rose-200'
  if (['answered', 'in-progress'].includes(status)) return 'bg-emerald-50 text-emerald-700 ring-emerald-200'
  if (status === 'ringing') return 'bg-amber-50 text-amber-700 ring-amber-200'
  return 'bg-blue-50 text-blue-700 ring-blue-200'
}

export default function CallBoardPage() {
  const supabase = useMemo(() => createClient(), [])
  const [organizationId, setOrganizationId] = useState<string | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [agentScoped, setAgentScoped] = useState(false)
  const [agents, setAgents] = useState<AgentInfo[]>([])
  const [calls, setCalls] = useState<CallRow[]>([])
  const [queue, setQueue] = useState<QueueRow[]>([])
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all')
  const [agentFilter, setAgentFilter] = useState('')
  const [search, setSearch] = useState('')
  const [now, setNow] = useState(Date.now())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const leadCache = useRef(new Map<string, LeadInfo>())
  const agentCache = useRef(new Map<string, { id: string; full_name: string }>())

  useEffect(() => {
    let cancelled = false
    const initialize = async () => {
      setLoading(true)
      setError(null)
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      if (authError || !user) {
        if (!cancelled) { setError('Sign in to view the call board.'); setLoading(false) }
        return
      }
      const { data: profile, error: profileError } = await (supabase as any).from('profiles')
        .select('id, organization_id, role, role_id')
        .eq('id', user.id)
        .maybeSingle()
      if (profileError || !profile?.organization_id) {
        if (!cancelled) { setError('Could not load your organization.'); setLoading(false) }
        return
      }
      const orgId = String(profile.organization_id)
      let currentRole = String(profile.role || '').trim().toLowerCase().replace(/[ -]+/g, '_')
      if (profile.role_id && currentRole !== 'superadmin') {
        const { data: assignedRole } = await (supabase as any).from('roles').select('role_key').eq('id', profile.role_id).maybeSingle()
        currentRole = String(assignedRole?.role_key || currentRole).trim().toLowerCase().replace(/[ -]+/g, '_')
      }
      const isScopedAgent = currentRole === 'sales_agent' || currentRole === 'field_executive'
      let callsQuery = (supabase as any).from('calls').select('id, organization_id, lead_id, agent_id, status, direction, created_at, answered_at, client_answered_at, client_status, duration, notes, ai_insights, leads:lead_id ( id, full_name, phone, source, priority, assigned_to, metadata ), profiles:agent_id ( id, full_name )')
        .eq('organization_id', orgId).in('status', ['initiated', 'ringing', 'answered', 'in-progress', 'no-answer'])
      let queueQuery = (supabase as any).from('call_queue').select('id, organization_id, lead_id, priority, status, scheduled_at, created_at, leads:lead_id ( id, full_name, phone, source, priority, assigned_to, metadata )')
        .eq('organization_id', orgId).eq('status', 'pending')
      if (isScopedAgent) {
        callsQuery = callsQuery.eq('leads.assigned_to', user.id)
        queueQuery = queueQuery.eq('leads.assigned_to', user.id)
      }
      const [agentsResult, callsResult, queueResult] = await Promise.all([
        (supabase as any).from('profiles').select('id, full_name, role, is_available, is_active')
          .eq('organization_id', orgId).eq('is_active', true).in('role', CALL_AGENT_ROLES).order('full_name'),
        callsQuery.order('created_at', { ascending: false }),
        queueQuery.order('priority', { ascending: false }).order('created_at', { ascending: true }),
      ])
      if (cancelled) return
      const firstError = agentsResult.error || callsResult.error || queueResult.error
      if (firstError) {
        setError(firstError.message || 'Could not load call board data.')
        setLoading(false)
        return
      }

      const agentRows = (agentsResult.data ?? []) as AgentInfo[]
      const agentMap = new Map<string, { id: string; full_name: string }>()
      for (const agent of agentRows) agentMap.set(agent.id, { id: agent.id, full_name: agent.full_name })
      const callRows: CallRow[] = (callsResult.data ?? []).map((row: any) => {
        const lead = relation<LeadInfo>(row.leads)
        const joinedAgent = relation<{ id: string; full_name: string }>(row.profiles)
        if (lead) leadCache.current.set(lead.id, lead)
        if (joinedAgent) agentMap.set(joinedAgent.id, joinedAgent)
        return { ...row, lead, agent: joinedAgent ?? agentMap.get(row.agent_id) ?? null }
      })
      const queueRows: QueueRow[] = (queueResult.data ?? []).map((row: any) => {
        const lead = relation<LeadInfo>(row.leads)
        if (lead) leadCache.current.set(lead.id, lead)
        return { ...row, lead, assignedAgentName: lead?.assigned_to ? agentMap.get(lead.assigned_to)?.full_name ?? null : null }
      })
      agentCache.current = agentMap
      setCurrentUserId(user.id)
      setAgentScoped(isScopedAgent)
      setOrganizationId(orgId)
      setAgents(agentRows)
      setCalls(callRows.filter(call => !shouldExcludeFromLiveBoard(call, Date.now())))
      setQueue(queueRows)
      setAgentFilter(isScopedAgent ? user.id : '')
      setLoading(false)
    }
    void initialize()
    return () => { cancelled = true }
  }, [supabase])

  useEffect(() => {
    if (!organizationId) return
    const channel = supabase.channel('call-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls', filter: `organization_id=eq.${organizationId}` }, (payload: any) => {
        if (payload.eventType === 'DELETE') {
          setCalls(rows => rows.filter(row => row.id !== payload.old?.id))
          return
        }
        const row = payload.new
        if (!row?.id) return
        if ((!LIVE_CALL_STATUSES.has(row.status) && row.status !== 'no-answer') || shouldExcludeFromLiveBoard(row as CallRow, Date.now())) {
          setCalls(rows => rows.filter(item => item.id !== row.id))
          return
        }
        const call: CallRow = {
          ...row,
          lead: leadCache.current.get(row.lead_id) ?? null,
          agent: agentCache.current.get(row.agent_id) ?? null,
        }
        setCalls(rows => rows.some(item => item.id === call.id)
          ? rows.map(item => item.id === call.id ? { ...item, ...call, lead: call.lead ?? item.lead, agent: call.agent ?? item.agent } : item)
          : [call, ...rows])
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_queue', filter: `organization_id=eq.${organizationId}` }, (payload: any) => {
        if (payload.eventType === 'DELETE') {
          setQueue(rows => rows.filter(row => row.id !== payload.old?.id))
          return
        }
        const row = payload.new
        if (!row?.id) return
        const lead = leadCache.current.get(row.lead_id) ?? null
        if (row.status !== 'pending') {
          setQueue(rows => rows.filter(item => item.id !== row.id))
          return
        }
        const item: QueueRow = { ...row, lead, assignedAgentName: lead?.assigned_to ? agentCache.current.get(lead.assigned_to)?.full_name ?? null : null }
        setQueue(rows => {
          const updated = rows.some(existing => existing.id === item.id)
            ? rows.map(existing => existing.id === item.id ? { ...existing, ...item, lead: item.lead ?? existing.lead } : existing)
            : [...rows, item]
          return updated.sort((a, b) => b.priority - a.priority || new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads', filter: `organization_id=eq.${organizationId}` }, (payload: any) => {
        if (payload.eventType === 'DELETE') {
          leadCache.current.delete(payload.old?.id)
          return
        }
        const lead = payload.new as LeadInfo
        if (!lead?.id) return
        leadCache.current.set(lead.id, lead)
        setCalls(rows => rows.map(row => row.lead_id === lead.id ? { ...row, lead } : row))
        setQueue(rows => rows.map(row => row.lead_id === lead.id ? { ...row, lead } : row))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles', filter: `organization_id=eq.${organizationId}` }, (payload: any) => {
        if (payload.eventType === 'DELETE') {
          agentCache.current.delete(payload.old?.id)
          setAgents(rows => rows.filter(agent => agent.id !== payload.old?.id))
          return
        }
        const profile = payload.new as AgentInfo
        if (!profile?.id) return
        if (profile.is_active && isCallAgent(profile)) agentCache.current.set(profile.id, { id: profile.id, full_name: profile.full_name })
        else agentCache.current.delete(profile.id)
        setCalls(rows => rows.map(call => call.agent_id === profile.id
          ? { ...call, agent: profile.is_active && isCallAgent(profile) ? { id: profile.id, full_name: profile.full_name } : null }
          : call))
        setAgents(rows => profile.is_active && isCallAgent(profile)
          ? rows.some(agent => agent.id === profile.id)
            ? rows.map(agent => agent.id === profile.id ? { ...agent, ...profile } : agent)
            : [...rows, profile].sort((a, b) => a.full_name.localeCompare(b.full_name))
          : rows.filter(agent => agent.id !== profile.id))
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError('Realtime connection interrupted. The board will continue showing its last received state.')
      })
    return () => { void supabase.removeChannel(channel) }
  }, [organizationId, supabase])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setCalls(rows => rows.filter(call => !shouldExcludeFromLiveBoard(call, now)))
  }, [now])

  const agentStatus = useMemo(() => {
    const liveCalls = calls.filter(call => isLiveCall(call, now))
    const ringing = new Set(liveCalls.filter(call => ['initiated', 'ringing'].includes(call.status)).map(call => call.agent_id).filter(Boolean))
    const talking = new Set(liveCalls.filter(call => ['answered', 'in-progress'].includes(call.status)).map(call => call.agent_id).filter(Boolean))
    const busy = new Set([...ringing, ...talking])
    const idle = agents.filter(agent => agent.is_available && !busy.has(agent.id)).length
    return { ringing: ringing.size, talking: talking.size, idle }
  }, [agents, calls, now])

  const visibleCalls = calls.filter(call => {
    if (agentScoped && call.lead?.assigned_to !== currentUserId) return false
    if (!agentScoped && agentFilter && call.agent_id !== agentFilter) return false
    if (priorityFilter === 'priority' && !isPriorityCall(call)) return false
    if (priorityFilter === 'normal' && isPriorityCall(call)) return false
    if (sourceFilter !== 'all' && sourceGroup(call.lead?.source, call.direction) !== sourceFilter) return false
    const query = search.trim().toLowerCase()
    return !query || [call.lead?.full_name, call.lead?.phone, call.agent?.full_name].some(value => value?.toLowerCase().includes(query))
  })
  const activeVisibleCalls = visibleCalls.filter(call => isLiveCall(call, now))
  const visibleNotPickedCalls = visibleCalls.filter(call => call.status === 'no-answer' && call.lead?.metadata?.call_not_picked === true)
  const visibleQueue = queue.filter(item => {
    if (agentScoped && item.lead?.assigned_to !== currentUserId) return false
    if (agentFilter && item.lead?.assigned_to !== agentFilter) return false
    if (priorityFilter === 'priority' && item.priority !== 1) return false
    if (priorityFilter === 'normal' && item.priority !== 0) return false
    if (sourceFilter !== 'all' && sourceGroup(item.lead?.source) !== sourceFilter) return false
    const query = search.trim().toLowerCase()
    return !query || [item.lead?.full_name, item.lead?.phone].some(value => value?.toLowerCase().includes(query))
  })

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-wider text-blue-600">Operations</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Call Board</h1><p className="mt-1 text-sm text-slate-500">Live call activity and pending call queue.</p>{agentScoped && <p className="mt-1 text-xs font-semibold text-blue-700">My Queue: {queue.filter(item => item.lead?.assigned_to === currentUserId).length}</p>}</div>
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"><Radio className="h-3.5 w-3.5 animate-pulse" />Live</span>
      </header>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Agent live status">
        <StatusCard label="Ringing agents" value={agentStatus.ringing} icon={<Phone className="h-4 w-4" />} color="amber" />
        <StatusCard label="Talking agents" value={agentStatus.talking} icon={<Activity className="h-4 w-4" />} color="emerald" />
        <StatusCard label="Idle agents" value={agentStatus.idle} icon={<Users className="h-4 w-4" />} color="blue" />
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm xl:flex-row xl:items-center">
        <label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search lead, phone, or agent" className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" /></label>
        <select aria-label="Filter by source" value={sourceFilter} onChange={event => setSourceFilter(event.target.value as SourceFilter)} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"><option value="all">All sources</option><option value="manual">Manual</option><option value="inbound">Inbound</option><option value="instagram">Instagram</option><option value="facebook">Facebook</option></select>
        <select aria-label="Filter by priority" value={priorityFilter} onChange={event => setPriorityFilter(event.target.value as PriorityFilter)} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"><option value="all">All priorities</option><option value="priority">Priority</option><option value="normal">Normal</option></select>
        {!agentScoped && <select aria-label="Filter by agent" value={agentFilter} onChange={event => setAgentFilter(event.target.value)} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"><option value="">All agents</option>{agents.map(agent => <option key={agent.id} value={agent.id}>{agent.full_name}{agent.id === currentUserId ? ' (You)' : ''}</option>)}</select>}
      </section>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {loading ? <div className="flex min-h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500"><LoaderCircle className="mr-2 h-4 w-4 animate-spin" />Loading call board…</div> : <>
        <section className="space-y-3">
          <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-slate-900">Live Calls</h2><span className="text-xs text-slate-500">{activeVisibleCalls.length} active</span></div>
          {activeVisibleCalls.length ? <div className="grid gap-3 xl:grid-cols-2">{activeVisibleCalls.map(call => <LiveCallCard key={call.id} call={call} now={now} />)}</div> : <EmptyState>There are no live calls matching these filters.</EmptyState>}
        </section>
        {visibleNotPickedCalls.length > 0 && <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-base font-semibold text-rose-800">Call Not Picked</h2><span className="text-xs text-rose-700">{visibleNotPickedCalls.length} need attention</span></div><div className="grid gap-3 xl:grid-cols-2">{visibleNotPickedCalls.map(call => <LiveCallCard key={call.id} call={call} now={now} />)}</div></section>}
        <section className="space-y-3">
          <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-slate-900">Pending Queue</h2><span className="text-xs text-slate-500">{visibleQueue.length} pending</span></div>
          {visibleQueue.length ? <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><ul className="divide-y divide-slate-100">{visibleQueue.map(item => <li key={item.id}><Link href={`/leads/${item.lead_id}/pre-call`} className="flex flex-wrap items-center gap-3 px-4 py-3 transition hover:bg-slate-50"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.priority === 1 ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>{item.priority === 1 ? 'Priority' : 'Normal'}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{item.lead?.full_name ?? 'Lead'}{item.lead?.metadata?.call_not_picked === true && <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">Call Not Picked</span>}</span><span className="mt-0.5 block text-xs text-slate-500">{item.lead?.phone ?? 'No phone'} · {sourceGroup(item.lead?.source) || item.lead?.source || 'Unknown source'}{!agentScoped && item.assignedAgentName ? ` · Assigned to ${item.assignedAgentName}` : ''}</span></span><span className="inline-flex items-center gap-1 text-xs text-slate-500"><Clock3 className="h-3.5 w-3.5" />{new Date(item.scheduled_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })}</span></Link></li>)}</ul></div> : <EmptyState>The pending queue is empty for these filters.</EmptyState>}
        </section>
      </>}
    </div>
  )
}

function StatusCard({ label, value, icon, color }: { label: string; value: number; icon: React.ReactNode; color: 'amber' | 'emerald' | 'blue' }) {
  const styles = { amber: 'bg-amber-50 text-amber-700', emerald: 'bg-emerald-50 text-emerald-700', blue: 'bg-blue-50 text-blue-700' }
  return <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><span className={`grid h-9 w-9 place-items-center rounded-lg ${styles[color]}`}>{icon}</span><div><p className="text-xs text-slate-500">{label}</p><p className="text-xl font-bold text-slate-900">{value}</p></div></div>
}

function LiveCallCard({ call, now }: { call: CallRow; now: number }) {
  const timerStart = ['answered', 'in-progress'].includes(call.status) ? call.answered_at || call.created_at : call.created_at
  return <Link href={`/leads/${call.lead_id}/pre-call`} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-200 hover:shadow-md">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{call.lead?.full_name ?? 'Lead'}</p>{call.lead?.metadata?.call_not_picked === true && <span className="mt-1 inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">Call Not Picked</span>}<p className="mt-1 text-xs text-slate-500">{call.lead?.phone ?? 'No phone'} · {call.agent?.full_name ?? 'Agent not assigned'}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${statusClasses(call.status)}`}>{call.status}</span></div>
    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs"><span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono font-semibold text-slate-800"><Clock3 className="h-3.5 w-3.5 text-slate-400" />{elapsedLabel(timerStart, now)}</span><span className={`rounded-full px-2.5 py-1 font-medium ${isPriorityCall(call) ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>{isPriorityCall(call) ? 'Priority queue' : 'Normal queue'}</span><span className="rounded-full bg-blue-50 px-2.5 py-1 font-medium capitalize text-blue-700">{sourceGroup(call.lead?.source, call.direction) || call.lead?.source || call.direction}</span><span className="ml-auto capitalize text-slate-400">{call.direction}</span></div>
  </Link>
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">{children}</div>
}
