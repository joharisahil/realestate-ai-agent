import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import ReceptionPageClient, { type ReceptionVisitor } from '@/components/reception/reception-page-client'

type SearchParams = Record<string, string | string[] | undefined>

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function dateInIndia(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

function addDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function validDate(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? undefined : value
}

function getRange(filter: string, fromValue?: string, toValue?: string) {
  const today = dateInIndia(new Date())
  let from = today
  let through = today
  if (filter === 'week') {
    const day = new Date(`${today}T00:00:00Z`).getUTCDay()
    from = addDays(today, -(day === 0 ? 6 : day - 1))
  } else if (filter === 'custom') {
    from = validDate(fromValue) || today
    through = validDate(toValue) || from
  }
  return {
    from: new Date(`${from}T00:00:00+05:30`).toISOString(),
    until: new Date(`${addDays(through, 1)}T00:00:00+05:30`).toISOString(),
    fromDate: from,
    toDate: through,
  }
}

function dayKey(value: string | null | undefined) {
  return value ? dateInIndia(new Date(value)) : ''
}

export default async function ReceptionPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase.from('profiles')
    .select('id, organization_id, role_id, full_name')
    .eq('id', user.id)
    .maybeSingle() as { data: { id: string; organization_id: string; role_id: string | null; full_name: string | null } | null }
  if (!profile) redirect('/dashboard')

  const { data: role } = profile.role_id
    ? await supabase.from('roles').select('permissions').eq('id', profile.role_id).maybeSingle() as { data: { permissions: Record<string, boolean> } | null }
    : { data: null }
  if (!role?.permissions?.can_view_reception) redirect('/dashboard')

  const params = await searchParams
  const requestedDateFilter = firstValue(params.date_filter)
  const dateFilter = ['today', 'week', 'custom'].includes(requestedDateFilter || '') ? requestedDateFilter! : 'today'
  const dateFrom = validDate(firstValue(params.date_from))
  const dateTo = validDate(firstValue(params.date_to))
  const range = getRange(dateFilter, dateFrom, dateTo)
  const statusFilter = ['expected', 'visited', 'no_show'].includes(firstValue(params.status) || '') ? firstValue(params.status)! : ''
  const agentFilter = firstValue(params.agent_id) || ''
  const admin = supabase as any

  const [visitorResult, followupResult, agentsResult] = await Promise.all([
    admin.from('visitor_logs').select('*')
      .eq('organization_id', profile.organization_id)
      .order('created_at', { ascending: false }),
    admin.from('followups').select('id, lead_id, assigned_to, due_at, status, type, property_id, notes')
      .eq('organization_id', profile.organization_id)
      .eq('type', 'site_visit').eq('status', 'pending')
      .gte('due_at', range.from).lt('due_at', range.until)
      .order('due_at', { ascending: true }),
    supabase.from('profiles').select('id, full_name')
      .eq('organization_id', profile.organization_id).eq('is_active', true)
      .order('full_name', { ascending: true }),
  ])

  if (visitorResult.error) console.error('Could not load reception visitor logs:', visitorResult.error)
  if (followupResult.error) console.error('Could not load expected site visitors:', followupResult.error)
  const visitorRows = (visitorResult.data ?? []) as Array<Record<string, any>>
  const followups = (followupResult.data ?? []) as Array<Record<string, any>>
  const leadIds = Array.from(new Set([
    ...visitorRows.map(row => row.lead_id),
    ...followups.map(item => item.lead_id),
  ].filter((id): id is string => typeof id === 'string')))
  const leadsResult = leadIds.length
    ? await admin.from('leads').select('id, full_name, phone, assigned_to').eq('organization_id', profile.organization_id).in('id', leadIds)
    : { data: [], error: null }
  if (leadsResult.error) console.error('Could not load visitor lead details:', leadsResult.error)
  const agentIds = Array.from(new Set([
    ...visitorRows.map(row => row.assigned_agent_id ?? row.assigned_to),
    ...followups.map(item => item.assigned_to),
    ...(leadsResult.data ?? []).map((lead: { assigned_to?: string | null }) => lead.assigned_to),
  ].filter((id): id is string => typeof id === 'string')))
  const profilesResult = agentIds.length
    ? await supabase.from('profiles').select('id, full_name, phone').eq('organization_id', profile.organization_id).in('id', agentIds)
    : { data: [], error: null }
  if (profilesResult.error) console.error('Could not load visitor agent names:', profilesResult.error)
  const leadsById = new Map((leadsResult.data ?? []).map((lead: { id: string; full_name: string; phone: string | null; assigned_to?: string | null }) => [lead.id, lead]))
  const profilesById = new Map((profilesResult.data ?? []).map((agent: { id: string; full_name: string; phone?: string | null }) => [agent.id, agent]))

  const visitors: ReceptionVisitor[] = visitorRows.map(row => {
    const leadId = String(row.lead_id || '')
    const lead = leadsById.get(leadId)
    const agentId = String(row.assigned_agent_id || row.assigned_to || lead?.assigned_to || '')
    const agent = profilesById.get(agentId)
    const scheduledAt = row.scheduled_at || row.visit_at || row.due_at || row.check_in_time || row.created_at
    return {
      id: String(row.id),
      leadId,
      followupId: typeof row.followup_id === 'string' ? row.followup_id : null,
      scheduledAt: String(scheduledAt),
      checkInTime: row.check_in_time ? String(row.check_in_time) : null,
      clientName: lead?.full_name || String(row.visitor_name || 'Visitor'),
      phone: lead?.phone || row.phone || null,
      agentId: agentId || null,
      agentName: agent?.full_name || 'Unassigned',
      agentPhone: agent?.phone || null,
      loggedInAgentName: profile.full_name || user.email || 'Current user',
      status: String(row.status || 'expected'),
      isPersisted: true,
    }
  })

  for (const followup of followups) {
    const leadId = String(followup.lead_id)
    const dueAt = String(followup.due_at)
    const alreadyLogged = visitors.some(visitor =>
      (visitor.followupId && visitor.followupId === followup.id) ||
      (visitor.leadId === leadId && dayKey(visitor.scheduledAt) === dayKey(dueAt))
    )
    if (alreadyLogged) continue
    const lead = leadsById.get(leadId)
    const agent = profilesById.get(String(followup.assigned_to || ''))
    visitors.push({
      id: `followup:${followup.id}`,
      leadId,
      followupId: String(followup.id),
      scheduledAt: dueAt,
      checkInTime: null,
      clientName: lead?.full_name || 'Unknown visitor',
      phone: lead?.phone || null,
      agentId: followup.assigned_to || null,
      agentName: agent?.full_name || 'Unassigned',
      agentPhone: agent?.phone || null,
      loggedInAgentName: profile.full_name || user.email || 'Current user',
      status: 'expected',
      isPersisted: false,
    })
  }

  const filteredVisitors = visitors.filter(visitor => {
    const timestamp = new Date(visitor.scheduledAt).getTime()
    const inDateRange = Number.isFinite(timestamp) && timestamp >= new Date(range.from).getTime() && timestamp < new Date(range.until).getTime()
    return inDateRange &&
    (!statusFilter || visitor.status === statusFilter) &&
    (!agentFilter || visitor.agentId === agentFilter)
  }).sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())

  return <ReceptionPageClient
    visitors={filteredVisitors}
    agents={(agentsResult.data ?? []) as Array<{ id: string; full_name: string }>}
    dateFilter={dateFilter}
    dateFrom={range.fromDate}
    dateTo={range.toDate}
    statusFilter={statusFilter}
    agentFilter={agentFilter}
  />
}
