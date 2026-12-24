import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { analyzeCallTranscript } from '@/services/ai/analysis.service'
import { transcribeRecording } from '@/services/ai/transcription.service'
import { createFollowupSuggestionHash } from '@/services/ai/followup-suggestion.service'
import {
  checkLifecycleTriggerForLead,
  ensureInitialLifecycle,
  startNewLifecycleForLead,
} from '@/services/lead-lifecycle.service'

export const maxDuration = 300

function normalizePhoneForComparison(phone: string) {
  return phone.replace(/\D/g, '')
}

export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    return NextResponse.json({ error: 'Call processing is not configured.' }, { status: 503 })
  }
  if (request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }
  const callId = (body as { callId?: unknown } | null)?.callId
  if (typeof callId !== 'string' || !callId.trim() || callId.length > 100) {
    return NextResponse.json({ error: 'A valid callId is required.' }, { status: 400 })
  }

  try {
    const admin = createAdminClient()
    const { data: call, error: lookupError } = await admin
      .from('calls')
      .select('id, lead_id, organization_id, agent_id, recording_url, lifecycle_id')
      .eq('id', callId.trim())
      .maybeSingle() as { data: { id: string; lead_id: string; organization_id: string; agent_id: string | null; recording_url: string | null; lifecycle_id: string | null } | null; error: unknown }

    if (lookupError) throw lookupError
    if (!call) return NextResponse.json({ error: 'Call not found.' }, { status: 404 })
    if (!call.recording_url) return NextResponse.json({ error: 'Call has no recording URL.' }, { status: 409 })

    let lifecycleId: string | null = call.lifecycle_id
    try {
      const { data: leadForLifecycle, error: lifecycleLeadError } = await admin.from('leads')
        .select('id, organization_id, status, lifecycle_id, assigned_to')
        .eq('id', call.lead_id).eq('organization_id', call.organization_id).maybeSingle() as {
          data: { id: string; organization_id: string; status: string; lifecycle_id: string | null; assigned_to: string | null } | null
          error: unknown
        }
      if (lifecycleLeadError) throw lifecycleLeadError
      if (!leadForLifecycle) throw new Error('Call lead was not found for lifecycle processing.')

      lifecycleId = leadForLifecycle.lifecycle_id || await ensureInitialLifecycle(
        call.lead_id, call.organization_id, call.agent_id
      )
      // Ingestion may already have opened a cycle. Only evaluate the re-engagement
      // trigger when this call is not yet tagged with the lead's active cycle.
      if (call.lifecycle_id !== lifecycleId) {
        const trigger = await checkLifecycleTriggerForLead(call.lead_id)
        if (trigger.shouldStartNew) {
          lifecycleId = await startNewLifecycleForLead(call.lead_id, trigger.reason, call.agent_id || leadForLifecycle.assigned_to)
        }
        const { error: lifecycleTagError } = await admin.from('calls').update({ lifecycle_id: lifecycleId } as never)
          .eq('id', call.id)
        if (lifecycleTagError) throw lifecycleTagError
      }
    } catch (lifecycleError) {
      console.error('Could not apply lifecycle transition to call; continuing AI processing:', lifecycleError)
    }

    let transcript: string
    let analysis: Awaited<ReturnType<typeof analyzeCallTranscript>>
    try {
      transcript = await transcribeRecording(call.recording_url, call.id)
      analysis = await analyzeCallTranscript(transcript)
    } catch (processingError) {
      console.error('Call transcription or AI analysis failed:', processingError)

      const { error: failedCallUpdateError } = await admin.from('calls')
        .update({ ai_insights: { error: 'Transcription failed. Please retry.' } } as never)
        .eq('id', call.id)
      if (failedCallUpdateError) {
        console.error('Could not save AI processing failure to call:', failedCallUpdateError)
      }

      const reason = processingError instanceof Error ? processingError.message : 'Unknown AI processing error.'
      const { error: failedActivityError } = await admin.from('lead_activities').insert({
        lead_id: call.lead_id,
        organization_id: call.organization_id,
        lifecycle_id: lifecycleId,
        performed_by: call.agent_id,
        type: 'note',
        title: 'AI analysis failed. Please retry manually.',
        body: reason,
        metadata: { call_id: call.id, ai_processing_failed: true },
      } as never)
      if (failedActivityError) {
        console.error('Could not log AI processing failure to lead timeline:', failedActivityError)
      }

      return NextResponse.json({ success: false, error: 'Transcription failed. Please retry.' }, { status: 200 })
    }

    if (analysis.referral?.phone) {
      const { data: originalLead, error: originalLeadError } = await admin.from('leads')
        .select('id, phone')
        .eq('id', call.lead_id)
        .eq('organization_id', call.organization_id)
        .maybeSingle() as { data: { id: string; phone: string } | null; error: unknown }
      if (originalLeadError) throw originalLeadError

      if (originalLead && normalizePhoneForComparison(analysis.referral.phone) === normalizePhoneForComparison(originalLead.phone)) {
        const noteTitle = 'AI detected a referral phone matching the current customer'
        const { data: existingNote, error: noteLookupError } = await admin.from('lead_activities')
          .select('id')
          .eq('lead_id', originalLead.id)
          .eq('organization_id', call.organization_id)
          .eq('title', noteTitle)
          .eq('metadata->>call_id', call.id)
          .maybeSingle() as { data: { id: string } | null; error: unknown }
        if (noteLookupError) throw noteLookupError
        if (!existingNote) {
          const referralName = analysis.referral.name || 'Unknown'
          const { error: noteError } = await admin.from('lead_activities').insert({
            lead_id: originalLead.id,
            organization_id: call.organization_id,
            lifecycle_id: lifecycleId,
            performed_by: call.agent_id,
            type: 'note',
            title: noteTitle,
            body: `AI detected a referral (Name: ${referralName}), but the phone number provided was the same as the current customer. Agent must collect the correct number.`,
            metadata: { call_id: call.id, referral_name: referralName, duplicate_phone: true },
          } as never)
          if (noteError) throw noteError
        }
      }
    }

    const { error: updateError } = await admin
      .from('calls')
      .update({ transcript, ai_insights: analysis, referral: analysis.referral, lifecycle_id: lifecycleId } as never)
      .eq('id', call.id)
    if (updateError) throw updateError

    try {
      const { data: pendingFollowups, error: followupsError } = await (admin as any).from('followups')
        .select('id, notes, due_at, ai_suggestion_hash')
        .eq('lead_id', call.lead_id)
        .eq('organization_id', call.organization_id)
        .eq('status', 'pending')
      if (followupsError) throw followupsError

      for (const followup of pendingFollowups ?? []) {
        const suggestionHash = createFollowupSuggestionHash(followup.notes, followup.due_at, analysis.summary)
        if (suggestionHash === followup.ai_suggestion_hash) continue

        try {
          const suggestionResponse = await fetch(`${new URL(request.url).origin}/api/ai/suggest-followup-action`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cronSecret}`,
            },
            body: JSON.stringify({
              followupId: followup.id,
              lastCallId: call.id,
              organizationId: call.organization_id,
            }),
            signal: AbortSignal.timeout(25_000),
            cache: 'no-store',
          })
          if (!suggestionResponse.ok) {
            console.error('Could not cache follow-up AI suggestion:', followup.id, await suggestionResponse.text())
          }
        } catch (suggestionError) {
          console.error('Could not request follow-up AI suggestion:', followup.id, suggestionError)
        }
      }
    } catch (followupSuggestionError) {
      // Suggestion caching is secondary to the completed call analysis.
      console.error('Could not update pending follow-up AI suggestions:', followupSuggestionError)
    }

    const { error: activityError } = await admin
      .from('lead_activities')
      .insert({
        lead_id: call.lead_id,
        organization_id: call.organization_id,
        lifecycle_id: lifecycleId,
        performed_by: call.agent_id,
        type: 'note',
        title: 'AI Analysis Complete',
        body: analysis.summary,
        metadata: { call_id: call.id, lead_score: analysis.lead_score, intent: analysis.intent },
      } as never)
    if (activityError) {
      console.error('AI call activity insert failed:', activityError)
      return NextResponse.json({ error: 'Analysis saved, but the timeline activity could not be created.' }, { status: 500 })
    }

    return NextResponse.json({ success: true, callId: call.id, analysis })
  } catch (error) {
    console.error('Call AI processing failed:', error)
    const message = error instanceof Error ? error.message : 'Call processing failed.'
    return NextResponse.json({ success: false, error: message }, { status: 200 })
  }
}
