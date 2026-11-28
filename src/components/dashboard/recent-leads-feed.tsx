'use client' 

import Link from 'next/link'
import { Clock, Phone } from 'lucide-react'
import { StatusBadge, SourceBadge } from '@/components/leads/lead-badges'
import { formatRelative, getInitials } from '@/lib/utils'
import { callWithAinvox } from '@/lib/ainvox-dialer'
import type { RecentLead } from '@/modules/dashboard/queries'

export default function RecentLeadsFeed({ leads }: { leads: RecentLead[] }) {
  if (!leads.length) {
    return (
      <div className="glass-card rounded-2xl p-5">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4">Recent Leads</p>
        <div className="text-center py-6">
          <p className="text-slate-500 text-sm">No leads yet</p>
          <Link
            href="/leads/new"
            className="inline-block mt-3 text-blue-600 text-sm font-medium hover:text-blue-700 transition-colors"
          >
            Add your first lead →
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="glass-card rounded-2xl p-5">
      <div className="flex items-center justify-between mb-4">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Recent Leads</p>
        <Link
          href="/leads"
          className="text-xs text-blue-600 hover:text-blue-700 transition-colors font-medium"
        >
          View all →
        </Link>
      </div>

      <div className="space-y-3">
        {leads.map((lead) => (
          <Link
            key={lead.id}
            href={`/leads/${lead.id}`}
            className="flex items-center gap-3 p-3 rounded-xl hover:bg-slate-50 transition-colors group -mx-1"
          >
            {/* Avatar */}
            <div className="w-9 h-9 rounded-full bg-blue-100 flex items-center justify-center shrink-0 text-blue-700 text-xs font-bold">
              {getInitials(lead.full_name)}
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-slate-900 text-sm font-medium truncate group-hover:text-blue-700 transition-colors">
                  {lead.full_name}
                </p>
                <StatusBadge status={lead.status as never} />
              </div>
              <div className="flex items-center gap-3 mt-0.5">
                <SourceBadge source={lead.source} />
                <span className="flex items-center gap-1 text-slate-500 text-[10px]">
                  <Clock className="w-2.5 h-2.5" />
                  {formatRelative(lead.created_at)}
                </span>
              </div>
            </div>

            {/* Call button - Changed from <a> to <button> */}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault() 
                e.stopPropagation()
                callWithAinvox(lead.phone).catch((error) => {
                  console.error('Ainvox browser call failed:', error)
                })
              }}
              className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700 hover:bg-emerald-100 transition-colors shrink-0"
              title={`Call ${lead.full_name}`}
            >
              <Phone className="w-3.5 h-3.5" />
            </button>
          </Link>
        ))}
      </div>
    </div>
  )
}
