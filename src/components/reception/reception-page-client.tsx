'use client'

import { useState } from 'react'
import { UserPlus, Users } from 'lucide-react'
import WalkInLeadModal from '@/components/reception/walk-in-lead-modal'

export default function ReceptionPageClient() {
  const [modalOpen, setModalOpen] = useState(false)
  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><div><h1 className="text-2xl font-semibold text-slate-900">Reception</h1><p className="mt-1 text-sm text-slate-500">Register visitors and capture walk-in enquiries.</p></div><button onClick={() => setModalOpen(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"><UserPlus className="h-4 w-4" />Add Walk-in Lead</button></header>
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600"><Users className="h-6 w-6" /></div><h2 className="mt-4 font-semibold text-slate-900">Visitor registration</h2><p className="mt-1 max-w-xl text-sm text-slate-500">Add a walk-in enquiry and assign it to an available agent. You can choose to start an auto call immediately.</p></section>
    <WalkInLeadModal open={modalOpen} onClose={() => setModalOpen(false)} />
  </div>
}

