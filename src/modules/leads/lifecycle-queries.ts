import { createClient } from '@/lib/supabase/server'

export interface LifecycleSummary {
  id: string
  lead_id: string
  organization_id: string
  lifecycle_number: number
  status: string
  created_at: string
  end_date: string | null
  started_by: string | null
  agent?: { id: string; full_name: string | null } | null
  calls_count?: number
  followups_count?: number
  property_shares_count?: number
}

export interface LifecycleCallSection {
  call: Record<string, any> & { agent?: { id: string; full_name: string | null } | null }
  activitiesAfter: Array<Record<string, any>>
  propertiesShared: Array<Record<string, any> & { property?: Record<string, any> | null }>
  propertyViews: Array<Record<string, any>>
  followupsCreated: Array<Record<string, any>>
}

export interface LifecycleTimelineActivity {
  id: string
  type: string
  title: string
  body: string | null
  created_at: string
  agent_name: string | null
}

async function withSummary(lifecycle: Record<string, unknown> | null): Promise<LifecycleSummary | null> {
  if (!lifecycle) return null
  const supabase: any = await createClient()
  const lifecycleId = String(lifecycle.id)
  const [agentResult, calls, followups, shares] = await Promise.all([
    lifecycle.started_by
      ? supabase.from('profiles').select('id, full_name').eq('id', String(lifecycle.started_by)).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from('calls').select('id', { count: 'exact', head: true }).eq('lifecycle_id', lifecycleId),
    supabase.from('followups').select('id', { count: 'exact', head: true }).eq('lifecycle_id', lifecycleId),
    supabase.from('property_shares').select('id', { count: 'exact', head: true }).eq('lifecycle_id', lifecycleId),
  ])
  for (const result of [agentResult, calls, followups, shares]) if (result.error) throw result.error
  return {
    ...(lifecycle as unknown as LifecycleSummary),
    agent: agentResult.data as LifecycleSummary['agent'],
    calls_count: calls.count ?? 0,
    followups_count: followups.count ?? 0,
    property_shares_count: shares.count ?? 0,
  }
}

export async function getLatestLifecycle(leadId: string): Promise<LifecycleSummary | null> {
  const supabase: any = await createClient()
  const { data, error } = await supabase.from('lead_lifecycles')
    .select('*')
    .eq('lead_id', leadId)
    .order('lifecycle_number', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return withSummary(data as Record<string, unknown> | null)
}

export async function getActiveLifecycle(leadId: string): Promise<LifecycleSummary | null> {
  const supabase: any = await createClient()
  const { data, error } = await supabase.from('lead_lifecycles')
    .select('*')
    .eq('lead_id', leadId)
    .eq('status', 'active')
    .order('lifecycle_number', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return withSummary(data as Record<string, unknown> | null)
}

export async function getLifecycleById(lifecycleId: string) {
  const supabase: any = await createClient()
  const { data: lifecycle, error } = await supabase.from('lead_lifecycles')
    .select('*')
    .eq('id', lifecycleId)
    .maybeSingle()
  if (error) throw error
  if (!lifecycle) return null

  const [calls, activities, followups, propertyShares] = await Promise.all([
    supabase.from('calls').select('*').eq('lifecycle_id', lifecycleId).order('created_at', { ascending: false }),
    supabase.from('lead_activities').select('*').eq('lifecycle_id', lifecycleId).order('created_at', { ascending: false }),
    supabase.from('followups').select('*').eq('lifecycle_id', lifecycleId).order('due_at', { ascending: false }),
    supabase.from('property_shares').select('*').eq('lifecycle_id', lifecycleId).order('created_at', { ascending: false }),
  ])
  for (const result of [calls, activities, followups, propertyShares]) {
    if (result.error) throw result.error
  }
  const agentResult = lifecycle.started_by
    ? await supabase.from('profiles').select('id, full_name').eq('id', String(lifecycle.started_by)).maybeSingle()
    : { data: null, error: null }
  if (agentResult.error) throw agentResult.error
  return {
    ...(lifecycle as LifecycleSummary),
    agent: agentResult.data as LifecycleSummary['agent'],
    calls: calls.data ?? [],
    activities: activities.data ?? [],
    followups: followups.data ?? [],
    property_shares: propertyShares.data ?? [],
    calls_count: calls.data?.length ?? 0,
    followups_count: followups.data?.length ?? 0,
    property_shares_count: propertyShares.data?.length ?? 0,
  }
}

/** Fetches one lifecycle and groups its child activity into call-to-call time windows. */
export async function getLifecycleWithCallSections(lifecycleId: string) {
  const supabase: any = await createClient()
  const { data: lifecycle, error: lifecycleError } = await supabase.from('lead_lifecycles')
    .select('*')
    .eq('id', lifecycleId)
    .maybeSingle()
  if (lifecycleError) throw lifecycleError
  if (!lifecycle) return null

  const [callsResult, activitiesResult, sharesResult, viewsResult, followupsResult] = await Promise.all([
    supabase.from('calls').select('*').eq('lifecycle_id', lifecycleId).order('created_at', { ascending: true }),
    supabase.from('lead_activities').select('*, profiles:performed_by ( id, full_name, avatar_url )').eq('lifecycle_id', lifecycleId).order('created_at', { ascending: true }),
    supabase.from('property_shares').select('*').eq('lifecycle_id', lifecycleId).order('created_at', { ascending: true }),
    supabase.from('property_views').select('*').eq('lifecycle_id', lifecycleId).order('viewed_at', { ascending: true }),
    supabase.from('followups').select('*').eq('lifecycle_id', lifecycleId).order('created_at', { ascending: true }),
  ])
  for (const result of [callsResult, activitiesResult, sharesResult, viewsResult, followupsResult]) {
    if (result.error) throw result.error
  }

  const calls = (callsResult.data ?? []) as Array<Record<string, any>>
  const activities = (activitiesResult.data ?? []) as Array<Record<string, any>>
  const shares = (sharesResult.data ?? []) as Array<Record<string, any>>
  const views = (viewsResult.data ?? []) as Array<Record<string, any>>
  const followups = (followupsResult.data ?? []) as Array<Record<string, any>>
  const agentIds = Array.from(new Set([
    ...calls.map(call => call.agent_id),
    ...followups.map(followup => followup.assigned_to),
    ...shares.map(share => share.sent_by),
  ].filter(Boolean))) as string[]
  const propertyIds = Array.from(new Set(shares.map(share => share.property_id).filter(Boolean))) as string[]

  const [agentsResult, propertiesResult, lifecycleAgentResult] = await Promise.all([
    agentIds.length ? supabase.from('profiles').select('id, full_name').eq('organization_id', lifecycle.organization_id).in('id', agentIds) : Promise.resolve({ data: [], error: null }),
    propertyIds.length ? supabase.from('properties').select('id, title, location, address, price').eq('organization_id', lifecycle.organization_id).in('id', propertyIds) : Promise.resolve({ data: [], error: null }),
    lifecycle.started_by ? supabase.from('profiles').select('id, full_name').eq('id', lifecycle.started_by).eq('organization_id', lifecycle.organization_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  for (const result of [agentsResult, propertiesResult, lifecycleAgentResult]) if (result.error) throw result.error
  const agentsById = new Map((agentsResult.data ?? []).map((agent: { id: string; full_name: string | null }) => [agent.id, agent]))
  const propertiesById = new Map((propertiesResult.data ?? []).map((property: Record<string, any>) => [property.id, property]))

  const sections: LifecycleCallSection[] = calls.map((call, index) => {
    const startAt = new Date(call.created_at).getTime()
    const nextCallAt = calls[index + 1]?.created_at ? new Date(calls[index + 1].created_at).getTime() : Number.POSITIVE_INFINITY
    const isInWindow = (value: unknown) => {
      const time = typeof value === 'string' ? new Date(value).getTime() : Number.NaN
      return Number.isFinite(time) && time > startAt && time < nextCallAt
    }
    const activitiesAfter = activities.filter(activity => isInWindow(activity.created_at))
    const propertiesShared = shares.filter(share => isInWindow(share.created_at)).map(share => ({
      ...share,
      property: propertiesById.get(share.property_id) ?? null,
    }))
    const sharedPropertyIds = new Set(propertiesShared.map(share => share.property_id))
    const propertyViews = views.filter(view => isInWindow(view.viewed_at) && sharedPropertyIds.has(view.property_id))
    const followupsCreated = followups.filter(followup => isInWindow(followup.created_at))
    return {
      call: { ...call, agent: agentsById.get(call.agent_id) ?? null },
      activitiesAfter,
      propertiesShared,
      propertyViews,
      followupsCreated,
    }
  })

  const timelineActivities: LifecycleTimelineActivity[] = activities
    .filter(activity => activity.metadata?.property_view !== true)
    .map(activity => {
      const relatedCall = calls.find(call => call.id === activity.metadata?.call_id)
      const relatedFollowup = followups.find(followup => activity.type === 'follow_up_set' && Math.abs(new Date(activity.created_at).getTime() - new Date(followup.created_at).getTime()) < 5000)
      const relatedShare = shares.find(share => activity.type === 'whatsapp' && Math.abs(new Date(activity.created_at).getTime() - new Date(share.created_at).getTime()) < 5000)
      return {
        id: String(activity.id),
        type: String(activity.type || 'note'),
        title: String(activity.title || activity.type || 'Activity'),
        body: activity.body == null ? null : String(activity.body),
        created_at: String(activity.created_at),
        agent_name: activity.profiles?.full_name
          ?? agentsById.get(relatedCall?.agent_id)?.full_name
          ?? agentsById.get(relatedFollowup?.assigned_to)?.full_name
          ?? agentsById.get(relatedShare?.sent_by)?.full_name
          ?? null,
      }
    })

  for (const view of views) {
    const property = propertiesById.get(view.property_id)
    timelineActivities.push({
      id: `property-view-${view.id}`,
      type: 'property_view',
      title: `Property viewed by client: ${property?.title ?? 'Property listing'}`,
      body: 'The client opened the trackable property page.',
      created_at: String(view.viewed_at),
      agent_name: null,
    })
  }

  for (const call of calls) {
    if (activities.some(activity => activity.metadata?.call_id === call.id)) continue
    timelineActivities.push({
      id: `call-${call.id}`,
      type: 'call',
      title: `${call.direction === 'inbound' ? 'Inbound' : 'Outbound'} call${call.status ? ` · ${call.status}` : ''}`,
      body: call.duration == null ? null : `Duration: ${call.duration} seconds.`,
      created_at: String(call.created_at),
      agent_name: agentsById.get(call.agent_id)?.full_name ?? null,
    })
  }

  for (const followup of followups) {
    if (activities.some(activity => activity.type === 'follow_up_set' && Math.abs(new Date(activity.created_at).getTime() - new Date(followup.created_at).getTime()) < 5000)) continue
    timelineActivities.push({
      id: `followup-${followup.id}`,
      type: 'follow_up_set',
      title: `Follow-up scheduled (${String(followup.type).replaceAll('_', ' ')})`,
      body: `Due ${new Date(followup.due_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}${followup.notes ? ` · ${followup.notes}` : ''}`,
      created_at: String(followup.created_at),
      agent_name: agentsById.get(followup.assigned_to)?.full_name ?? null,
    })
  }

  for (const share of shares) {
    const property = propertiesById.get(share.property_id)
    const title = `Shared ${property?.title ?? 'property'} via WhatsApp`
    if (activities.some(activity => activity.type === 'whatsapp' && activity.title === title && Math.abs(new Date(activity.created_at).getTime() - new Date(share.created_at).getTime()) < 5000)) continue
    timelineActivities.push({
      id: `share-${share.id}`,
      type: 'whatsapp',
      title,
      body: `Delivery status: ${share.status || 'sent'}.`,
      created_at: String(share.created_at),
      agent_name: agentsById.get(share.sent_by)?.full_name ?? null,
    })
  }

  for (const call of calls) {
    if (!call.referral) continue
    timelineActivities.push({
      id: `referral-${call.id}`,
      type: 'referral',
      title: 'AI detected a referral',
      body: call.referral.name ? `Referred person: ${call.referral.name}${call.referral.relation ? ` (${call.referral.relation})` : ''}.` : 'A potential referral was mentioned during the call.',
      created_at: String(call.created_at),
      agent_name: agentsById.get(call.agent_id)?.full_name ?? null,
    })
  }
  timelineActivities.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  return {
    lifecycle: {
      ...(lifecycle as LifecycleSummary),
      agent: lifecycleAgentResult.data as LifecycleSummary['agent'],
      calls_count: calls.length,
      followups_count: followups.length,
      property_shares_count: shares.length,
    },
    calls: sections,
    activities: timelineActivities,
  }
}

export async function getPreviousLifecycle(leadId: string, currentLifecycleNumber: number): Promise<LifecycleSummary | null> {
  const supabase: any = await createClient()
  const { data, error } = await supabase.from('lead_lifecycles')
    .select('*')
    .eq('lead_id', leadId)
    .lt('lifecycle_number', currentLifecycleNumber)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return withSummary(data as Record<string, unknown> | null)
}
