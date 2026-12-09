import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

const hangup = () => NextResponse.json({ action: 'hangup' })

async function handleFlowRequest(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const type = searchParams.get('type')
  const leadId = searchParams.get('leadId')
  const agentId = searchParams.get('agentId')

  if (type === 'end') return hangup()
  if (type === 'inbound_bridge') {
    if (!leadId) return hangup()
    const admin = createAdminClient()
    const { data: lead, error } = await admin.from('leads')
      .select('id, organization_id, phone')
      .eq('id', leadId)
      .maybeSingle() as { data: { id: string; organization_id: string; phone: string | null } | null; error: unknown }
    if (error || !lead?.phone) return hangup()

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')
    const callerId = process.env.AINVOX_CALLER_ID?.trim()
    if (!appUrl || !callerId) return hangup()
    const responseJson = {
      action: 'Dial',
      callerId,
      numbers: [lead.phone],
      timeout: 30,
      record: 'true',
      recordStatusUrl: `${appUrl}/api/webhooks/ainvox/recording-status`,
      callStatusUrl: `${appUrl}/api/webhooks/ainvox/status?leg=client`,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end`,
    }
    console.log('Returning Inbound Bridge JSON:', JSON.stringify(responseJson))
    return NextResponse.json(responseJson)
  }
  if (type === 'followup') {
    const followupId = searchParams.get('followupId')
    if (!followupId) return hangup()

    const admin = createAdminClient()
    const { data: followup, error: followupError } = await admin
      .from('followups')
      .select('id, lead_id, assigned_to, notes')
      .eq('id', followupId)
      .eq('type', 'call')
      .maybeSingle() as { data: { id: string; lead_id: string; assigned_to: string | null; notes: string | null } | null; error: unknown }
    if (followupError || !followup?.assigned_to) return hangup()

    const { data: lead } = await admin.from('leads').select('full_name').eq('id', followup.lead_id)
      .maybeSingle() as { data: { full_name: string } | null }
    const { data: agent } = await admin.from('profiles').select('phone').eq('id', followup.assigned_to)
      .maybeSingle() as { data: { phone: string | null } | null }
    const propertyName = followup.notes?.match(/(?:property|listing)\s*:\s*(.+)/i)?.[1]?.trim() ?? null
    // These values will be used by the IVR prompt once audio playback is added.
    void lead?.full_name
    void propertyName
    if (!agent?.phone) return hangup()

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
    const callerId = process.env.AINVOX_CALLER_ID
    if (!callerId) return hangup()
    return NextResponse.json({
      action: 'Dial',
      callerId,
      numbers: [agent.phone],
      timeout: 25,
      record: 'true',
      recordStatusUrl: `${appUrl}/api/webhooks/ainvox/recording-status`,
      callStatusUrl: `${appUrl}/api/webhooks/ainvox/status?leg=agent`,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end`,
    })
  }

  if (!leadId || (type !== 'agent' && type !== 'bridge')) {
    return NextResponse.json({ action: 'hangup' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data: lead, error } = await admin
    .from('leads')
    .select('id, phone, organization_id, assigned_to')
    .eq('id', leadId)
    .maybeSingle() as { data: { id: string; phone: string; organization_id: string; assigned_to: string | null } | null; error: unknown }

  if (error || !lead) return hangup()

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
  const callerId = process.env.AINVOX_CALLER_ID
  if (!callerId) return hangup()
  const recordStatusUrl = `${appUrl}/api/webhooks/ainvox/recording-status`
  const callStatusUrl = `${appUrl}/api/webhooks/ainvox/status`

  if (type === 'agent') {
    const targetAgentId = agentId || lead.assigned_to
    if (!targetAgentId) return hangup()
    const { data: agent } = await admin
      .from('profiles')
      .select('phone')
      .eq('id', targetAgentId)
      .eq('organization_id', lead.organization_id)
      .eq('is_active', true)
      .maybeSingle() as { data: { phone: string | null } | null }

    if (!agent?.phone) return hangup()
    return NextResponse.json({
      action: 'Dial',
      callerId,
      numbers: [agent.phone],
      timeout: 25,
      record: 'true',
      recordStatusUrl,
      callStatusUrl: `${callStatusUrl}?leg=agent`,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=bridge&leadId=${encodeURIComponent(lead.id)}`,
    })
  }

  if (!lead.phone) return hangup()
  return NextResponse.json({
    action: 'Dial',
    callerId,
    numbers: [lead.phone],
    timeout: 25,
    record: 'true',
    recordStatusUrl,
    callStatusUrl: `${callStatusUrl}?leg=client`,
    flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end`,
  })
}

export async function POST(request: NextRequest) {
  try {
    return await handleFlowRequest(request)
  } catch (error) {
    console.error('WEBHOOK CRASH:', error)
    return NextResponse.json({ error: 'Internal Error' }, { status: 200 })
  }
}
