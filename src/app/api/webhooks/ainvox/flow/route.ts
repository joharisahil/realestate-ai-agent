import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

const hangup = () => NextResponse.json({ action: 'hangup' })

export async function POST(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const type = searchParams.get('type')
  const leadId = searchParams.get('leadId')

  if (type === 'end') return hangup()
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
    if (!lead.assigned_to) return hangup()
    const { data: agent } = await admin
      .from('profiles')
      .select('phone')
      .eq('id', lead.assigned_to)
      .maybeSingle() as { data: { phone: string | null } | null }

    if (!agent?.phone) return hangup()
    return NextResponse.json({
      action: 'Dial',
      callerId,
      numbers: [agent.phone],
      timeout: 30,
      record: 'true',
      recordStatusUrl,
      callStatusUrl,
      flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=bridge&leadId=${encodeURIComponent(lead.id)}`,
    })
  }

  if (!lead.phone) return hangup()
  return NextResponse.json({
    action: 'Dial',
    callerId,
    numbers: [lead.phone],
    timeout: 30,
    record: 'true',
    recordStatusUrl,
    callStatusUrl,
    flowUrl: `${appUrl}/api/webhooks/ainvox/flow?type=end`,
  })
}
