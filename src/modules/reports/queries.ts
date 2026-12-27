import { createClient } from '@/lib/supabase/server'
import { applyBranchScope, getBranchContext } from '@/modules/branches/context'
import { LEAD_SOURCE_LABELS } from '@/utils/constants'

export interface SourceReport {
  source: string
  label: string
  count: number
  percentage: number
  color: string
}

export interface TemperatureReport {
  hot: number
  warm: number
  cold: number
}

export interface FunnelStage {
  stage: string
  label: string
  count: number
  percentage: number // percentage of total leads
  color: string
}

export interface AgentReport {
  id: string
  full_name: string
  avatar_url: string | null
  total_leads: number
  won_leads: number
  lost_leads: number
  conversion_rate: number
}

export interface CallReport {
  total_calls: number
  inbound_calls: number
  outbound_calls: number
  completed_calls: number
  missed_calls: number
  average_duration: number
}

export interface ReportsSummary {
  total_leads: number
  sources: SourceReport[]
  temperatures: TemperatureReport
  funnel: FunnelStage[]
  agents: AgentReport[]
  calls: CallReport
}

export async function getReportsSummary(organizationId: string): Promise<ReportsSummary> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== organizationId) {
    return { total_leads: 0, sources: [], temperatures: { hot: 0, warm: 0, cold: 0 }, funnel: [], agents: [], calls: { total_calls: 0, inbound_calls: 0, outbound_calls: 0, completed_calls: 0, missed_calls: 0, average_duration: 0 } }
  }

  // 1. Fetch all leads for organization
  let leadsQuery = supabase
    .from('leads')
    .select('id, source, lead_temperature, lead_status, assigned_agent_id')
    .eq('organization_id', organizationId)
  leadsQuery = applyBranchScope(leadsQuery, branchContext) as typeof leadsQuery
  const { data: leads } = await leadsQuery as { data: any[] | null }

  const allLeads = leads ?? []
  const totalLeads = allLeads.length

  // ── A. LEAD SOURCES ─────────────────────────────────────────
  const sourceCounts: Record<string, number> = {}
  allLeads.forEach(lead => {
    const src = lead.source || 'other'
    sourceCounts[src] = (sourceCounts[src] ?? 0) + 1
  })

  const sourceColors: Record<string, string> = {
    facebook: 'bg-blue-500',
    instagram: 'bg-pink-500',
    website: 'bg-teal-500',
    whatsapp: 'bg-emerald-500',
    magicbricks: 'bg-amber-500',
    housing: 'bg-orange-500',
    manual: 'bg-zinc-500',
    api: 'bg-indigo-500',
    zapier: 'bg-violet-500',
    referral: 'bg-rose-500',
    other: 'bg-zinc-655',
  }

  const sources: SourceReport[] = Object.keys(sourceCounts).map(src => {
    const count = sourceCounts[src]
    const percentage = totalLeads > 0 ? Math.round((count / totalLeads) * 100) : 0
    return {
      source: src,
      label: LEAD_SOURCE_LABELS[src] || src.charAt(0).toUpperCase() + src.slice(1),
      count,
      percentage,
      color: sourceColors[src] || 'bg-zinc-600'
    }
  }).sort((a, b) => b.count - a.count)

  // ── B. TEMPERATURES ──────────────────────────────────────────
  let hot = 0
  let warm = 0
  let cold = 0

  allLeads.forEach(lead => {
    const temp = lead.lead_temperature || 'cold'
    if (temp === 'hot') hot++
    else if (temp === 'warm') warm++
    else cold++
  })

  const temperatures: TemperatureReport = { hot, warm, cold }

  // ── C. PIPELINE FUNNEL ────────────────────────────────────────
  const funnelStages = [
    { stage: 'new', label: 'New Lead', color: 'bg-blue-500' },
    { stage: 'contacted', label: 'Contacted', color: 'bg-purple-500' },
    { stage: 'interested', label: 'Interested', color: 'bg-cyan-500' },
    { stage: 'site_visit_scheduled', label: 'Visit Sched.', color: 'bg-indigo-500' },
    { stage: 'site_visit_done', label: 'Visit Done', color: 'bg-amber-500' },
    { stage: 'negotiating', label: 'Negotiating', color: 'bg-orange-500' },
    { stage: 'won', label: 'Won (Closed)', color: 'bg-emerald-500' },
  ]

  const stageCounts = allLeads.reduce<Record<string, number>>((acc, lead) => {
    const status = lead.lead_status || 'new'
    acc[status] = (acc[status] ?? 0) + 1
    return acc
  }, {})

  // We want to calculate a standard waterfall conversion funnel:
  // E.g. a lead is considered to have passed "New" if it is New or anything further.
  // Standard portal funnels look at absolute stages first for quick count
  const funnel: FunnelStage[] = funnelStages.map(stage => {
    const count = stageCounts[stage.stage] ?? 0
    const percentage = totalLeads > 0 ? Math.round((count / totalLeads) * 100) : 0
    return {
      stage: stage.stage,
      label: stage.label,
      count,
      percentage,
      color: stage.color
    }
  })

  // ── D. AGENT PERFORMANCE ──────────────────────────────────────
  let profilesQuery = supabase
    .from('profiles')
    .select('id, full_name, avatar_url')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
  profilesQuery = applyBranchScope(profilesQuery, branchContext) as typeof profilesQuery
  const { data: profiles } = await profilesQuery as { data: any[] | null }

  const activeProfiles = profiles ?? []

  const agents: AgentReport[] = activeProfiles.map(agent => {
    const agentLeads = allLeads.filter(l => l.assigned_agent_id === agent.id)
    const total_leads = agentLeads.length
    const won_leads = agentLeads.filter(l => l.lead_status === 'won').length
    const lost_leads = agentLeads.filter(l => ['lost', 'junk'].includes(l.lead_status)).length
    
    const closed = won_leads + lost_leads
    const conversion_rate = closed > 0 ? Math.round((won_leads / closed) * 100) : 0

    return {
      id: agent.id,
      full_name: agent.full_name,
      avatar_url: agent.avatar_url,
      total_leads,
      won_leads,
      lost_leads,
      conversion_rate
    }
  }).sort((a, b) => b.won_leads - a.won_leads)

  // ── E. CALLS ANALYTICS ─────────────────────────────────────────
  let callsQuery = supabase
    .from('calls')
    .select('direction, status, duration')
    .eq('organization_id', organizationId)
  callsQuery = applyBranchScope(callsQuery, branchContext) as typeof callsQuery
  const { data: calls } = await callsQuery as { data: any[] | null }

  const allCalls = calls ?? []
  const total_calls = allCalls.length
  const inbound_calls = allCalls.filter(c => c.direction === 'inbound').length
  const outbound_calls = allCalls.filter(c => c.direction === 'outbound').length
  const completed_calls = allCalls.filter(c => c.status === 'completed').length
  const missed_calls = allCalls.filter(c => ['no-answer', 'missed', 'busy'].includes(c.status)).length
  
  const totalDuration = allCalls.reduce((acc, c) => acc + (c.duration ?? 0), 0)
  const average_duration = completed_calls > 0 ? Math.round(totalDuration / completed_calls) : 0

  const callsReport: CallReport = {
    total_calls,
    inbound_calls,
    outbound_calls,
    completed_calls,
    missed_calls,
    average_duration
  }

  return {
    total_leads: totalLeads,
    sources,
    temperatures,
    funnel,
    agents,
    calls: callsReport
  }
}
