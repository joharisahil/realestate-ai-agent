import { redirect } from 'next/navigation'
import { getBranchContext } from '@/modules/branches/context'

export type TeamReportDateRange = { from: string; to: string }
export type TeamReportRow = Record<string, any>
export type TeamReportData = {
  member: TeamReportRow
  range: TeamReportDateRange
  leads: TeamReportRow[]
  calls: TeamReportRow[]
  followups: TeamReportRow[]
  queue: TeamReportRow[]
  shares: TeamReportRow[]
  views: TeamReportRow[]
  activities: TeamReportRow[]
  leadLabels: Record<string, { name: string; phone: string | null }>
  firstResponseMinutes: number | null
  daily: Array<{ date: string; outbound: number; inbound: number; connected: number; failed: number; talkSeconds: number }>
  ai: { averageScore: number | null; signals: string[]; objections: string[]; referrals: number; approved: number; pending: number }
}

function dateRange(preset: string, from?: string, to?: string): TeamReportDateRange {
  const now = new Date()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)
  const addDays = (date: string, count: number) => {
    const value = new Date(`${date}T00:00:00Z`)
    value.setUTCDate(value.getUTCDate() + count)
    return value.toISOString().slice(0, 10)
  }
  let startDate = today
  let endDate = today
  if (preset === '7d') startDate = addDays(today, -6)
  else if (preset === 'month') startDate = `${today.slice(0, 7)}-01`
  else if (preset === 'custom' && from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to) {
    startDate = from
    endDate = to
  } else if (preset !== 'today') startDate = addDays(today, -29)
  return { from: new Date(`${startDate}T00:00:00+05:30`).toISOString(), to: new Date(`${endDate}T23:59:59.999+05:30`).toISOString() }
}

export async function getTeamMemberReport(memberId: string, params: { range?: string; from?: string; to?: string }): Promise<TeamReportData | null> {
  const context = await getBranchContext()
  if (!context) redirect('/login')
  if (!['superadmin', 'admin', 'sales_manager'].includes(context.role.toLowerCase())) return null
  const isSuperadmin = context.role.toLowerCase() === 'superadmin'
  const range = dateRange(params.range || '30d', params.from, params.to)
  const db = context.supabase
  let memberQuery = db.from('profiles').select('id, organization_id, branch_id, full_name, email, phone, role, role_id, is_active, is_available, routing_priority, created_at')
    .eq('id', memberId).eq('organization_id', context.organizationId)
  if (!isSuperadmin) memberQuery = memberQuery.eq('branch_id', context.branchId || '00000000-0000-0000-0000-000000000000')
  const { data: member, error: memberError } = await memberQuery.maybeSingle() as { data: TeamReportRow | null; error: { message: string } | null }
  if (memberError) throw new Error(memberError.message)
  if (!member) return null

  const branchScope = !isSuperadmin ? member.branch_id || '00000000-0000-0000-0000-000000000000' : null
  let leadsQuery = db.from('leads').select('id, full_name, phone, status, priority, source, created_at, last_activity_at, next_follow_up, branch_id')
    .eq('organization_id', context.organizationId).eq('assigned_to', memberId).gte('created_at', range.from).lte('created_at', range.to).order('created_at', { ascending: false }).limit(500)
  let callsQuery = db.from('calls').select('id, lead_id, direction, status, duration, recording_url, created_at, answered_at, ai_insights, ai_approved, referral, agent_id, branch_id')
    .eq('organization_id', context.organizationId).eq('agent_id', memberId).gte('created_at', range.from).lte('created_at', range.to).order('created_at', { ascending: false }).limit(1000)
  let followupsQuery = db.from('followups').select('id, lead_id, type, due_at, status, notes, created_at, assigned_to, branch_id')
    .eq('organization_id', context.organizationId).eq('assigned_to', memberId).gte('created_at', range.from).lte('created_at', range.to).order('due_at', { ascending: false }).limit(1000)
  let assignedLeadScopeQuery = db.from('leads').select('id').eq('organization_id', context.organizationId).eq('assigned_to', memberId).limit(5000)
  if (branchScope) {
    leadsQuery = leadsQuery.eq('branch_id', branchScope)
    callsQuery = callsQuery.eq('branch_id', branchScope)
    followupsQuery = followupsQuery.eq('branch_id', branchScope)
    assignedLeadScopeQuery = assignedLeadScopeQuery.eq('branch_id', branchScope)
  }
  const [branchResult, leadsResult, callsResult, followupsResult, responseEventsResult, assignedLeadScopeResult] = await Promise.all([
    member.branch_id ? db.from('branches').select('name').eq('id', member.branch_id).eq('organization_id', context.organizationId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    leadsQuery,
    callsQuery,
    followupsQuery,
    db.from('lead_activities').select('lead_id, type, created_at')
      .eq('organization_id', context.organizationId).eq('performed_by', memberId).in('type', ['call', 'follow_up_set']).gte('created_at', range.from).lte('created_at', range.to).limit(2000),
    assignedLeadScopeQuery,
  ])
  const errors = [leadsResult.error, callsResult.error, followupsResult.error, responseEventsResult.error, assignedLeadScopeResult.error].filter(Boolean)
  if (errors.length) throw new Error(errors.map(error => error?.message).join('; '))
  const leads = (leadsResult.data || []) as TeamReportRow[]
  const calls = (callsResult.data || []) as TeamReportRow[]
  const followups = (followupsResult.data || []) as TeamReportRow[]
  const responseEvents = (responseEventsResult.data || []) as TeamReportRow[]
  const leadIds = [...new Set([
    ...((assignedLeadScopeResult.data || []) as Array<{ id: string }>).map(lead => lead.id),
    ...leads.map(lead => lead.id as string), ...calls.map(call => call.lead_id as string), ...followups.map(item => item.lead_id as string),
  ])]
  const [queueResult, sharesResult] = leadIds.length ? await Promise.all([
    db.from('call_queue').select('id, lead_id, status, scheduled_at, created_at, assigned_agent_id, dispatch_attempts')
      .eq('organization_id', context.organizationId).eq('assigned_agent_id', memberId).in('lead_id', leadIds).gte('created_at', range.from).lte('created_at', range.to).limit(1000),
    db.from('property_shares').select('id, lead_id, property_id, status, created_at, sent_by')
      .eq('organization_id', context.organizationId).eq('sent_by', memberId).in('lead_id', leadIds).gte('created_at', range.from).lte('created_at', range.to).limit(1000),
  ]) : [{ data: [] as TeamReportRow[], error: null }, { data: [] as TeamReportRow[], error: null }]
  if (queueResult.error || sharesResult.error) throw new Error(queueResult.error?.message || sharesResult.error?.message || 'Could not load report totals.')
  const queue = (queueResult.data || []) as TeamReportRow[]
  const shares = (sharesResult.data || []) as TeamReportRow[]
  const { data: activityRows } = leadIds.length ? await db.from('lead_activities').select('id, lead_id, type, title, created_at, performed_by')
    .eq('organization_id', context.organizationId).eq('performed_by', memberId).in('lead_id', leadIds).gte('created_at', range.from).lte('created_at', range.to).order('created_at', { ascending: false }).limit(25) as { data: TeamReportRow[] | null }
    : { data: [] as TeamReportRow[] }
  const activities = activityRows || []
  const { data: leadRows } = leadIds.length ? await db.from('leads').select('id, full_name, phone, created_at').eq('organization_id', context.organizationId).in('id', leadIds) as { data: TeamReportRow[] | null } : { data: [] as TeamReportRow[] }
  const leadLabels = Object.fromEntries((leadRows || []).map(lead => [lead.id, { name: lead.full_name || 'Client', phone: lead.phone || null }]))
  const { data: views } = leadIds.length ? await db.from('property_views').select('id, lead_id, property_id, viewed_at')
    .eq('organization_id', context.organizationId).in('lead_id', leadIds).gte('viewed_at', range.from).lte('viewed_at', range.to).limit(2000) as { data: TeamReportRow[] | null }
    : { data: [] as TeamReportRow[] }

  const dayMap = new Map<string, TeamReportData['daily'][number]>()
  for (const call of calls) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(call.created_at))
    const item = dayMap.get(date) || { date, outbound: 0, inbound: 0, connected: 0, failed: 0, talkSeconds: 0 }
    if (call.direction === 'outbound') item.outbound++
    else if (call.direction === 'inbound') item.inbound++
    if (call.answered_at) item.connected++
    if (['failed', 'no_answer', 'busy'].includes(String(call.status))) item.failed++
    item.talkSeconds += Number(call.duration || 0)
    dayMap.set(date, item)
  }
  const aiRows = calls.map(call => ({ call, insights: call.ai_insights && typeof call.ai_insights === 'object' ? call.ai_insights as Record<string, any> : {} }))
  const scores = aiRows.map(row => Number(row.insights.lead_score)).filter(Number.isFinite)
  const counts = (values: unknown[]) => {
    const map = new Map<string, number>()
    for (const value of values.flatMap(item => Array.isArray(item) ? item : [item])) if (typeof value === 'string' && value.trim()) map.set(value.trim(), (map.get(value.trim()) || 0) + 1)
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([value, count]) => `${value} (${count})`)
  }
  const leadCreatedAt = new Map((leadRows || []).map(lead => [lead.id as string, Date.parse(String(lead.created_at))]))
  const responseByLead = new Map<string, number>()
  for (const activity of responseEvents) {
    const leadTime = leadCreatedAt.get(String(activity.lead_id))
    const activityTime = Date.parse(String(activity.created_at))
    if (leadTime && activityTime >= leadTime && !responseByLead.has(String(activity.lead_id))) responseByLead.set(String(activity.lead_id), (activityTime - leadTime) / 60_000)
  }
  const responseValues = [...responseByLead.values()]
  return {
    member: { ...member, branch_name: (branchResult.data as { name: string } | null)?.name || null }, range, leads, calls, followups, queue, shares,
    views: views || [], activities, leadLabels,
    firstResponseMinutes: responseValues.length ? Math.round(responseValues.reduce((sum, value) => sum + value, 0) / responseValues.length) : null,
    daily: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    ai: {
      averageScore: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null,
      signals: counts(aiRows.map(row => row.insights.buying_signals || row.insights.intent)),
      objections: counts(aiRows.map(row => row.insights.objections)),
      referrals: calls.filter(call => Boolean(call.referral)).length,
      approved: calls.filter(call => call.ai_approved === true).length,
      pending: calls.filter(call => call.ai_approved !== true && call.ai_insights).length,
    },
  }
}
