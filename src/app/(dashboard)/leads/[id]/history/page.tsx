import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, History } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getLatestLifecycle } from '@/modules/leads/lifecycle-queries'
import LifecycleHistoryList from '@/components/leads/lifecycle-history-list'

export default async function LeadLifecycleHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: leadId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: lead } = await supabase.from('leads').select('id, full_name').eq('id', leadId).maybeSingle<{ id: string; full_name: string }>()
  if (!lead) notFound()
  const latestLifecycle = await getLatestLifecycle(leadId)

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-8">
      <div className="flex items-center gap-3">
        <Link href={`/leads/${leadId}`} aria-label="Back to lead" className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" /></Link>
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-slate-900"><History className="h-5 w-5 text-blue-600" />Lifecycle History</h1>
          <p className="mt-1 text-sm text-slate-500">{lead.full_name}</p>
        </div>
      </div>
      <LifecycleHistoryList leadId={leadId} initialLifecycle={latestLifecycle} />
    </div>
  )
}
