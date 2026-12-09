import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, CalendarDays, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import LifecycleCallSections from '@/components/leads/lifecycle-call-sections'
import { getLifecycleWithCallSections } from '@/modules/leads/lifecycle-queries'

export default async function LifecycleDetailPage({ params }: { params: Promise<{ id: string; lifecycleId: string }> }) {
  const { id: leadId, lifecycleId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: lead } = await supabase.from('leads')
    .select('id, organization_id, full_name, phone, status')
    .eq('id', leadId)
    .maybeSingle() as { data: { id: string; organization_id: string; full_name: string; phone: string | null; status: string } | null }
  if (!lead) notFound()

  const data = await getLifecycleWithCallSections(lifecycleId)
  if (!data || data.lifecycle.lead_id !== leadId) notFound()
  const { lifecycle, calls } = data
  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6 pb-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-3">
          <Link href={`/leads/${leadId}/history`} aria-label="Back to lifecycle history" className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" /></Link>
          <div><p className="text-xs text-slate-500">{lead.full_name}</p><h1 className="text-xl font-semibold text-slate-900">Lifecycle #{lifecycle.lifecycle_number}</h1></div>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium capitalize text-slate-700">Read-only history</span>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold capitalize text-blue-700">{lifecycle.status}</span>
          <span className="text-xs text-slate-600">Started {new Date(lifecycle.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' })}</span>
          <span className="text-xs text-slate-600">Ended {lifecycle.end_date ? new Date(lifecycle.end_date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }) : '—'}</span>
          <span className="inline-flex items-center gap-1 text-xs text-slate-600"><UserRound className="h-3.5 w-3.5" />{lifecycle.agent?.full_name || 'Agent not recorded'}</span>
          <span className="inline-flex items-center gap-1 text-xs text-slate-500"><CalendarDays className="h-3.5 w-3.5" />{lifecycle.calls_count} calls · {lifecycle.followups_count} follow-ups · {lifecycle.property_shares_count} property shares</span>
        </div>
      </section>

      <LifecycleCallSections lead={lead} sections={calls} activities={data.activities} readOnly />
    </div>
  )
}
