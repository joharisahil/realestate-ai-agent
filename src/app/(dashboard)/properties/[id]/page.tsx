import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import { getPropertyById } from '@/modules/properties/queries'
import PropertyDetailsClient from '@/components/properties/property-details-client'
import type { Metadata } from 'next'

interface PageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { title: 'Property Detail' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .single() as { data: { organization_id: string } | null }

  if (!profile) return { title: 'Property Detail' }

  const property = await getPropertyById(id, profile.organization_id)
  
  return {
    title: property ? `${property.title} | Property Detail` : 'Property Detail',
    description: property?.description || 'View detailed property catalogued specs.',
  }
}

export default async function PropertyDetailPage({ params }: PageProps) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .single() as { data: { organization_id: string } | null }

  if (!profile) redirect('/login')

  const property = await getPropertyById(id, profile.organization_id)

  if (!property) {
    notFound()
  }

  return (
    <div className="py-6">
      <PropertyDetailsClient property={property} />
    </div>
  )
}
