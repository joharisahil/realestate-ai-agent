import { after, NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { enqueueLead } from '@/services/queue.service'
import { LeadAssignmentService } from '@/services/lead-assignment.service'
import { normalizeIndiaPhone } from '@/lib/phone'

type MetaField = { name?: unknown; values?: unknown }
type MetaLeadDetails = {
  id: string
  field_data?: MetaField[]
  created_time?: string
  [key: string]: unknown
}
type MetaChange = { field?: unknown; value?: Record<string, unknown> }
type MetaEntry = { id?: unknown; page_name?: unknown; changes?: MetaChange[] }
type MetaPayload = { object?: unknown; entry?: MetaEntry[] }

function verifySignature(rawBody: string, signature: string | null, appSecret: string) {
  if (!signature?.startsWith('sha256=')) return false
  const digest = signature.slice('sha256='.length)
  if (!/^[a-f\d]{64}$/i.test(digest)) return false
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest()
  const received = Buffer.from(digest, 'hex')
  return received.length === expected.length && timingSafeEqual(received, expected)
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return null
  return normalizeIndiaPhone(trimmed.startsWith('+') ? `+${digits}` : digits)
}

function fieldValue(fields: MetaField[] | undefined, ...names: string[]) {
  const field = fields?.find((item) => typeof item.name === 'string' && names.includes(item.name.toLowerCase()))
  const value = Array.isArray(field?.values) ? field.values[0] : undefined
  return typeof value === 'string' ? value.trim() : ''
}

function extractDetails(lead: MetaLeadDetails) {
  const fields = lead.field_data || []
  const firstName = fieldValue(fields, 'first_name', 'firstname')
  const lastName = fieldValue(fields, 'last_name', 'lastname')
  const fullName = fieldValue(fields, 'full_name', 'name') || [firstName, lastName].filter(Boolean).join(' ')
  const phone = normalizePhone(fieldValue(fields, 'phone_number', 'phone', 'mobile_number', 'mobile'))
  const email = fieldValue(fields, 'email') || null
  const customFields: Record<string, string> = {}
  for (const field of fields) {
    if (typeof field.name !== 'string') continue
    const value = Array.isArray(field.values) ? field.values[0] : undefined
    if (typeof value === 'string' && !['name', 'full_name', 'first_name', 'last_name', 'phone', 'phone_number', 'mobile', 'mobile_number', 'email'].includes(field.name.toLowerCase())) {
      customFields[field.name] = value
    }
  }
  return { fullName: fullName.slice(0, 100), phone, email, customFields }
}

async function fetchMetaLead(leadgenId: string, accessToken: string): Promise<MetaLeadDetails> {
  const url = new URL(`https://graph.facebook.com/v22.0/${encodeURIComponent(leadgenId)}`)
  url.searchParams.set('access_token', accessToken)
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result || typeof result !== 'object') {
    const message = typeof result?.error?.message === 'string' ? result.error.message : `Graph API returned HTTP ${response.status}.`
    throw new Error(`Could not fetch Meta lead details: ${message}`)
  }
  return result as MetaLeadDetails
}

function normalizedPageNames(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim().toLowerCase())
    : []
}

async function resolveOrganization(pageId: string, pageName: string | null, fallbackSource: 'facebook' | 'instagram') {
  const admin = createAdminClient()
  const pageIdentifiers = [pageId, pageName].filter((value): value is string => Boolean(value)).map((value) => value.trim().toLowerCase())
  const { data: branches, error: branchError } = await admin.from('branches')
    .select('organization_id, meta_page_names')
    .eq('is_active', true) as {
      data: Array<{ organization_id: string; meta_page_names: unknown }> | null
      error: unknown
    }
  if (branchError) throw branchError
  const branchMapped = (branches || []).find((branch) => normalizedPageNames(branch.meta_page_names)
    .some((candidate) => pageIdentifiers.includes(candidate)))

  const { data: organizations, error } = await admin.from('organizations')
    .select('id, settings')
    .eq('is_active', true) as {
      data: Array<{ id: string; settings: Record<string, unknown> | null }> | null
      error: unknown
    }
  if (error) throw error
  const orgs = organizations || []
  if (branchMapped) return { id: branchMapped.organization_id, source: fallbackSource }
  const mapped = orgs.find(({ settings }) => {
    const candidates = [settings?.meta_page_id, settings?.facebook_page_id, settings?.instagram_page_id]
    return candidates.some((value) => typeof value === 'string' && value === pageId)
  })
  if (mapped) {
    const isInstagramPage = mapped.settings?.instagram_page_id === pageId
    return { id: mapped.id, source: isInstagramPage ? 'instagram' as const : fallbackSource }
  }
  if (orgs.length === 1) return { id: orgs[0].id, source: fallbackSource }
  throw new Error(`Meta page ${pageId} is not mapped to an organization. Configure meta_page_id in organization settings.`)
}

async function saveMetaLead(leadgenId: string, pageId: string, pageName: string | null, source: 'facebook' | 'instagram') {
  const accessToken = process.env.META_PAGE_ACCESS_TOKEN
  if (!accessToken) throw new Error('META_PAGE_ACCESS_TOKEN is not configured.')
  const { id: orgId, source: resolvedSource } = await resolveOrganization(pageId, pageName, source)
  source = resolvedSource
  const details = await fetchMetaLead(leadgenId, accessToken)
  const { fullName, phone, email, customFields } = extractDetails(details)
  if (!fullName || !phone) throw new Error(`Meta lead ${leadgenId} is missing a valid name or phone number.`)

  const admin = createAdminClient()
  const pageIdentifiers = [pageId, pageName].filter((value): value is string => Boolean(value)).map((value) => value.trim().toLowerCase())
  const { data: orgBranches, error: branchLookupError } = await admin.from('branches')
    .select('id, meta_page_names, is_default')
    .eq('organization_id', orgId)
    .eq('is_active', true) as {
      data: Array<{ id: string; meta_page_names: unknown; is_default: boolean }> | null
      error: unknown
    }
  if (branchLookupError) throw branchLookupError
  const mappedBranch = (orgBranches || []).find((branch) => normalizedPageNames(branch.meta_page_names)
    .some((candidate) => pageIdentifiers.includes(candidate)))
  const defaultBranch = (orgBranches || []).find((branch) => branch.is_default)
  const branchId = mappedBranch?.id ?? defaultBranch?.id ?? null
  if (!branchId) throw new Error(`No active default branch is configured for organization ${orgId}.`)
  const unmappedPageNote = !mappedBranch
    ? `This lead arrived from an unmapped Meta page (${pageName || pageId}). Assigned to the Default Branch. Please verify and reassign.`
    : null
  const metadata = {
    source: 'meta_lead_ads',
    leadgen_id: leadgenId,
    page_id: pageId,
    page_name: pageName,
    field_data: details.field_data || [],
    custom_fields: customFields,
    meta_created_time: details.created_time || null,
  }

  // Check phone across every lead source so returning customers are merged
  // instead of recreated as Facebook/Instagram-specific duplicates.
  const phoneDigits = phone.replace(/\D/g, '')
  const phoneCandidates = [...new Set([phone, phoneDigits, `+${phoneDigits}`])]
  const { data: phoneMatches, error: phoneLookupError } = await admin.from('leads')
    .select('id, full_name, phone, email, metadata')
    .eq('organization_id', orgId)
    .in('phone', phoneCandidates)
    .order('created_at', { ascending: false })
    .limit(1) as {
      data: Array<{ id: string; full_name: string; phone: string | null; email: string | null; metadata: Record<string, unknown> | null }> | null
      error: unknown
    }
  if (phoneLookupError) throw phoneLookupError

  // Preserve leadgen_id idempotency for provider retries, regardless of the
  // lead's current source value.
  const { data: byProviderId, error: providerLookupError } = await admin.from('leads')
    .select('id, metadata')
    .eq('organization_id', orgId)
    .contains('metadata', { leadgen_id: leadgenId })
    .maybeSingle() as {
      data: { id: string; metadata: Record<string, unknown> | null } | null
      error: unknown
    }
  if (providerLookupError) throw providerLookupError

  if (byProviderId) {
    if (mappedBranch || defaultBranch) {
      const { error: branchUpdateError } = await admin.from('leads').update({ branch_id: branchId } as never)
        .eq('id', byProviderId.id).eq('organization_id', orgId)
      if (branchUpdateError) throw branchUpdateError
    }
    console.log('Meta lead already processed; acknowledging duplicate:', leadgenId)
    try {
      await enqueueLead(byProviderId.id, false, orgId)
      console.log('✅ Lead saved to queue:', byProviderId.id)
    } catch (queueError) {
      console.error('Previously captured Meta lead could not be queued:', queueError)
    }
    return byProviderId.id
  }

  const existing = phoneMatches?.[0]
  if (existing) {
    const oldMetadata = existing.metadata && typeof existing.metadata === 'object' ? existing.metadata : {}
    const { error: updateError } = await admin.from('leads').update({
      metadata: { ...oldMetadata, ...metadata },
      email: existing.email || email,
      branch_id: branchId,
    } as never).eq('id', existing.id).eq('organization_id', orgId)
    if (updateError) throw updateError

    const { error: activityError } = await admin.from('lead_activities').insert({
      lead_id: existing.id,
      organization_id: orgId,
      performed_by: null,
      type: 'note',
      title: 'Returned via Meta Ad',
      body: `Existing customer submitted a new ${source === 'instagram' ? 'Instagram' : 'Facebook'} lead form.`,
      metadata: { source, leadgen_id: leadgenId, page_id: pageId, custom_fields: customFields },
    } as never)
    if (activityError) throw activityError
    if (unmappedPageNote) {
      const { error: unmappedActivityError } = await admin.from('lead_activities').insert({
        lead_id: existing.id,
        organization_id: orgId,
        performed_by: null,
        type: 'note',
        title: 'Unmapped Meta Page',
        body: unmappedPageNote,
        metadata: { page_id: pageId, page_name: pageName },
      } as never)
      if (unmappedActivityError) console.error('Could not log unmapped Meta page activity:', unmappedActivityError)
    }

    try {
      await enqueueLead(existing.id, false, orgId)
      console.log('✅ Lead saved to queue:', existing.id)
    } catch (queueError) {
      console.error('Meta return lead was recorded but could not be queued:', queueError)
    }
    return existing.id
  }

  const assignedTo = await LeadAssignmentService.selectAgent(orgId, branchId)
  const notes = Object.keys(customFields).length
    ? `Meta lead form submitted. Additional answers: ${JSON.stringify(customFields)}`
    : 'Meta lead form submitted.'
  const { data: lead, error: insertError } = await admin.from('leads').insert({
    organization_id: orgId,
    branch_id: branchId,
    full_name: fullName,
    phone,
    email,
    source,
    status: 'new',
    priority: 'medium',
    assigned_to: assignedTo,
    assigned_at: assignedTo ? new Date().toISOString() : null,
    notes,
    metadata,
  } as never).select('id').single() as { data: { id: string } | null; error: unknown }
  if (insertError || !lead) throw insertError || new Error('Meta lead insert returned no lead row.')

  let lifecycleId: string | null = null
  try {
    lifecycleId = await LeadAssignmentService.initializeLeadLifecycle(lead.id, orgId, assignedTo)
  } catch (lifecycleError) {
    console.error('Meta lead was created but its initial lifecycle could not be initialized:', lifecycleError)
  }

  const { error: activityError } = await admin.from('lead_activities').insert({
    lead_id: lead.id,
    organization_id: orgId,
    lifecycle_id: lifecycleId,
    performed_by: null,
    type: 'note',
    title: `Lead auto-captured via ${source === 'instagram' ? 'Instagram' : 'Facebook'} Lead Ad`,
    body: notes,
    metadata: { assigned_to: assignedTo, leadgen_id: leadgenId, page_id: pageId },
  } as never)
  if (activityError) console.error('Meta lead was saved but timeline activity could not be inserted:', activityError)

  if (unmappedPageNote) {
    const { error: unmappedActivityError } = await admin.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: orgId,
      lifecycle_id: lifecycleId,
      performed_by: null,
      type: 'note',
      title: 'Unmapped Meta Page',
      body: unmappedPageNote,
      metadata: { page_id: pageId, page_name: pageName },
    } as never)
    if (unmappedActivityError) console.error('Could not log unmapped Meta page activity:', unmappedActivityError)
  }

  try {
    await enqueueLead(lead.id, false, orgId)
    console.log('✅ Lead saved to queue:', lead.id)
  } catch (queueError) {
    console.error('Meta lead was saved but could not be queued:', queueError)
  }
  return lead.id
}

export async function GET(request: NextRequest) {
  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN
  if (!verifyToken) return new Response('Webhook verification is not configured.', { status: 503 })
  const mode = request.nextUrl.searchParams.get('hub.mode')
  const token = request.nextUrl.searchParams.get('hub.verify_token')
  const challenge = request.nextUrl.searchParams.get('hub.challenge')
  if (mode === 'subscribe' && token === verifyToken && challenge !== null) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return new Response('Forbidden', { status: 403 })
}

export async function POST(request: NextRequest) {
  const appSecret = process.env.META_APP_SECRET
  if (!appSecret) return NextResponse.json({ error: 'Meta webhook signature validation is not configured.' }, { status: 503 })

  const rawBody = await request.text()
  if (!verifySignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret)) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 })
  }

  let payload: MetaPayload
  try {
    payload = JSON.parse(rawBody) as MetaPayload
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }
  if (!Array.isArray(payload.entry)) return NextResponse.json({ received: true })

  const events: Array<{ leadgenId: string; pageId: string; pageName: string | null; source: 'facebook' | 'instagram' }> = []
  for (const entry of payload.entry) {
    const pageId = typeof entry.id === 'string' ? entry.id : ''
    for (const change of entry.changes || []) {
      const leadgenId = change.field === 'leadgen' && typeof change.value?.leadgen_id === 'string'
        ? change.value.leadgen_id
        : ''
      if (leadgenId && pageId) {
        const source = payload.object === 'instagram' ? 'instagram' : 'facebook'
        const rawPageName = typeof entry.page_name === 'string'
          ? entry.page_name
          : typeof change.value?.page_name === 'string'
            ? change.value.page_name
            : typeof change.value?.pageName === 'string'
              ? change.value.pageName
              : null
        events.push({ leadgenId, pageId, pageName: rawPageName, source })
      }
    }
  }

  if (!events.length) return NextResponse.json({ received: true, processed: 0 })
  after(async () => {
    for (const event of events) {
      console.log('📥 Meta Lead Received:', event.leadgenId)
      try {
        await saveMetaLead(event.leadgenId, event.pageId, event.pageName, event.source)
      } catch (error) {
        console.error(`Meta lead ${event.leadgenId} processing failed:`, error)
      }
    }
  })

  return NextResponse.json({ received: true, accepted: events.length }, { status: 200 })
}
