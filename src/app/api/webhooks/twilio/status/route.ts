import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

// Map Twilio statuses to our database CHECK constraints
const STATUS_MAP: Record<string, string> = {
  queued: 'queued',
  initiated: 'initiated',
  ringing: 'ringing',
  'in-progress': 'answered',
  completed: 'completed',
  busy: 'busy',
  'no-answer': 'no-answer',
  failed: 'failed',
  canceled: 'canceled',
}

// ─── POST HANDLER: TWILIO CALL STATUS CALLBACKS ─────────────────────────────
export async function POST(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const callId = searchParams.get('call_id')

    if (!callId) {
      return NextResponse.json({ error: 'Missing call_id parameter' }, { status: 400 })
    }

    // Parse URL encoded Twilio Form
    const formData = await request.formData()
    const twilioStatus = formData.get('CallStatus') as string
    const twilioDuration = formData.get('CallDuration') as string
    const recordingUrl = formData.get('RecordingUrl') as string

    console.log(`📞 Twilio Status Callback: Call ${callId}, Status: ${twilioStatus}, Duration: ${twilioDuration}`)

    const admin = createAdminClient()

    // 1. Map to DB Status
    const dbStatus = STATUS_MAP[twilioStatus] || 'initiated'
    const duration = twilioDuration ? parseInt(twilioDuration, 10) : null

    // 2. Fetch call metadata to get lead details
    const { data: callLog } = await admin
      .from('calls')
      .select('lead_id, organization_id, status')
      .eq('id', callId)
      .single() as { data: { lead_id: string; organization_id: string; status: string } | null }

    if (!callLog) {
      return NextResponse.json({ error: 'Call log not found' }, { status: 404 })
    }

    // 3. Update Call Log
    const updatePayload: Record<string, any> = {
      status: dbStatus,
    }
    if (duration !== null) updatePayload.duration = duration
    if (recordingUrl) updatePayload.recording_url = recordingUrl

    await admin
      .from('calls')
      .update(updatePayload as never)
      .eq('id', callId)

    // 4. Log completed call outcomes to the lead activity timeline
    if (twilioStatus === 'completed' && callLog.status !== 'completed') {
      await admin.from('lead_activities').insert({
        lead_id: callLog.lead_id,
        organization_id: callLog.organization_id,
        performed_by: null,
        type: 'call',
        title: 'Call Bridge Completed',
        body: `Call duration: ${duration || 0} seconds.${
          recordingUrl ? `\nRecording: ${recordingUrl}` : ''
        }`,
        metadata: { call_id: callId, duration, recording_url: recordingUrl },
      } as never)
    }

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Fatal Twilio Status Webhook error:', error)
    return NextResponse.json({ error: 'Internal server error', details: error.message }, { status: 500 })
  }
}

// Support GET requests as fallback
export async function GET(request: NextRequest) {
  return POST(request)
}
