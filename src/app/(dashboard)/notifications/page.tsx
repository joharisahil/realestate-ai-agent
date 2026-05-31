import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import NotificationsView from '@/components/notifications/notifications-view'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Notifications Center',
  description: 'Manage your live lead assignments, system alerts, and agent action feeds.',
}

export default async function NotificationsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  return (
    <div className="py-6 max-w-4xl mx-auto">
      <NotificationsView userId={user.id} />
    </div>
  )
}
