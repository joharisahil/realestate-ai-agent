'use client'

import Link from 'next/link'
import { Phone, Clock, PhoneCall } from 'lucide-react'
import { StatusBadge, PriorityBadge, SourceBadge } from './lead-badges'
import { formatRelative, formatCurrency, getInitials } from '@/lib/utils'
import { callWithAinvox } from '@/lib/ainvox-dialer'

interface LeadCardProps {
  lead: {
    id: string
    full_name: string
    phone: string
    email?: string | null
    source: string
    status: string
    priority: string
    interested_in?: string | null
    budget_min?: number | null
    budget_max?: number | null
    location_preference?: string | null
    created_at: string
    assigned_to?: string | null
    profiles?: { full_name: string; avatar_url?: string | null } | null
    metadata?: Record<string, unknown> | null
  }
}

export default function LeadCard({ lead }: LeadCardProps) {
  const handleCall = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    try {
      await callWithAinvox(lead.phone)
    } catch (error) {
      console.error('Ainvox browser call failed:', error)
    }
  }

  return (
    <Link href={`/leads/${lead.id}`} className="block group">
      <div className="glass-card rounded-2xl p-4 transition-all duration-200 hover:border-zinc-600/60 hover:shadow-elevated active:scale-[0.99]">
        {/* Top Row: Name + Status */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex-1 min-w-0">
            <h3 className="text-slate-900 font-semibold text-sm truncate group-hover:text-rose-300 transition-colors">
              {lead.full_name}
            </h3>
            {lead.metadata?.call_not_picked === true && <span className="mt-1 inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">Call Not Picked</span>}
            <div className="flex items-center gap-1.5 mt-0.5">
              <Phone className="w-3 h-3 text-slate-500" />
              <span className="text-slate-500 text-xs font-mono">{lead.phone}</span>
            </div>
          </div>
          <StatusBadge status={lead.status as never} />
        </div>

        {/* Interest */}
        {lead.interested_in && (
          <p className="text-slate-500 text-xs mb-3 truncate">
            🏠 {lead.interested_in}
          </p>
        )}

        {/* Budget */}
        {(lead.budget_min || lead.budget_max) && (
          <p className="text-slate-500 text-xs mb-3">
            💰{' '}
            {lead.budget_min && lead.budget_max
              ? `${formatCurrency(lead.budget_min)} – ${formatCurrency(lead.budget_max)}`
              : lead.budget_min
              ? `From ${formatCurrency(lead.budget_min)}`
              : `Up to ${formatCurrency(lead.budget_max!)}`}
          </p>
        )}

        {/* Bottom Row: Source + Priority + Time + Agent */}
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-zinc-800/60">
          <div className="flex items-center gap-3">
            <SourceBadge source={lead.source} />
            <PriorityBadge priority={lead.priority as never} />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCall}
              aria-label={`Call ${lead.full_name}`}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Call
            </button>
            {/* Assigned agent avatar */}
            {lead.profiles?.full_name && (
              <div
                className="w-6 h-6 rounded-full bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center"
                title={`Assigned to ${lead.profiles.full_name}`}
              >
                <span className="text-slate-900 text-[8px] font-bold">
                  {getInitials(lead.profiles.full_name)}
                </span>
              </div>
            )}

            <div className="flex items-center gap-1 text-slate-500 text-[10px]">
              <Clock className="w-3 h-3" />
              {formatRelative(lead.created_at)}
            </div>
          </div>
        </div>
      </div>
    </Link>
  )
}
