import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

const STATUS_MAP: Record<string, string> = {
  queued: 'queued',
  initiated: 'initiated',
  ringing: 'ringing',
  answered: 'answered',
  'in-progress': 'answered',
  'in_progress': 'answered',
  completed: 'completed',
  busy: 'busy',
  'no-answer': 'no-answer',
  no_answer: 'no-answer',
  failed: 'failed',
  canceled: 'canceled',
  cancelled: 'canceled',
}

function getPlaybackUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const recording = value.trim()

  try {
    const url = new URL(recording, 'https://app.ainvox.com')
    if (url.hostname === 'app.ainvox.com' && url.pathname === '/api/media/file') {
      const path = url.searchParams.get('path')
      if (!path) return null
      return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(path.replace(/^\/+/, ''))}`
    }
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      // Relative Ainvox media paths require auth and should go through our proxy.
      if (url.origin === 'https://app.ainvox.com' && !/^https?:\/\//i.test(recording)) {
        return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(recording.replace(/^\/+/, ''))}`
      }
      return url.toString()
    }
  } catch {
    return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(recording.replace(/^\/+/, ''))}`
  }

  return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(recording.replace(/^\/+/, ''))}`
}

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get('content-type') || ''
    const payload = contentType.includes('application/json')
      ? await request.json()
      : Object.fromEntries((await request.formData()).entries())
    const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload
    const uuid = data.uuid || data.callUuid || data.call_uuid
    const rawStatus = String(data.status || data.callStatus || data.call_status || '').toLowerCase()
    const status = STATUS_MAP[rawStatus]

    if (!uuid || !status) {
      return NextResponse.json({ error: 'A call uuid and supported status are required.' }, { status: 400 })
    }

    const admin = createAdminClient()
    const { data: callLog } = await admin
      .from('calls')
      .select('id, lead_id, organization_id, agent_id, status, duration, recording_url')
      .eq('ainvox_uuid', String(uuid))
      .maybeSingle() as { data: { id: string; lead_id: string; organization_id: string; agent_id: string | null; status: string; duration: number | null; recording_url: string | null } | null }

    if (!callLog) return NextResponse.json({ error: 'Call log not found.' }, { status: 404 })

    const durationValue = data.duration ?? data.callDuration ?? data.call_duration
    const parsedDuration = durationValue == null ? null : Number.parseInt(String(durationValue), 10)
    const incomingRecordingUrl = getPlaybackUrl(data.recordingUrl || data.recording_url || data.recordingPath || data.recording_path || data.recording)
    const recordingUrl = incomingRecordingUrl || callLog.recording_url
    const duration = parsedDuration !== null && Number.isFinite(parsedDuration) ? parsedDuration : callLog.duration
    const effectiveStatus = callLog.status === 'completed' && status !== 'completed' ? 'completed' : status
    const update: Record<string, unknown> = { status: effectiveStatus }
    if (parsedDuration !== null && Number.isFinite(parsedDuration)) update.duration = parsedDuration
    if (incomingRecordingUrl) update.recording_url = incomingRecordingUrl

    const { error: updateError } = await admin.from('calls').update(update as never).eq('id', callLog.id)
    if (updateError) throw updateError

    if (effectiveStatus === 'completed') {
      const { data: existingActivity } = await admin
        .from('lead_activities')
        .select('id')
        .eq('lead_id', callLog.lead_id)
        .eq('type', 'call')
        .eq('title', 'Outbound Call Completed')
        .eq('metadata->>call_id', callLog.id)
        .maybeSingle() as { data: { id: string } | null }

      const activity = {
        lead_id: callLog.lead_id,
        organization_id: callLog.organization_id,
        performed_by: callLog.agent_id,
        type: 'call',
        title: 'Outbound Call Completed',
        body: `Call duration: ${duration || 0} seconds`,
        metadata: { call_id: callLog.id, ainvox_uuid: uuid, duration, recording_url: recordingUrl || null },
      }

      const activityResult = existingActivity
        ? await admin.from('lead_activities').update(activity as never).eq('id', existingActivity.id)
        : await admin.from('lead_activities').insert(activity as never)
      if (activityResult.error) throw activityResult.error
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Ainvox status webhook error:', error)
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 })
  }
}
