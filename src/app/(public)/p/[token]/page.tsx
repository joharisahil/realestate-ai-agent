import type { Metadata } from 'next'
import Image from 'next/image'
import { headers } from 'next/headers'
import { MapPin, BedDouble, Bath, Home, UserRound } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatCurrency } from '@/lib/utils'
import TalkToAgentButton from '@/components/leads/talk-to-agent-button'

interface PublicPropertyPageProps {
  params: Promise<{ token: string }>
}

export const dynamic = 'force-dynamic'

type MicrositeData = {
  token: string
  organizationId: string
  leadId: string
  propertyId: string
  leadName: string
  property: {
    title: string
    location: string
    address: string | null
    type: string
    price: number
    bedrooms: number | null
    bathrooms: number | null
    description: string | null
    latitude: number | null
    longitude: number | null
  }
  agent: { full_name: string; phone: string | null } | null
  imageUrl: string | null
}

async function getMicrositeData(token: string): Promise<MicrositeData | null> {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null
  const admin = createAdminClient()
  const { data: share, error: shareError } = await admin.from('property_shares')
    .select('organization_id, lead_id, property_id, tracking_token')
    .eq('tracking_token', token)
    .maybeSingle() as { data: { organization_id: string; lead_id: string; property_id: string; tracking_token: string } | null; error: unknown }
  if (shareError || !share) return null

  const { data: property, error: propertyError } = await admin.from('properties')
    .select('id, title, location, address, type, price, bedrooms, bathrooms, description, latitude, longitude')
    .eq('id', share.property_id).eq('organization_id', share.organization_id).maybeSingle() as {
      data: (MicrositeData['property'] & { id: string }) | null; error: unknown
    }
  const { data: lead, error: leadError } = await admin.from('leads')
    .select('id, full_name, assigned_to')
    .eq('id', share.lead_id).eq('organization_id', share.organization_id).maybeSingle() as {
      data: { id: string; full_name: string; assigned_to: string | null } | null; error: unknown
    }
  if (propertyError || leadError || !property || !lead) return null

  const { data: agent } = lead.assigned_to
    ? await admin.from('profiles').select('full_name, phone').eq('id', lead.assigned_to).eq('organization_id', share.organization_id).maybeSingle() as { data: { full_name: string; phone: string | null } | null; error: unknown }
    : { data: null }
  const { data: images } = await (admin as any).from('property_images')
    .select('url').eq('property_id', property.id).order('created_at', { ascending: true }).limit(1)

  return {
    token: share.tracking_token,
    organizationId: share.organization_id,
    leadId: lead.id,
    propertyId: property.id,
    leadName: lead.full_name,
    property,
    agent,
    imageUrl: images?.[0]?.url ?? null,
  }
}

export async function generateMetadata({ params }: PublicPropertyPageProps): Promise<Metadata> {
  const { token } = await params
  const data = await getMicrositeData(token)
  if (!data) return { title: 'Property link not found' }
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://estateflow.example'
  const pageUrl = `${baseUrl.replace(/\/+$/, '')}/p/${token}`
  return {
    metadataBase: new URL(baseUrl),
    title: data.property.title,
    description: `${data.property.title} in ${data.property.location}, ${formatCurrency(data.property.price)}. View the property and contact your EstateFlow agent.`,
    openGraph: {
      type: 'website',
      title: data.property.title,
      description: `${data.property.title} · ${data.property.location} · ${formatCurrency(data.property.price)}`,
      url: pageUrl,
      images: data.imageUrl ? [{ url: data.imageUrl, alt: data.property.title }] : undefined,
    },
    twitter: { card: data.imageUrl ? 'summary_large_image' : 'summary', title: data.property.title, images: data.imageUrl ? [data.imageUrl] : undefined },
  }
}

export default async function PublicPropertyPage({ params }: PublicPropertyPageProps) {
  const { token } = await params
  const data = await getMicrositeData(token)
  if (!data) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 px-5 py-12">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-bold tracking-tight text-blue-700">EstateFlow</p>
          <h1 className="mt-4 text-xl font-semibold text-slate-900">Link not found</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">This property link may have expired or is no longer available. Please contact the person who shared it with you.</p>
        </section>
      </main>
    )
  }

  const requestHeaders = await headers()
  const forwardedFor = requestHeaders.get('x-forwarded-for')
  const ipAddress = forwardedFor?.split(',')[0]?.trim() || requestHeaders.get('x-real-ip') || null
  const userAgent = requestHeaders.get('user-agent') || null
  const admin = createAdminClient()
  const viewedAt = new Date().toISOString()
  const { error: viewError } = await admin.from('property_views').insert({
    organization_id: data.organizationId,
    lead_id: data.leadId,
    property_id: data.propertyId,
    viewed_at: viewedAt,
    ip_address: ipAddress,
    user_agent: userAgent,
  })
  if (viewError) console.error('Failed to record public property view:', viewError)
  const { error: activityError } = await admin.from('lead_activities').insert({
    lead_id: data.leadId,
    organization_id: data.organizationId,
    performed_by: null,
    type: 'note',
    title: `Property viewed by client: ${data.property.title}`,
    body: `The client opened the property microsite for ${data.property.title}.`,
    created_at: viewedAt,
    metadata: { property_id: data.propertyId, tracking_token: data.token, public_view: true },
  } as never)
  if (activityError) console.error('Failed to add property view to lead timeline:', activityError)

  const mapUrl = data.property.latitude != null && data.property.longitude != null
    ? `https://www.google.com/maps/search/?api=1&query=${data.property.latitude},${data.property.longitude}`
    : data.property.address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.property.address)}`
      : null

  return (
    <div className="mx-auto min-h-screen w-full max-w-3xl bg-white shadow-sm">
      <header className="border-b border-slate-200 px-5 py-4 sm:px-8">
        <p className="text-sm font-bold tracking-tight text-blue-700">EstateFlow</p>
      </header>
      {data.imageUrl ? (
        <div className="aspect-[4/3] w-full bg-slate-100 sm:aspect-[16/9]">
          <Image src={data.imageUrl} alt={data.property.title} width={1600} height={900} unoptimized className="h-full w-full object-cover" />
        </div>
      ) : <div className="grid aspect-[4/3] place-items-center bg-gradient-to-br from-blue-50 to-slate-100 text-blue-300 sm:aspect-[16/9]"><Home className="h-16 w-16" /></div>}
      <article className="space-y-6 px-5 py-6 sm:px-8 sm:py-8">
        <div>
          <p className="text-sm font-medium capitalize text-blue-700">{data.property.type}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">{data.property.title}</h1>
          <p className="mt-2 flex items-start gap-2 text-sm text-slate-600"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{data.property.address || data.property.location}</p>
        </div>
        <p className="text-3xl font-bold text-slate-950">{formatCurrency(data.property.price)}</p>
        <div className="flex flex-wrap gap-3">
          {data.property.bedrooms != null && <span className="inline-flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><BedDouble className="h-4 w-4 text-slate-500" />{data.property.bedrooms} bedrooms</span>}
          {data.property.bathrooms != null && <span className="inline-flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><Bath className="h-4 w-4 text-slate-500" />{data.property.bathrooms} bathrooms</span>}
        </div>
        {data.property.description && <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600">{data.property.description}</p>}
        {mapUrl && <a href={mapUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-blue-700 hover:text-blue-800"><MapPin className="h-4 w-4" />View location on map</a>}
        {data.agent && <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4"><span className="grid h-10 w-10 place-items-center rounded-full bg-blue-100 text-blue-700"><UserRound className="h-5 w-5" /></span><div><p className="text-xs text-slate-500">Your EstateFlow agent</p><p className="font-semibold text-slate-900">{data.agent.full_name}</p></div></div>}
        <TalkToAgentButton leadId={data.leadId} propertyId={data.propertyId} trackingToken={data.token} />
      </article>
      <footer className="border-t border-slate-200 px-5 py-4 text-center text-xs text-slate-400 sm:px-8">EstateFlow · Property information shared with you</footer>
    </div>
  )
}
