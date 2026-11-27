'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  Users, UserCheck, Shield, Phone, Mail, Plus, Search,
  RefreshCw, Check, X, ShieldAlert, ToggleLeft, ToggleRight, UserPlus
} from 'lucide-react'
import {
  getOrgMembersAction,
  toggleAvailabilityAction,
  updateMemberRoleAction,
  addTeamMemberAction
} from '@/modules/team/actions'
import type { Profile } from '@/types'

export default function TeamPage() {
  const [members, setMembers] = useState<Profile[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null)

  // Filtering
  const [search, setSearch] = useState<string>('')
  const [roleFilter, setRoleFilter] = useState<string>('all')

  // Modals & States
  const [showInviteModal, setShowInviteModal] = useState<boolean>(false)
  const [inviteLoading, setInviteLoading] = useState<boolean>(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [inviteSuccessMsg, setInviteSuccessMsg] = useState<string | null>(null)

  // Invite Form fields
  const [newName, setNewName] = useState<string>('')
  const [newEmail, setNewEmail] = useState<string>('')
  const [newPhone, setNewPhone] = useState<string>('')
  const [newRole, setNewRole] = useState<'admin' | 'sales_manager' | 'sales_agent' | 'field_executive' | 'social_media_manager'>('sales_agent')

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
        .select('role')
        .eq('id', user.id)
        .single() as { data: { role: string } | null }
      
      if (profile) setCurrentUserRole(profile.role)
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

  // Handle Role Change Dropdown
  const handleRoleChange = async (memberId: string, role: any) => {
    const res = await updateMemberRoleAction(memberId, role)
    if (res.success) {
      setMembers(prev => prev.map(m => m.id === memberId ? { ...m, role } : m))
      setFeedback({ success: true, msg: 'User role updated successfully!' })
    } else {
      setFeedback({ success: false, msg: res.error })
    }
  }

  // Handle Invite Form Submission
  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setInviteLoading(true)
    setInviteError(null)
    setInviteSuccessMsg(null)

    const res = await addTeamMemberAction({
      full_name: newName,
      email: newEmail,
      phone: newPhone,
      role: newRole
    })

    if (res.success) {
      setInviteSuccessMsg(res.message || 'Invited successfully!')
      // Clear inputs
      setNewName('')
      setNewEmail('')
      setNewPhone('')
      setNewRole('sales_agent')
      // Refresh local data list
      const teamRes = await getOrgMembersAction()
      if (teamRes.success) setMembers(teamRes.data)
    } else {
      setInviteError(res.error)
    }
    setInviteLoading(false)
  }

  // Role Formatter Labels & Colors
  const formatRole = (role: string) => {
    const map: Record<string, { label: string; style: string }> = {
      admin: { label: 'Admin / Owner', style: 'bg-rose-100 border-rose-200 text-rose-700' },
      sales_manager: { label: 'Sales Manager', style: 'bg-violet-100 border-violet-200 text-violet-700' },
      sales_agent: { label: 'Sales Agent', style: 'bg-green-100 border-green-200 text-green-700' },
      field_executive: { label: 'Field Representative', style: 'bg-cyan-100 border-cyan-200 text-cyan-700' },
      social_media_manager: { label: 'Social Media Expert', style: 'bg-amber-100 border-amber-200 text-amber-700' }
    }
    return map[role] || { label: role, style: 'bg-slate-100 border-slate-200 text-slate-700' }
  }

  // Filters members list
  const filteredMembers = members.filter((member) => {
    const matchesSearch = member.full_name.toLowerCase().includes(search.toLowerCase()) ||
                          member.email.toLowerCase().includes(search.toLowerCase()) ||
                          (member.phone && member.phone.includes(search))
    const matchesRole = roleFilter === 'all' || member.role === roleFilter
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
          <p className="text-slate-500 text-sm mt-0.5">Manage agents, access controls, and routing parameters</p>
        </div>

        {['admin', 'sales_manager'].includes(currentUserRole || '') && (
          <button
            onClick={() => {
              setInviteError(null)
              setInviteSuccessMsg(null)
              setShowInviteModal(true)
            }}
            className="gradient-brand px-4 py-2.5 rounded-xl font-bold text-xs text-white shadow shadow-rose-500/25 flex items-center gap-1.5 hover:scale-102 active:scale-98 transition-all shrink-0 w-full sm:w-auto justify-center"
          >
            <UserPlus className="w-4 h-4" />
            Add Team Member
          </button>
        )}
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
            const roleDetails = formatRole(member.role)
            const isEditingSelf = currentUserId === member.id
            const canEdit = isEditingSelf || ['admin', 'sales_manager'].includes(currentUserRole || '')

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
                    </div>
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

                    {/* Role upgrade option (Admin only) */}
                    {currentUserRole === 'admin' && !isEditingSelf && (
                      <select
                        value={member.role}
                        onChange={(e) => handleRoleChange(member.id, e.target.value as any)}
                        className="bg-zinc-950 border border-zinc-850 rounded-lg py-1 px-2 text-[10px] font-semibold text-slate-500 focus:outline-none"
                      >
                        <option value="admin">Owner / Admin</option>
                        <option value="sales_manager">Sales Manager</option>
                        <option value="sales_agent">Sales Agent</option>
                        <option value="field_executive">Field Rep</option>
                        <option value="social_media_manager">Social Specialist</option>
                      </select>
                    )}
                  </div>
                </div>

              </div>
            )
          })}
        </div>
      )}

      {/* ── Invite / Create Member Modal Overlay ───────────────── */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setShowInviteModal(false)}
          />
          
          <div className="glass-card max-w-md w-full rounded-2xl p-6 sm:p-7 border border-zinc-800/80 shadow-2xl relative z-10 space-y-5">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-bold text-slate-900">Create Team Member</h2>
              <button
                onClick={() => setShowInviteModal(false)}
                className="w-7 h-7 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inviteError && (
              <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs flex gap-2 font-semibold">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{inviteError}</span>
              </div>
            )}

            {inviteSuccessMsg && (
              <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400 text-xs space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Check className="w-4 h-4" /> User Registered Successfully!
                </p>
                <p className="text-[10px] text-slate-500 select-all font-mono break-all leading-normal bg-zinc-950 p-2 rounded mt-1 border border-zinc-900">
                  {inviteSuccessMsg}
                </p>
              </div>
            )}

            <form onSubmit={handleInviteSubmit} className="space-y-4">
              {/* Full Name */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Priyesh Varma"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="input-field"
                />
              </div>

              {/* Email */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="e.g. agent@estateflow.in"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="input-field"
                />
              </div>

              {/* Phone */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Phone number (with Country Code)</label>
                <input
                  type="tel"
                  required
                  placeholder="e.g. +919876543210"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="input-field"
                />
              </div>

              {/* Role */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Assigned Role</label>
                <select
                  value={newRole}
                  onChange={(e: any) => setNewRole(e.target.value)}
                  className="bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm text-slate-700 focus:outline-none focus:ring-1 focus:ring-rose-500 w-full"
                >
                  <option value="sales_agent">Sales Agent</option>
                  <option value="sales_manager">Sales Manager</option>
                  <option value="field_executive">Field Representative</option>
                  <option value="social_media_manager">Social Media Manager</option>
                  <option value="admin">Owner / Administrator</option>
                </select>
              </div>

              {/* Submit btn */}
              <button
                type="submit"
                disabled={inviteLoading}
                className="w-full py-3.5 rounded-xl font-bold text-sm gradient-brand text-white shadow hover:opacity-95 active:scale-98 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {inviteLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                Confirm and Create User
              </button>
            </form>
          </div>
        </div>
      )}

    </div>
  )
}
