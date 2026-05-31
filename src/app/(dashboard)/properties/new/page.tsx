import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import CreatePropertyForm from '@/components/properties/create-property-form'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Add New Property',
  description: 'Upload property specifications, pictures, and brochures to the CRM inventory.',
}

export default async function NewPropertyPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string } | null }

  if (!profile) redirect('/login')

  return (
    <div className="py-6">
      <CreatePropertyForm userId={profile.id} orgId={profile.organization_id} />
    </div>
  )
}
