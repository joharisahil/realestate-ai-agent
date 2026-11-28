import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import {
  ArrowLeft, Phone, Mail, MapPin, IndianRupee,
  Clock, MessageSquare
} from 'lucide-react'
import { StatusBadge, PriorityBadge, SourceBadge } from '@/components/leads/lead-badges'
import LeadStatusUpdater from '@/components/leads/lead-status-updater'
import LeadNoteForm from '@/components/leads/lead-note-form'
import LeadFollowups from '@/components/leads/lead-followups'
import { getFollowUpsForLead } from '@/modules/followups/queries'
import { formatCurrency, formatRelative, getInitials } from '@/lib/utils'

interface LeadDetailPageProps {
  params: Promise<{ id: string }>
}

type LeadRow = {
  id: string
  full_name: string
  phone: string
  email: string | null
  alternate_phone: string | null
  source: string
  status: string
  priority: string
  interested_in: string | null
  budget_min: number | null
  budget_max: number | null
  location_preference: string | null
  notes: string | null
  created_at: string
  assigned_to: string | null
  profiles: { id: string; full_name: string; email?: string; avatar_url?: string | null; phone?: string } | null
}

type ActivityRow = {
  id: string
  type: string
  title: string
  body: string | null
  created_at: string
  call_duration: number | null
  call_status: string | null
  metadata: Record<string, unknown> | null
  profiles: { full_name: string; avatar_url?: string | null } | null
}

const ACTIVITY_ICONS: Record<string, string> = {
  note: '📝', call: '📞', whatsapp: '💬', email: '📧',
  site_visit: '🏠', status_change: '🔄', assignment: '👤', follow_up_set: '⏰',
}

export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: lead } = await supabase
    .from('leads')
    .select(`*, profiles:assigned_to ( id, full_name, email, avatar_url, phone )`)
    .eq('id', id)
    .single() as { data: LeadRow | null }

  if (!lead) notFound()

  // Fetch follow-ups in parallel
  const [activitiesData, followups] = await Promise.all([
    supabase
      .from('lead_activities')
      .select(`id, type, title, body, created_at, call_duration, call_status, metadata, profiles:performed_by ( full_name, avatar_url )`)
      .eq('lead_id', id)
      .order('created_at', { ascending: false })
      .limit(30),
    getFollowUpsForLead(id)
  ])

  const activities = activitiesData.data as ActivityRow[] | null
  const agent = lead.profiles

  return (
    <div className="animate-fade-in-up space-y-4">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link
          href="/leads"
          className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-slate-500 hover:text-slate-700 hover:border-zinc-700 transition-all active:scale-95"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold text-slate-900 truncate">{lead.full_name}</h1>
          <div className="flex items-center gap-2 mt-0.5">
            <SourceBadge source={lead.source} />
            <span className="text-zinc-700">·</span>
            <span className="text-slate-500 text-xs">{formatRelative(lead.created_at)}</span>
          </div>
        </div>
      </div>

      {/* Status + Priority + Update */}
      <div className="glass-card rounded-2xl p-4 flex items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-slate-500 font-medium">Status</p>
          <StatusBadge status={lead.status as never} />
        </div>
        <div className="space-y-1">
          <p className="text-xs text-slate-500 font-medium">Priority</p>
          <PriorityBadge priority={lead.priority as never} />
        </div>
        <div className="space-y-1">
          <p className="text-xs text-slate-500 font-medium">Update</p>
          <LeadStatusUpdater leadId={lead.id} currentStatus={lead.status} />
        </div>
      </div>

      {/* Contact Info */}
      <div className="glass-card rounded-2xl p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Contact</p>
        <a href={`tel:${lead.phone}`} className="flex items-center gap-3 group">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center">
            <Phone className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <p className="text-slate-900 font-medium text-sm group-hover:text-emerald-400 transition-colors">{lead.phone}</p>
            {lead.alternate_phone && <p className="text-slate-500 text-xs">{lead.alternate_phone}</p>}
          </div>
        </a>
        {lead.email && (
          <a href={`mailto:${lead.email}`} className="flex items-center gap-3 group">
            <div className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center">
              <Mail className="w-4 h-4 text-blue-400" />
            </div>
            <p className="text-slate-900 text-sm group-hover:text-blue-400 transition-colors">{lead.email}</p>
          </a>
        )}
      </div>

      {/* Property Interest */}
      {(lead.interested_in || lead.budget_min || lead.budget_max || lead.location_preference) && (
        <div className="glass-card rounded-2xl p-4 space-y-3">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Property Interest</p>
          {lead.interested_in && (
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/10 flex items-center justify-center shrink-0 text-base">🏠</div>
              <p className="text-slate-900 text-sm mt-2">{lead.interested_in}</p>
            </div>
          )}
          {(lead.budget_min || lead.budget_max) && (
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/10 flex items-center justify-center">
                <IndianRupee className="w-4 h-4 text-amber-400" />
              </div>
              <p className="text-slate-900 text-sm">
                {lead.budget_min && lead.budget_max
                  ? `${formatCurrency(lead.budget_min)} – ${formatCurrency(lead.budget_max)}`
                  : lead.budget_min
                  ? `From ${formatCurrency(lead.budget_min)}`
                  : `Up to ${formatCurrency(lead.budget_max!)}`}
              </p>
            </div>
          )}
          {lead.location_preference && (
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/10 flex items-center justify-center">
                <MapPin className="w-4 h-4 text-cyan-400" />
              </div>
              <p className="text-slate-900 text-sm">{lead.location_preference}</p>
            </div>
          )}
        </div>
      )}

      {/* Assigned Agent */}
      {agent && (
        <div className="glass-card rounded-2xl p-4 space-y-3">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Assigned Agent</p>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center">
              <span className="text-slate-900 text-xs font-bold">{getInitials(agent.full_name)}</span>
            </div>
            <div>
              <p className="text-slate-900 font-medium text-sm">{agent.full_name}</p>
              {agent.phone && <p className="text-slate-500 text-xs">{agent.phone}</p>}
            </div>
          </div>
        </div>
      )}

      {/* Follow-ups Panel */}
      <LeadFollowups leadId={lead.id} followups={followups} />

      {/* Add Note */}
      <div className="glass-card rounded-2xl p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-2">
          <MessageSquare className="w-3.5 h-3.5" />
          Add Note
        </p>
        <LeadNoteForm leadId={lead.id} />
      </div>

      {/* Activity Timeline */}
      {activities && activities.length > 0 && (
        <div className="glass-card rounded-2xl p-4 space-y-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-2">
            <Clock className="w-3.5 h-3.5" />
            Activity Timeline
          </p>
          <div className="space-y-4">
            {activities.map((activity) => (
              <div key={activity.id} className="flex gap-3">
                <div className="shrink-0 w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-sm">
                  {ACTIVITY_ICONS[activity.type] ?? '📋'}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-slate-900 text-sm font-medium">{activity.title}</p>
                  {activity.body && <p className="text-slate-500 text-xs mt-0.5">{activity.body}</p>}
                  {activity.type === 'call' && typeof activity.metadata?.recording_url === 'string' && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="mb-2 text-xs font-medium text-slate-600">Call Recording</p>
                      <audio controls preload="none" className="h-10 w-full">
                        <source src={activity.metadata.recording_url} type="audio/mpeg" />
                        Your browser does not support the audio element.
                      </audio>
                    </div>
                  )}
                  <div className="flex items-center gap-2 mt-1">
                    {activity.profiles?.full_name && (
                      <span className="text-slate-500 text-[10px]">{activity.profiles.full_name}</span>
                    )}
                    <span className="text-zinc-700 text-[10px]">·</span>
                    <span className="text-slate-500 text-[10px]">{formatRelative(activity.created_at)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Notes */}
      {lead.notes && (
        <div className="glass-card rounded-2xl p-4 space-y-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Initial Notes</p>
          <p className="text-slate-700 text-sm whitespace-pre-wrap">{lead.notes}</p>
        </div>
      )}
    </div>
  )
}
