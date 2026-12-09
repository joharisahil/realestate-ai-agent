import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

export async function POST(request: NextRequest) {
  try {
    const payload = await request.json().catch(() => null) as { token?: unknown; dueAt?: unknown } | null
    const token = typeof payload?.token === 'string' ? payload.token : ''
    const dueAt = typeof payload?.dueAt === 'string' ? new Date(payload.dueAt) : null
    if (!/^[0-9a-f-]{36}$/i.test(token) || !dueAt || !Number.isFinite(dueAt.getTime()) || dueAt.getTime() <= Date.now()) {
      return NextResponse.json({ error: 'Choose a valid future callback time.' }, { status: 400 })
    }

    const admin = createAdminClient()
    const { data: leads, error: leadError } = await admin.from('leads')
      .select('id, organization_id, full_name, assigned_to, metadata, status')
      .contains('metadata', { callback_booking_token: token })
      .limit(2) as {
        data: Array<{ id: string; organization_id: string; full_name: string; assigned_to: string | null; metadata: Record<string, unknown> | null; status: string }> | null
        error: unknown
      }
    if (leadError) throw leadError
    const lead = leads?.length === 1 ? leads[0] : null
    if (!lead) return NextResponse.json({ error: 'This booking link is invalid or has already been used.' }, { status: 404 })

    const { data: organization, error: organizationError } = await admin.from('organizations')
      .select('id').eq('id', lead.organization_id).eq('is_active', true).maybeSingle()
    if (organizationError) throw organizationError
    if (!organization) return NextResponse.json({ error: 'This booking link is no longer active.' }, { status: 410 })

    const { data: followup, error: insertError } = await admin.from('followups').insert({
      organization_id: lead.organization_id,
      lead_id: lead.id,
      assigned_to: lead.assigned_to,
      due_at: dueAt.toISOString(),
      type: 'call',
      status: 'pending',
      notes: 'Callback time requested by client using the inbound call booking link.',
    } as never).select('id').single() as { data: { id: string } | null; error: unknown }
    if (insertError || !followup) throw insertError || new Error('Follow-up was not created.')

    const { error: activityError } = await admin.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: lead.organization_id,
      performed_by: null,
      type: 'follow_up_set',
      title: `Client requested a callback for ${dueAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
      body: 'Callback time selected from the public inbound-call booking page.',
      metadata: { followup_id: followup.id, type: 'call', due_at: dueAt.toISOString(), source: 'public_callback_booking' },
    } as never)
    if (activityError) console.error('[public-book-call] Follow-up created but timeline insert failed:', activityError)

    const previousMetadata = lead.metadata && typeof lead.metadata === 'object' ? lead.metadata : {}
    const { callback_booking_token: _usedToken, callback_booking_token_created_at: _createdAt, ...remainingMetadata } = previousMetadata
    const { error: metadataError } = await admin.from('leads').update({
      metadata: remainingMetadata,
      next_follow_up: dueAt.toISOString(),
    } as never).eq('id', lead.id).eq('organization_id', lead.organization_id)
    if (metadataError) console.error('[public-book-call] Could not invalidate booking token:', metadataError)

    return NextResponse.json({ success: true, followupId: followup.id })
  } catch (error) {
    console.error('[public-book-call] Booking failed:', error)
    return NextResponse.json({ error: 'Could not schedule the callback. Please try again.' }, { status: 500 })
  }
}
