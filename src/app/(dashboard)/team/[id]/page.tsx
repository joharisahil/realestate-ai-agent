import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Activity, ArrowLeft, CalendarCheck, CheckCircle2, Clock3, Flame, Phone, PhoneIncoming, PhoneOutgoing, Share2, Users, XCircle } from 'lucide-react'
import TeamReportControls from '@/components/team/team-report-controls'
import { getBranchContext } from '@/modules/branches/context'
import { getTeamMemberReport } from '@/modules/team/report'

const dateFormat = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
const fmt = (value?: string | null) => value ? dateFormat.format(new Date(value)) : '—'
const minutes = (seconds: number) => `${Math.floor(seconds / 60)}m ${seconds % 60}s`
const titleRole = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

function Kpi({ label, value, icon: Icon }: { label: string; value: string | number; icon: typeof Users }) {
  return <article className="relative rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><Icon className="absolute right-4 top-4 h-4 w-4 text-blue-600" /><p className="pr-6 text-xs font-medium text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value}</p></article>
}

function Empty({ children = 'No data for selected range.' }: { children?: string }) { return <p className="py-5 text-sm text-slate-500">{children}</p> }

export default async function TeamMemberReportPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ range?: string; from?: string; to?: string }>
}) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  const context = await getBranchContext()
  if (!context) redirect('/login')
  if (!['superadmin', 'admin', 'sales_manager'].includes(context.role.toLowerCase())) redirect('/dashboard')

  let report
  try { report = await getTeamMemberReport(id, query) } catch (error) {
    console.error('[team.report] Could not load report:', error)
    return <div className="mx-auto max-w-6xl space-y-4"><Link href="/team" className="inline-flex items-center gap-2 text-sm font-medium text-blue-700"><ArrowLeft className="h-4 w-4" />Back to Team</Link><div className="rounded-xl border border-red-200 bg-white p-6 text-sm text-red-700">Could not load this team member report. Please try again.</div></div>
  }
  if (!report) return <div className="mx-auto max-w-6xl space-y-4"><Link href="/team" className="inline-flex items-center gap-2 text-sm font-medium text-blue-700"><ArrowLeft className="h-4 w-4" />Back to Team</Link><div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Not authorized to view this team member</div></div>

  const { member, leads, calls, followups, queue, shares, views, activities, ai } = report
  const connected = calls.filter(call => Boolean(call.answered_at)).length
  const totalTalk = calls.reduce((sum, call) => sum + Number(call.duration || 0), 0)
  const completedFollowups = followups.filter(item => item.status === 'completed').length
  const missedFollowups = followups.filter(item => ['missed', 'no_show'].includes(String(item.status))).length
  const pendingFollowups = followups.filter(item => item.status === 'pending').length
  const overdue = followups.filter(item => item.status === 'pending' && Date.parse(item.due_at) < Date.now()).length
  const siteVisits = followups.filter(item => item.type === 'site_visit')
  const converted = leads.filter(lead => lead.status === 'converted').length
  const lost = leads.filter(lead => lead.status === 'lost').length
  const junk = leads.filter(lead => lead.status === 'junk').length
  const connectionRate = calls.length ? Math.round(connected / calls.length * 100) : 0
  const statuses = ['new', 'contacted', 'interested', 'site_visit_scheduled', 'site_visit_done', 'negotiation', 'converted', 'lost', 'junk']
  const funnel = statuses.map(label => ({ label, count: leads.filter(lead => lead.status === label).length }))
  const exportRows = [
    ...leads.map(lead => ({ section: 'Lead', lead: lead.full_name, type: lead.source, status: lead.status, date: fmt(lead.created_at) })),
    ...calls.map(call => ({ section: 'Call', lead: report.leadLabels[call.lead_id]?.name || 'Client', type: call.direction, status: call.status, date: fmt(call.created_at) })),
    ...followups.map(item => ({ section: 'Follow-up', lead: report.leadLabels[item.lead_id]?.name || 'Client', type: item.type, status: item.status, date: fmt(item.due_at) })),
  ]
  const highlights = [
    ...(connectionRate >= 70 && calls.length >= 3 ? ['High connection rate'] : []),
    ...(followups.length && (completedFollowups + missedFollowups) / followups.length >= 0.8 ? ['Strong follow-up compliance'] : []),
    ...(overdue ? [`Overdue follow-ups: ${overdue}`] : []),
    ...(calls.length >= 10 ? ['Top caller'] : []),
  ]

  return <div className="mx-auto max-w-6xl space-y-6 pb-10">
    <Link href="/team" className="inline-flex items-center gap-2 text-sm font-medium text-blue-700 hover:text-blue-800"><ArrowLeft className="h-4 w-4" />Back to Team</Link>
    <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
      <div className="flex items-center gap-4"><div className="grid h-14 w-14 place-items-center rounded-xl bg-blue-50 text-xl font-bold text-blue-700">{String(member.full_name || '?').slice(0, 1).toUpperCase()}</div><div><h1 className="text-xl font-bold text-slate-900">{member.full_name}</h1><p className="mt-0.5 text-sm text-slate-500">{member.email}{member.phone ? ` · ${member.phone}` : ''}</p><div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">{titleRole(member.role || 'member')}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{member.branch_name || (member.role === 'superadmin' ? 'All Branches' : 'No branch')}</span><span className={`rounded-full px-2.5 py-1 font-semibold ${member.is_available ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{member.is_available ? 'Online' : 'Offline'}</span><span className={`rounded-full px-2.5 py-1 font-semibold ${member.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{member.is_active ? 'Active' : 'Inactive'}</span></div></div></div>
      <div className="text-xs leading-6 text-slate-500 sm:text-right"><p>Routing priority <strong className="text-slate-800">#{member.routing_priority || '—'}</strong></p><p>Joined {fmt(member.created_at)}</p></div>
    </section>
    <TeamReportControls memberId={member.id} initialRange={query.range || '30d'} daily={report.daily} funnel={funnel} compliance={{ completed: completedFollowups, missed: missedFollowups, pending: pendingFollowups, overdue }} exportRows={exportRows} />
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi label="Leads assigned" value={leads.length} icon={Users} /><Kpi label="Outbound calls" value={calls.filter(call => call.direction === 'outbound').length} icon={PhoneOutgoing} /><Kpi label="Inbound calls" value={calls.filter(call => call.direction === 'inbound').length} icon={PhoneIncoming} /><Kpi label="Total talk time" value={minutes(totalTalk)} icon={Clock3} />
      <Kpi label="Average call duration" value={calls.length ? minutes(Math.round(totalTalk / calls.length)) : '—'} icon={Phone} /><Kpi label="Connection rate" value={`${connectionRate}%`} icon={CheckCircle2} /><Kpi label="Follow-ups completed / missed" value={`${completedFollowups} / ${missedFollowups}`} icon={CalendarCheck} /><Kpi label="Overdue / pending" value={`${overdue} / ${pendingFollowups}`} icon={Clock3} />
      <Kpi label="Site visits scheduled / completed" value={`${siteVisits.length} / ${siteVisits.filter(item => item.status === 'completed').length}`} icon={CalendarCheck} /><Kpi label="Site visit no-shows" value={siteVisits.filter(item => ['missed', 'no_show'].includes(item.status)).length} icon={XCircle} /><Kpi label="Properties shared / views" value={`${shares.length} / ${views.length}`} icon={Share2} /><Kpi label="Leads converted" value={converted} icon={CheckCircle2} />
      <Kpi label="Conversion rate" value={`${leads.length ? Math.round(converted / leads.length * 100) : 0}%`} icon={Flame} /><Kpi label="Lost / junk leads" value={`${lost} / ${junk}`} icon={XCircle} /><Kpi label="Avg first response" value={report.firstResponseMinutes === null ? '—' : `${report.firstResponseMinutes} min`} icon={Activity} /><Kpi label="Queue completed / deferred" value={`${queue.filter(item => item.status === 'completed').length} / ${queue.filter(item => item.status === 'pending' || Number(item.dispatch_attempts) > 0 && item.status !== 'completed').length}`} icon={Phone} />
    </section>
    {highlights.length > 0 && <section className="flex flex-wrap gap-2 rounded-xl border border-blue-100 bg-blue-50 p-4">{highlights.map(item => <span key={item} className="rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700">{item}</span>)}</section>}
    <section className="grid gap-4 lg:grid-cols-2">
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">AI call insights</h2><div className="mt-4 grid grid-cols-2 gap-3 text-sm"><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Average lead score</p><p className="mt-1 text-xl font-bold text-slate-900">{ai.averageScore ?? '—'}</p></div><div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Referrals detected</p><p className="mt-1 text-xl font-bold text-slate-900">{ai.referrals}</p></div><div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Approved: <strong>{ai.approved}</strong></div><div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Pending review: <strong>{ai.pending}</strong></div></div><p className="mt-4 text-xs font-semibold text-slate-700">Buying signals</p><p className="mt-1 text-sm text-slate-600">{ai.signals.join(' · ') || 'No signals available.'}</p><p className="mt-3 text-xs font-semibold text-slate-700">Top objections</p><p className="mt-1 text-sm text-slate-600">{ai.objections.join(' · ') || 'No objections available.'}</p></article>
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">Recent activity</h2>{activities.length ? <ul className="mt-3 divide-y divide-slate-100">{activities.map(activity => <li key={activity.id} className="flex items-start justify-between gap-3 py-3"><span className="text-sm text-slate-800">{activity.title}</span><time className="shrink-0 text-xs text-slate-500">{fmt(activity.created_at)}</time></li>)}</ul> : <Empty />}</article>
    </section>
    <section className="grid gap-4 xl:grid-cols-3">
      <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Assigned leads</h2>{leads.length ? <div className="max-h-96 overflow-auto"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="p-3">Lead</th><th className="p-3">Status</th><th className="p-3">Priority</th></tr></thead><tbody className="divide-y divide-slate-100">{leads.slice(0, 50).map(lead => <tr key={lead.id}><td className="p-3"><Link className="font-semibold text-blue-700 hover:underline" href={`/leads/${lead.id}`}>{lead.full_name}</Link><span className="mt-1 block text-slate-500">{lead.phone || 'No phone'} · {lead.source}</span></td><td className="p-3 capitalize">{lead.status.replaceAll('_', ' ')}</td><td className="p-3 capitalize">{lead.priority || '—'}</td></tr>)}</tbody></table></div> : <div className="px-4"><Empty /></div>}</article>
      <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Recent calls</h2>{calls.length ? <div className="max-h-96 overflow-auto"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="p-3">Lead / direction</th><th className="p-3">Result</th></tr></thead><tbody className="divide-y divide-slate-100">{calls.slice(0, 50).map(call => <tr key={call.id}><td className="p-3"><Link className="font-semibold text-blue-700 hover:underline" href={`/leads/${call.lead_id}`}>{report.leadLabels[call.lead_id]?.name || 'Client'}</Link><span className="mt-1 block capitalize text-slate-500">{call.direction} · {fmt(call.created_at)}</span></td><td className="p-3 capitalize">{call.status} · {minutes(Number(call.duration || 0))}{call.recording_url && <a className="mt-1 block text-blue-600" href={call.recording_url} target="_blank" rel="noreferrer">Recording</a>}</td></tr>)}</tbody></table></div> : <div className="px-4"><Empty /></div>}</article>
      <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Follow-ups</h2>{followups.length ? <div className="max-h-96 overflow-auto"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="p-3">Lead / type</th><th className="p-3">Due / status</th></tr></thead><tbody className="divide-y divide-slate-100">{followups.slice(0, 50).map(item => <tr key={item.id}><td className="p-3"><Link className="font-semibold text-blue-700 hover:underline" href={`/leads/${item.lead_id}`}>{report.leadLabels[item.lead_id]?.name || 'Client'}</Link><span className="mt-1 block capitalize text-slate-500">{item.type}</span></td><td className="p-3"><span className="block">{fmt(item.due_at)}</span><span className="mt-1 block capitalize text-slate-500">{item.status}</span>{item.notes && <span className="mt-1 block max-w-40 truncate text-slate-400">{item.notes}</span>}</td></tr>)}</tbody></table></div> : <div className="px-4"><Empty /></div>}</article>
    </section>
  </div>
}
