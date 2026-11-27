import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import CreateLeadForm from '@/components/leads/create-lead-form'

export default function NewLeadPage() {
  return (
    <div className="animate-fade-in-up space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link
          href="/leads"
          className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-slate-500 hover:text-slate-700 hover:border-zinc-700 transition-all active:scale-95"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-slate-900">New Lead</h1>
          <p className="text-slate-500 text-sm">Will be auto-assigned to an available agent</p>
        </div>
      </div>

      {/* Form Card */}
      <div className="glass-card rounded-2xl p-5">
        <CreateLeadForm />
      </div>
    </div>
  )
}
