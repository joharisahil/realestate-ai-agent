import { after, NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

function toPlaybackUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const recording = value.trim()

  try {
    const url = new URL(recording, 'https://app.ainvox.com')
    if (url.hostname === 'app.ainvox.com' && url.pathname === '/api/media/file') {
      const path = url.searchParams.get('path')
      return path
        ? `/api/webhooks/ainvox/recording?path=${encodeURIComponent(path.replace(/^\/+/, ''))}`
        : null
    }

    if (/^https?:\/\//i.test(recording)) return url.toString()
  } catch {
    // Ainvox can send a storage path instead of a full URL.
  }

  return `/api/webhooks/ainvox/recording?path=${encodeURIComponent(recording.replace(/^\/+/, ''))}`
}

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get('content-type') || ''
    const payload = contentType.includes('application/json')
      ? await request.json()
      : Object.fromEntries((await request.formData()).entries())

    console.log('Ainvox recording webhook payload:', JSON.stringify(payload))

    const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload
    const phoneNumber = data.phoneNumber || data.phone_number || data.to
    const recordingObject = data.recording && typeof data.recording === 'object' ? data.recording : null
    const recordingUrl = toPlaybackUrl(
      data.signedUrl || data.signed_url || data.recordingUrl || data.recording_url || recordingObject?.url ||
      data.filePath || data.file_path || data.recordingPath || data.recording_path || data.path || recordingObject?.path || data.recording
    )

    if (typeof phoneNumber !== 'string' || !phoneNumber.trim() || !recordingUrl) {
      return NextResponse.json({ error: 'Customer phone number and recording URL/path are required.' }, { status: 400 })
    }

    const admin = createAdminClient()
    const phone = phoneNumber.trim()
    const digitsOnly = phone.replace(/\D/g, '')
    const phoneCandidates = Array.from(new Set([phone, digitsOnly, digitsOnly ? `+${digitsOnly}` : ''].filter(Boolean)))
    const { data: matchingLeads, error: leadLookupError } = await admin
      .from('leads')
      .select('id')
      .in('phone', phoneCandidates)
      .order('created_at', { ascending: false })
      .limit(1) as { data: Array<{ id: string }> | null; error: unknown }

    if (leadLookupError) throw leadLookupError
    const lead = matchingLeads?.[0]
    if (!lead) return NextResponse.json({ error: 'Lead for customer phone number not found.' }, { status: 404 })

    const { data: call, error: callLookupError } = await admin
      .from('calls')
      .select('id, lead_id')
      .eq('lead_id', lead.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle() as { data: { id: string; lead_id: string } | null; error: unknown }

    if (callLookupError) throw callLookupError
    if (!call) return NextResponse.json({ error: 'Call record for lead not found.' }, { status: 404 })

    const { error: callUpdateError } = await admin
      .from('calls')
      .update({ recording_url: recordingUrl } as never)
      .eq('id', call.id)
    if (callUpdateError) throw callUpdateError

    const { data: latestActivities, error: activityLookupError } = await admin
      .from('lead_activities')
      .select('id, metadata')
      .eq('lead_id', lead.id)
      .eq('type', 'call')
      .order('created_at', { ascending: false })
      .limit(1) as { data: Array<{ id: string; metadata: Record<string, unknown> | null }> | null; error: unknown }

    if (activityLookupError) throw activityLookupError
    const activity = latestActivities?.[0]

    if (activity) {
      const metadata = activity.metadata && typeof activity.metadata === 'object' ? activity.metadata : {}
      const { error: activityUpdateError } = await admin
        .from('lead_activities')
        .update({ metadata: { ...metadata, recording_url: recordingUrl } } as never)
        .eq('id', activity.id)
      if (activityUpdateError) throw activityUpdateError
    }

    // Run after the webhook response is sent so the provider is not held open
    // while transcription and analysis complete.
    after(async () => {
      try {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL
        const cronSecret = process.env.CRON_SECRET
        if (!appUrl || !cronSecret) {
          console.error('Failed to trigger AI job: NEXT_PUBLIC_APP_URL or CRON_SECRET is not configured.')
          return
        }

        const response = await fetch(`${appUrl.replace(/\/$/, '')}/api/jobs/process-call`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cronSecret}`,
          },
          body: JSON.stringify({ callId: call.id }),
        })
        if (!response.ok) {
          console.error(`Failed to trigger AI job: process-call returned HTTP ${response.status}.`)
        }
      } catch (triggerError) {
        console.error('Failed to trigger AI job:', triggerError)
      }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Ainvox recording status webhook error:', error)
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 })
  }
}
