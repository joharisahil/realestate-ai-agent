import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { autoAssignAgent } from '@/modules/leads/actions'
import { enqueueLead } from '@/services/queue.service'
import { NotificationService } from '@/services/notification.service'
import { LeadAssignmentService } from '@/services/lead-assignment.service'
import { normalizeIndiaPhone } from '@/lib/phone'

// ─── GET HANDLER: META/FACEBOOK WEBHOOK VERIFICATION ────────────────────────
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')

  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN || 'dev-verify-token'

  if (mode && token) {
    if (mode === 'subscribe' && token === verifyToken) {
      console.log('Facebook Webhook verified successfully!')
      return new Response(challenge, { status: 200 })
    }
    return new Response('Forbidden', { status: 403 })
  }

  return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
}

// Helper to normalize phone numbers (digits only, keep leading + if present)
function cleanPhone(phoneStr: any): string {
  if (!phoneStr) return ''
  const cleaned = String(phoneStr).trim()
  if (cleaned.startsWith('+')) {
    return '+' + cleaned.replace(/\D/g, '')
  }
  return cleaned.replace(/\D/g, '')
}

// Helper to fetch details from Meta Graph API
async function fetchMetaLeadDetails(leadgenId: string, pageAccessToken: string) {
  try {
    const response = await fetch(
      `https://graph.facebook.com/v19.0/${leadgenId}?access_token=${pageAccessToken}`
    )
    if (!response.ok) throw new Error('Graph API request failed')
    const data = await response.json()
    
    // Extract standard field values
    let full_name = ''
    let phone = ''
    let email = ''

    if (data.field_data) {
      data.field_data.forEach((field: any) => {
        const name = field.name
        const value = field.values ? field.values[0] : ''
        if (name === 'full_name' || name === 'name') full_name = value
        else if (name === 'phone' || name === 'phone_number') phone = value
        else if (name === 'email') email = value
      })
    }

    return { full_name, phone, email, raw: data }
  } catch (error) {
    console.error('Failed to fetch Meta lead details:', error)
    return null
  }
}

// ─── POST HANDLER: UNIVERSAL LEAD INTAKE ────────────────────────────────────
export async function POST(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const orgId = searchParams.get('org_id')
    const secret = searchParams.get('secret')

    // 1. Basic security validation
    if (!orgId || !secret) {
      return NextResponse.json(
        { error: 'Missing security parameters: org_id and secret are required.' },
        { status: 400 }
      )
    }

    const expectedSecret = process.env.WEBHOOK_SECRET || 'dev-webhook-secret-change-in-production'
    if (secret !== expectedSecret) {
      return NextResponse.json({ error: 'Unauthorized: Invalid secret.' }, { status: 401 })
    }

    const admin = createAdminClient()

    // 2. Validate organization existence
    const { data: org, error: orgErr } = await admin
      .from('organizations')
      .select('id')
      .eq('id', orgId)
      .single()

    if (orgErr || !org) {
      return NextResponse.json({ error: 'Invalid organization ID.' }, { status: 400 })
    }

    // 3. Parse and analyze request body
    const body = await request.json()
    console.log('Incoming webhook payload:', JSON.stringify(body))

    // Normalized lead fields
    let fullName = ''
    let phone = ''
    let email: string | null = null
    let source = 'api'
    let interestedIn: string | null = null
    let budgetMin: number | null = null
    let budgetMax: number | null = null
    let locationPreference: string | null = null
    let notes = ''
    let metadata: Record<string, any> = {}

    // ─── A. Meta/Facebook Webhook Ingestion ───────────────────────────────────
    if (body.object === 'page' && body.entry) {
      source = 'facebook'
      let leadgenId = ''

      try {
        const change = body.entry[0]?.changes?.[0]
        if (change?.field === 'leadgen' && change.value?.leadgen_id) {
          leadgenId = change.value.leadgen_id
        }
      } catch (e) {
        console.error('Error parsing Meta webhook structure:', e)
      }

      if (!leadgenId) {
        return NextResponse.json({ error: 'Facebook event does not contain a leadgen_id.' }, { status: 400 })
      }

      // Check if this lead already exists based on leadgen_id in metadata
      const { data: existingLead } = await admin
        .from('leads')
        .select('id')
        .eq('organization_id', orgId)
        .eq('source', 'facebook')
        .contains('metadata', { leadgen_id: leadgenId })
        .maybeSingle() as { data: { id: string } | null }

      if (existingLead) {
        return NextResponse.json({ message: 'Lead already processed.', lead_id: existingLead.id })
      }

      // Fetch details from Meta
      const token = process.env.META_PAGE_ACCESS_TOKEN
      let metaDetails = null
      
      if (token && !token.startsWith('your-')) {
        metaDetails = await fetchMetaLeadDetails(leadgenId, token)
      }

      if (metaDetails && metaDetails.full_name && metaDetails.phone) {
        fullName = metaDetails.full_name
        phone = metaDetails.phone
        email = metaDetails.email || null
        notes = `Meta Form Ingested.\nAd ID: ${body.entry[0]?.changes?.[0]?.value?.ad_id || 'N/A'}`
        metadata = { ...metaDetails.raw, leadgen_id: leadgenId }
      } else {
        // Fallback / Dry-run Mock lead if Meta Graph access is not set up
        console.log(`Bypassing/dry-run Facebook Graph details for ID: ${leadgenId}`)
        fullName = `Facebook Lead ${leadgenId.slice(-4)}`
        phone = '+919999900000' // Mock lead contact
        email = 'facebook-lead@example.com'
        notes = `Meta lead generated. Leadgen ID: ${leadgenId}. (Meta Page access token bypassed or failed. Review dashboard configuration to enable live pulls).`
        metadata = { leadgen_id: leadgenId, dry_run: true }
      }
    }
    // ─── B. Magicbricks Portal Ingestion ──────────────────────────────────────
    else if (body.LeadID && (body.Mobile || body.Phone)) {
      source = 'magicbricks'
      fullName = body.Name || body.LeadName || 'MagicBricks Lead'
      phone = body.Mobile || body.Phone
      email = body.Email || body.email || null
      interestedIn = body.ProjectName || body.Project || body.Property || null
      locationPreference = body.Locality || body.Location || null
      budgetMax = body.Budget ? parseInt(body.Budget.replace(/\D/g, '')) || null : null
      notes = body.notes || body.Notes || body.query || body.Query || 'Ingested from Magicbricks portal.'
      metadata = { portal_lead_id: body.LeadID, raw: body }
    }
    // ─── C. Housing.com Portal Ingestion ──────────────────────────────────────
    else if (body.housing && (body.phone || body.mobile)) {
      source = 'housing'
      fullName = body.name || body.fullName || 'Housing Lead'
      phone = body.phone || body.mobile
      email = body.email || null
      interestedIn = body.project_name || body.project || null
      notes = body.query || body.message || 'Ingested from Housing.com portal.'
      metadata = { portal_lead_id: body.lead_id || body.LeadID, raw: body }
    }
    // ─── D. 99acres Ingestion ──────────────────────────────────────────────────
    else if (body.acres && (body.phone || body.Mobile)) {
      source = '99acres'
      fullName = body.name || '99acres Lead'
      phone = body.phone || body.Mobile
      email = body.email || null
      interestedIn = body.project || body.property || null
      notes = body.query || body.Query || 'Ingested from 99acres.'
      metadata = { raw: body }
    }
    // ─── E. Generic JSON Format (Make, Zapier, Webflow, elementor, etc.) ───────
    else {
      fullName = body.fullName || body.fullName || body.name || body.Name || (body.first_name && body.last_name ? `${body.first_name} ${body.last_name}` : '') || ''
      phone = body.phone || body.Mobile || body.mobile || body.phone_number || body.Contact || ''
      email = body.email || body.Email || null
      source = body.source || body.Source || 'api'
      interestedIn = body.interested_in || body.interestedIn || body.Project || body.ProjectName || null
      budgetMin = body.budget_min || body.budgetMin || null
      budgetMax = body.budget_max || body.budgetMax || null
      locationPreference = body.location_preference || body.locationPreference || null
      notes = body.notes || body.Notes || body.query || body.Query || body.message || ''
      metadata = { raw: body }
    }

    // 4. Validate parsed core fields
    if (!fullName || !phone) {
      return NextResponse.json(
        {
          error: 'Failed to ingest lead: full name and phone number could not be parsed.',
          parsed: { fullName, phone, email, source },
        },
        { status: 422 }
      )
    }

    const cleanedPhone = normalizeIndiaPhone(cleanPhone(phone))
    if (cleanedPhone.length < 7) {
      return NextResponse.json(
        { error: 'Invalid phone number format extracted.', parsedPhone: cleanedPhone },
        { status: 422 }
      )
    }

    // 5. Automatic Round-Robin Lead Assignment
    const assignedAgentId = await autoAssignAgent(orgId)

    // 6. DB Ingestion using Admin Client (Bypass RLS)
    const insertLead = {
      organization_id: orgId,
      full_name: fullName.slice(0, 100),
      phone: cleanedPhone,
      email: email ? email.slice(0, 100) : null,
      source: source.toLowerCase() as any,
      status: 'new',
      priority: (body.priority || 'medium').toLowerCase() as any,
      interested_in: interestedIn ? interestedIn.slice(0, 200) : null,
      budget_min: budgetMin ? Number(budgetMin) : null,
      budget_max: budgetMax ? Number(budgetMax) : null,
      location_preference: locationPreference ? locationPreference.slice(0, 200) : null,
      notes: notes || null,
      assigned_to: assignedAgentId,
      assigned_at: assignedAgentId ? new Date().toISOString() : null,
      metadata: metadata,
    }

    const { data: lead, error: insertErr } = await admin
      .from('leads')
      .insert(insertLead as never)
      .select('id')
      .single() as { data: { id: string } | null; error: any }

    if (insertErr || !lead) {
      console.error('Database insert error:', insertErr)
      return NextResponse.json({ error: 'Failed to record lead in database.' }, { status: 500 })
    }

    let lifecycleId: string | null = null
    try {
      lifecycleId = await LeadAssignmentService.initializeLeadLifecycle(lead.id, orgId, assignedAgentId)
    } catch (lifecycleError) {
      console.error('Webhook lead was created but its initial lifecycle could not be initialized:', lifecycleError)
    }

    let queuedForCallbackAt: string | null = null
    try {
      const priorityLead = ['high', 'hot'].includes(String(body.priority || '').toLowerCase())
      const queued = await enqueueLead(lead.id, priorityLead, orgId)
      if (queued.delayed) queuedForCallbackAt = queued.scheduledAt
    } catch (queueError) {
      console.error('Meta lead was saved but could not be queued for an Ainvox call:', queueError)
    }

    // Trigger realtime notification to the assigned agent
    if (assignedAgentId) {
      NotificationService.sendNotification({
        organizationId: orgId,
        userId: assignedAgentId,
        type: 'lead_assigned',
        title: 'New Auto-Lead Ingested ⚡',
        body: `${fullName} is now assigned to you from ${source.toUpperCase()}.${queuedForCallbackAt ? ` Queued for callback at ${new Date(queuedForCallbackAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}.` : ''}`,
        data: { lead_id: lead.id },
      }).catch((err) => console.error('Failed to dispatch webhook lead assignment notification:', err))
    }

    // 7. Log timeline activity
    await admin.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: orgId,
      lifecycle_id: lifecycleId,
      performed_by: null, // System action
      type: 'note',
      title: `Lead auto-captured via webhook (${source})`,
      body: notes || 'Lead was automatically created from incoming integration.',
      metadata: { assigned_to: assignedAgentId },
    } as never)

    // Return successfully ingested details
    return NextResponse.json(
      {
        success: true,
        message: 'Lead auto-captured successfully!',
        lead_id: lead.id,
        assigned_to: assignedAgentId,
      },
      { status: 201 }
    )
  } catch (error: any) {
    console.error('Fatal webhook intake crash:', error)
    return NextResponse.json({ error: 'Internal server error.', details: error.message }, { status: 500 })
  }
}
