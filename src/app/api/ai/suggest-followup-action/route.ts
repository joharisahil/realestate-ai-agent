import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createFollowupSuggestionHash, generateFollowupSuggestion } from '@/services/ai/followup-suggestion.service'

const RequestSchema = z.object({
  followupId: z.string().uuid(),
  lastCallId: z.string().uuid(),
  organizationId: z.string().uuid().optional(),
  force: z.boolean().default(false),
})

export async function POST(request: Request) {
  try {
    const parsedBody = RequestSchema.safeParse(await request.json())
    if (!parsedBody.success) return NextResponse.json({ error: 'Invalid suggestion request.' }, { status: 400 })

    const cronSecret = process.env.CRON_SECRET
    const isCronRequest = Boolean(cronSecret && request.headers.get('authorization') === `Bearer ${cronSecret}`)
    let organizationId = parsedBody.data.organizationId
    if (!isCronRequest) {
      const supabase = await createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 })
      const { data: profile } = await supabase.from('profiles')
        .select('organization_id').eq('id', user.id).maybeSingle() as { data: { organization_id: string } | null }
      if (!profile) return NextResponse.json({ error: 'User profile not found.' }, { status: 403 })
      organizationId = profile.organization_id
      if (parsedBody.data.organizationId && parsedBody.data.organizationId !== organizationId) {
        return NextResponse.json({ error: 'Not authorized for this organization.' }, { status: 403 })
      }
    }
    if (!organizationId) return NextResponse.json({ error: 'Organization is required.' }, { status: 400 })

    const admin = createAdminClient() as any
    const [{ data: followup, error: followupError }, { data: call, error: callError }] = await Promise.all([
      admin.from('followups')
        .select('id, lead_id, organization_id, type, notes, due_at, status, ai_suggested_action, ai_suggestion_reason, ai_suggestion_hash, ai_suggestion_computed_at')
        .eq('id', parsedBody.data.followupId).eq('organization_id', organizationId).eq('status', 'pending').maybeSingle(),
      admin.from('calls')
        .select('id, lead_id, organization_id, ai_insights')
        .eq('id', parsedBody.data.lastCallId).eq('organization_id', organizationId).maybeSingle(),
    ]) as [
      { data: { id: string; lead_id: string; organization_id: string; type: string; notes: string | null; due_at: string; status: string; ai_suggested_action: string | null; ai_suggestion_reason: string | null; ai_suggestion_hash: string | null; ai_suggestion_computed_at: string | null } | null; error: unknown },
      { data: { id: string; lead_id: string; organization_id: string; ai_insights: unknown } | null; error: unknown },
    ]
    if (followupError) throw followupError
    if (callError) throw callError
    if (!followup) return NextResponse.json({ error: 'Pending follow-up not found.' }, { status: 404 })
    if (!call || call.lead_id !== followup.lead_id) return NextResponse.json({ error: 'Call not found for this follow-up.' }, { status: 404 })

    const insights = call.ai_insights && typeof call.ai_insights === 'object'
      ? call.ai_insights as Record<string, unknown>
      : {}
    const summary = typeof insights.summary === 'string' ? insights.summary : ''
    const suggestionHash = createFollowupSuggestionHash(followup.notes, followup.due_at, summary)

    if (!parsedBody.data.force && followup.ai_suggestion_hash === suggestionHash && followup.ai_suggested_action && followup.ai_suggestion_reason) {
      return NextResponse.json({
        action: followup.ai_suggested_action,
        reason: followup.ai_suggestion_reason,
        hash: suggestionHash,
        computedAt: followup.ai_suggestion_computed_at,
      })
    }

    const suggestion = await generateFollowupSuggestion({
      type: followup.type,
      notes: followup.notes,
      dueAt: followup.due_at,
      summary,
    })
    const computedAt = new Date().toISOString()
    const { error: saveError } = await admin.from('followups').update({
      ai_suggested_action: suggestion.action,
      ai_suggestion_reason: suggestion.reason,
      ai_suggestion_hash: suggestionHash,
      ai_suggestion_computed_at: computedAt,
    }).eq('id', followup.id).eq('organization_id', organizationId).eq('status', 'pending')
    if (saveError) throw saveError

    return NextResponse.json({ ...suggestion, hash: suggestionHash, computedAt })
  } catch (error) {
    console.error('Could not generate follow-up suggestion:', error)
    return NextResponse.json({ error: 'AI suggestion unavailable.' }, { status: 500 })
  }
}
