import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getBranchContext } from '@/modules/branches/context'

// Root redirects to login or dashboard based on auth state
// The middleware handles this too, but this ensures SSR correctness
export default async function RootPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (user) {
    const context = await getBranchContext()
    if (context?.role.toLowerCase() === 'receptionist') redirect('/reception')
    if (context?.isSuperadmin && !context.hasBranchSelection) redirect('/branches')
    redirect('/dashboard')
  } else {
    redirect('/login')
  }
}
