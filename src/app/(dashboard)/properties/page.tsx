import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getProperties } from '@/modules/properties/queries'
import PropertiesListClient from '@/components/properties/properties-list-client'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Property Inventory',
  description: 'Manage your agency properties inventory, search with filters, and match properties with prospects.',
}

export default async function PropertiesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .single() as { data: { organization_id: string } | null }

  if (!profile) redirect('/login')

  const properties = await getProperties(profile.organization_id)

  return (
    <div className="py-6">
      <PropertiesListClient initialProperties={properties} />
    </div>
  )
}
