import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getFollowUps, getFollowUpStats } from '@/modules/followups/queries'
import FollowUpsList from '@/components/followups/followups-list'

interface FollowUpsPageProps {
  searchParams: Promise<{ timeframe?: 'overdue' | 'today' | 'upcoming' | 'completed' | 'all' }>
}

export default async function FollowUpsPage({ searchParams }: FollowUpsPageProps) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { timeframe } = await searchParams
  const activeTimeframe = timeframe || 'today'

  // Get user profile for organization_id
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .single() as { data: { organization_id: string } | null }

  if (!profile) redirect('/login')

  const orgId = profile.organization_id

  // Fetch follow-ups and stats in parallel
  const [followups, stats] = await Promise.all([
    getFollowUps(orgId, { timeframe: activeTimeframe }),
    getFollowUpStats(orgId),
  ])

  return (
    <div className="animate-fade-in-up space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Follow-ups</h1>
        <p className="text-slate-500 text-sm mt-0.5">
          Schedule and manage touchpoints to close your active leads
        </p>
      </div>

      {/* Main Interactive Followups Filter and List */}
      <FollowUpsList initialFollowups={followups} stats={stats} />
    </div>
  )
}
