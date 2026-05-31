import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'

// Root redirects to login or dashboard based on auth state
// The middleware handles this too, but this ensures SSR correctness
export default async function RootPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (user) {
    redirect('/dashboard')
  } else {
    redirect('/login')
  }
}
