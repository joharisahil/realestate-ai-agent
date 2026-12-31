'use client'

import { useState } from 'react'
import { Download, Filter } from 'lucide-react'

export type ReportDay = { date: string; outbound: number; inbound: number; connected: number; failed: number; talkSeconds: number }
export type ReportFunnel = Array<{ label: string; count: number }>

export default function TeamReportControls({ memberId, initialRange, daily, funnel, compliance, exportRows }: {
  memberId: string
  initialRange: string
  daily: ReportDay[]
  funnel: ReportFunnel
  compliance: { completed: number; missed: number; pending: number; overdue: number }
  exportRows: Array<{ section: string; lead: string; type: string; status: string; date: string }>
}) {
  const [range, setRange] = useState(initialRange)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  function applyRange() {
    const query = new URLSearchParams({ range })
    if (range === 'custom') { query.set('from', from); query.set('to', to) }
    window.location.href = `/team/${memberId}?${query.toString()}`
  }
  function exportCsv() {
    const quote = (value: string) => `"${value.replaceAll('"', '""')}"`
    const lines = [['Section', 'Lead', 'Type', 'Status', 'Date'], ...exportRows.map(row => [row.section, row.lead, row.type, row.status, row.date])]
    const blob = new Blob([lines.map(line => line.map(quote).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `team-member-${memberId}-report.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const maxCalls = Math.max(1, ...daily.map(day => day.outbound + day.inbound))
  const maxTalk = Math.max(1, ...daily.map(day => day.talkSeconds))
  const totalCompliance = compliance.completed + compliance.missed + compliance.pending || 1
  const completedPercent = compliance.completed / totalCompliance * 100
  const missedPercent = compliance.missed / totalCompliance * 100

  return <>
    <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-slate-600">Date range<select value={range} onChange={event => setRange(event.target.value)} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="month">This month</option><option value="custom">Custom</option></select></label>
        {range === 'custom' && <><label className="text-xs font-semibold text-slate-600">From<input type="date" value={from} onChange={event => setFrom(event.target.value)} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs font-semibold text-slate-600">To<input type="date" value={to} onChange={event => setTo(event.target.value)} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label></>}
        <button type="button" onClick={applyRange} className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700"><Filter className="h-4 w-4" />Apply</button>
      </div>
      <button type="button" onClick={exportCsv} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Download className="h-4 w-4" />Export CSV</button>
    </section>
    <section className="grid gap-4 xl:grid-cols-2">
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-sm font-semibold text-slate-900">Calls per day</h2><p className="mt-1 text-xs text-slate-500">Outbound, inbound, connected and failed</p>{daily.length ? <div className="mt-5 flex h-40 items-end gap-1 overflow-x-auto">{daily.map(day => <div key={day.date} title={`${day.date}: ${day.outbound} outbound, ${day.inbound} inbound, ${day.connected} connected, ${day.failed} failed`} className="flex h-full min-w-3 flex-1 items-end gap-px"><span className="w-1/4 rounded-t bg-blue-500" style={{ height: `${Math.max(2, day.outbound / maxCalls * 100)}%` }} /><span className="w-1/4 rounded-t bg-violet-400" style={{ height: `${Math.max(2, day.inbound / maxCalls * 100)}%` }} /><span className="w-1/4 rounded-t bg-emerald-500" style={{ height: `${Math.max(2, day.connected / maxCalls * 100)}%` }} /><span className="w-1/4 rounded-t bg-rose-400" style={{ height: `${Math.max(2, day.failed / maxCalls * 100)}%` }} /></div>)}</div> : <p className="mt-8 text-sm text-slate-500">No data for selected range.</p>}<div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500"><span className="text-blue-600">■ Outbound</span><span className="text-violet-600">■ Inbound</span><span className="text-emerald-600">■ Connected</span><span className="text-rose-600">■ No answer / failed</span></div></article>
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-sm font-semibold text-slate-900">Talk time trend</h2><p className="mt-1 text-xs text-slate-500">Daily total talk time in minutes</p>{daily.length ? <svg viewBox={`0 0 ${Math.max(300, daily.length * 24)} 150`} className="mt-5 h-40 w-full overflow-visible" role="img" aria-label="Daily talk time trend"><polyline fill="none" stroke="#2563eb" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={daily.map((day, index) => `${daily.length <= 1 ? 150 : index * (Math.max(300, daily.length * 24) - 16) / (daily.length - 1) + 8},${142 - day.talkSeconds / maxTalk * 125}`).join(' ')} /></svg> : <p className="mt-8 text-sm text-slate-500">No data for selected range.</p>}</article>
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-sm font-semibold text-slate-900">Pipeline funnel</h2>{funnel.some(item => item.count) ? <div className="mt-4 space-y-3">{funnel.map(item => <div key={item.label} className="grid grid-cols-[110px_1fr_2rem] items-center gap-3 text-xs"><span className="capitalize text-slate-600">{item.label.replaceAll('_', ' ')}</span><span className="h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-blue-500" style={{ width: `${Math.min(100, item.count / Math.max(1, ...funnel.map(row => row.count)) * 100)}%` }} /></span><span className="text-right font-semibold text-slate-800">{item.count}</span></div>)}</div> : <p className="mt-5 text-sm text-slate-500">No data for selected range.</p>}</article>
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-sm font-semibold text-slate-900">Follow-up compliance</h2><div className="mt-4 flex items-center gap-5">{totalCompliance > 1 ? <div className="grid h-24 w-24 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#10b981 0 ${completedPercent}%, #f43f5e ${completedPercent}% ${completedPercent + missedPercent}%, #cbd5e1 ${completedPercent + missedPercent}% 100%)` }}><div className="grid h-14 w-14 place-items-center rounded-full bg-white text-xs font-semibold text-slate-700">{totalCompliance - 1}</div></div> : <p className="text-sm text-slate-500">No data for selected range.</p>}<div className="space-y-2 text-xs text-slate-600"><p><span className="text-emerald-600">●</span> Completed: {compliance.completed}</p><p><span className="text-rose-500">●</span> Missed: {compliance.missed}</p><p><span className="text-slate-400">●</span> Pending: {compliance.pending}</p><p className="font-semibold text-amber-700">Overdue: {compliance.overdue}</p></div></div></article>
    </section>
  </>
}
