'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import {
  Users, UserCheck, Phone, Mail, Search,
  RefreshCw, X, ToggleLeft, ToggleRight
} from 'lucide-react'
import {
  getOrgMembersAction,
  toggleAvailabilityAction,
  type TeamMember
} from '@/modules/team/actions'
import { isManagerLike } from '@/lib/permissions'

export default function TeamPage({ showBranchLabel = false }: { showBranchLabel?: boolean }) {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null)

  // Filtering
  const [search, setSearch] = useState<string>('')
  const [roleFilter, setRoleFilter] = useState<string>('all')

  // Feedback notifications
  const [feedback, setFeedback] = useState<{ success: boolean; msg: string } | null>(null)

  const loadTeamData = async () => {
    setLoading(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      setCurrentUserId(user.id)
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, role_id')
        .eq('id', user.id)
        .single() as { data: { role: string; role_id: string | null } | null }

      const { data: assignedRole } = profile?.role_id
        ? await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
        : { data: null }
      
      if (profile) setCurrentUserRole(assignedRole?.role_key || profile.role)
    }

    const res = await getOrgMembersAction()
    if (res.success) {
      setMembers(res.data)
    } else {
      setFeedback({ success: false, msg: res.error })
    }
    setLoading(false)
  }

  useEffect(() => {
    loadTeamData()
  }, [])

  // Handle Availability Toggle Switch
  const handleToggleAvailability = async (memberId: string, currentVal: boolean) => {
    const res = await toggleAvailabilityAction(memberId, !currentVal)
    if (res.success) {
      setMembers(prev => prev.map(m => m.id === memberId ? { ...m, is_available: !currentVal } : m))
      setFeedback({ success: true, msg: 'Availability status toggled successfully!' })
    } else {
      setFeedback({ success: false, msg: res.error })
    }
  }

  // Role Formatter Labels & Colors
  const formatRole = (role: string) => {
    const normalizedRole = role.toLowerCase().trim().replace(/\s+/g, '_')
    const map: Record<string, { label: string; style: string }> = {
      admin: { label: 'Admin / Owner', style: 'bg-rose-100 border-rose-200 text-rose-700' },
      sales_manager: { label: 'Sales Manager', style: 'bg-violet-100 border-violet-200 text-violet-700' },
      sales_agent: { label: 'Sales Agent', style: 'bg-green-100 border-green-200 text-green-700' },
      field_executive: { label: 'Field Representative', style: 'bg-cyan-100 border-cyan-200 text-cyan-700' },
      social_media_manager: { label: 'Social Media Expert', style: 'bg-amber-100 border-amber-200 text-amber-700' }
    }
    const label = role.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
    return map[normalizedRole] || { label, style: 'bg-slate-100 border-slate-200 text-slate-700' }
  }

  // Filters members list
  const filteredMembers = members.filter((member) => {
    const matchesSearch = member.full_name.toLowerCase().includes(search.toLowerCase()) ||
                          member.email.toLowerCase().includes(search.toLowerCase()) ||
                          (member.phone && member.phone.includes(search))
    const normalizedRole = (member.assigned_role_key || member.role).toLowerCase().trim().replace(/\s+/g, '_')
    const matchesRole = roleFilter === 'all' || normalizedRole === roleFilter
    return matchesSearch && matchesRole
  })

  // Quick stats calculations
  const totalCount = members.length
  const activeCount = members.filter(m => m.is_available).length
  const offlineCount = totalCount - activeCount

  return (
    <div className="animate-fade-in-up space-y-6">
      
      {/* Decorative aura background */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 rounded-full bg-rose-500/10 blur-[130px] pointer-events-none" />

      {/* ── Header ────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Team Registry</h1>
          <p className="text-slate-500 text-sm mt-0.5">View team members, call availability, and routing status</p>
        </div>

      </div>

      {/* ── Metrics Stat Cards ────────────────────────────────── */}
      <div className="grid grid-cols-3 gap-3.5">
        <div className="stat-card">
          <p className="text-slate-500 text-[10px] uppercase font-bold tracking-wider mb-1">Total Members</p>
          <p className="text-2xl font-extrabold text-slate-900">{totalCount}</p>
          <div className="absolute top-3 right-3 text-zinc-800">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="stat-card">
          <p className="text-slate-500 text-[10px] uppercase font-bold tracking-wider mb-1">Active Agents</p>
          <p className="text-2xl font-extrabold text-emerald-400">{activeCount}</p>
          <div className="absolute top-3 right-3 text-emerald-950">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="stat-card">
          <p className="text-slate-500 text-[10px] uppercase font-bold tracking-wider mb-1">Offline</p>
          <p className="text-2xl font-extrabold text-zinc-450">{offlineCount}</p>
          <div className="absolute top-3 right-3 text-zinc-900">
            <X className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* ── Filters & Controls ────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            type="text"
            placeholder="Search by name, email, phone number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input-field pl-10"
          />
        </div>

        {/* Role Filter */}
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="bg-white border border-slate-300 rounded-xl px-4 py-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        >
          <option value="all">All Roles</option>
          <option value="admin">Owner / Admin</option>
          <option value="sales_manager">Sales Manager</option>
          <option value="sales_agent">Sales Agent</option>
          <option value="field_executive">Field Representative</option>
          <option value="social_media_manager">Social Media Manager</option>
        </select>
      </div>

      {/* Feedback alerts */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-xs font-semibold ${
            feedback.success
              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-450'
              : 'bg-red-500/10 border-red-500/20 text-red-450'
          }`}
        >
          <span>{feedback.msg}</span>
          <button onClick={() => setFeedback(null)} className="text-slate-500 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ── Cards Grid ────────────────────────────────────────── */}
      {loading ? (
        <div className="glass-card rounded-2xl p-10 flex flex-col items-center justify-center gap-3">
          <RefreshCw className="w-8 h-8 text-zinc-750 animate-spin" />
          <p className="text-slate-500 text-sm">Fetching team data profiles...</p>
        </div>
      ) : filteredMembers.length === 0 ? (
        <div className="glass-card rounded-2xl p-8 text-center text-slate-500 text-sm">
          No team members match your filter query.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredMembers.map((member) => {
            const routingRoleKey = member.role.toLowerCase().trim().replace(/[\s-]+/g, '_')
            const isRoutableAgent = ['sales_agent', 'sales_manager', 'admin', 'field_executive'].includes(routingRoleKey)
            const roleDetails = formatRole(member.assigned_role_name || member.assigned_role_key || member.role)
            const isEditingSelf = currentUserId === member.id
            const canEdit = isEditingSelf || isManagerLike(currentUserRole)
            const canViewReports = ['superadmin', 'admin', 'sales_manager'].includes((currentUserRole || '').toLowerCase())

            return (
              <div
                key={member.id}
                className="glass-card bg-white border border-slate-200 shadow-sm rounded-xl p-5 flex flex-col justify-between gap-5 relative overflow-hidden group hover:border-slate-300 transition-all duration-200"
              >
                {/* Visual Glow */}
                <div className="absolute inset-0 bg-gradient-to-br from-zinc-800/5 to-transparent pointer-events-none" />

                {/* Top Info Layout */}
                <div className="flex gap-4">
                  {/* Avatar block */}
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-rose-500/10 to-amber-500/10 border border-zinc-850 flex items-center justify-center font-bold text-lg text-rose-400 uppercase shrink-0">
                    {member.full_name.charAt(0)}
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900 truncate">{member.full_name}</h2>
                      {isEditingSelf && (
                        <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600">
                          You
                        </span>
                      )}
                    </div>
                    
                    {/* Role badge */}
                    <div className="flex">
                      <span className={`status-badge shrink-0 px-2 py-0.5 border text-[10px] rounded-lg ${roleDetails.style}`}>
                        {roleDetails.label}
                      </span>
                      {showBranchLabel && <span className="ml-1.5 shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                        {member.branch_name || 'No branch'}
                      </span>}
                      {isRoutableAgent && <span className="ml-1.5 shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                        Priority #{member.routing_priority || 1}
                      </span>}
                    </div>
                    {canViewReports && <Link href={`/team/${member.id}`} className="mt-2 inline-flex text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline">View Report</Link>}
                  </div>
                </div>

                {/* Contact Indicators & Availability Controls */}
                <div className="border-t border-zinc-850/60 pt-4 flex flex-col gap-3">
                  <div className="space-y-1 text-xs text-slate-500 font-medium">
                    <div className="flex items-center gap-2 truncate">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <a href={`mailto:${member.email}`} className="hover:text-rose-400 transition-colors truncate">
                        {member.email}
                      </a>
                    </div>
                    {member.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <a href={`tel:${member.phone}`} className="hover:text-rose-400 transition-colors">
                          {member.phone}
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Operational Settings Dashboard Controls */}
                  <div className="border-t border-zinc-900/60 pt-3 flex justify-between items-center gap-4">
                    {/* Active routing availability status */}
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => canEdit && handleToggleAvailability(member.id, member.is_available)}
                        disabled={!canEdit}
                        className={`text-slate-500 focus:outline-none transition-colors ${
                          canEdit ? 'hover:text-white cursor-pointer' : 'opacity-50 cursor-not-allowed'
                        }`}
                      >
                        {member.is_available ? (
                          <ToggleRight className="w-7 h-7 text-emerald-450" />
                        ) : (
                          <ToggleLeft className="w-7 h-7 text-zinc-650" />
                        )}
                      </button>
                      <div>
                        <p className="text-[11px] font-bold text-slate-700">Call Routing</p>
                        <p className="text-[9px] text-slate-500">
                          {member.is_available ? 'Available (Online)' : 'Paused (Offline)'}
                        </p>
                      </div>
                    </div>

                  </div>
                </div>

              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
