export default function TeamMemberReportLoading() {
  return <div className="mx-auto max-w-6xl animate-pulse space-y-5" aria-label="Loading team member report">
    <div className="h-5 w-28 rounded bg-slate-200" />
    <div className="h-32 rounded-2xl border border-slate-200 bg-white" />
    <div className="h-20 rounded-xl border border-slate-200 bg-white" />
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 16 }, (_, index) => <div key={index} className="h-24 rounded-xl border border-slate-200 bg-white" />)}</div>
    <div className="grid gap-4 lg:grid-cols-2">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-56 rounded-xl border border-slate-200 bg-white" />)}</div>
  </div>
}
