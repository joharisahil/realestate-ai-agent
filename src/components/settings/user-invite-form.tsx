'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Pencil, Trash2, X } from 'lucide-react'
import { addTeamMemberAction, deleteManagedUserAction, updateManagedUserAction } from '@/modules/team/actions'
import type { RoleRecord } from '@/modules/roles/actions'

interface ManagedUser {
  id: string
  full_name: string
  email: string
  role: string
  role_id: string | null
  is_active: boolean
  is_available: boolean
}

export default function UserInviteForm({
  roles,
  users,
  currentUserId,
  canManageUsers,
  isSuperadmin,
  branches,
}: {
  roles: RoleRecord[]
  users: ManagedUser[]
  currentUserId: string
  canManageUsers: boolean
  isSuperadmin: boolean
  branches: Array<{ id: string; name: string }>
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', role_id: roles.find((r) => r.role_key.toLowerCase() === 'sales_agent')?.id || roles[0]?.id || '', branch_id: branches.find((branch) => branch.id)?.id || '' })
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null)
  const [editRoleId, setEditRoleId] = useState('')
  const [editIsActive, setEditIsActive] = useState(true)
  const [editBusy, setEditBusy] = useState(false)
  const [actionMessage, setActionMessage] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setMessage('')
    try {
      const result = await addTeamMemberAction(form)
      if (!result.success) { setMessage(result.error); return }
      setMessage(result.message || 'User created.')
      setForm((current) => ({ ...current, full_name: '', email: '', phone: '' }))
      router.refresh()
    } catch {
      setMessage('Could not create the user. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function openEdit(user: ManagedUser) {
    setEditingUser(user)
    const normalizedLegacyRole = user.role.toLowerCase().trim().replace(/\s+/g, '_')
    const matchingRole = roles.find((role) => role.role_key.toLowerCase().trim().replace(/\s+/g, '_') === normalizedLegacyRole)
    setEditRoleId(user.role_id || matchingRole?.id || form.role_id || roles[0]?.id || '')
    setEditIsActive(user.is_active)
    setActionMessage('')
  }

  async function saveEdit(event: React.FormEvent) {
    event.preventDefault()
    if (!editingUser) return
    setEditBusy(true)
    setActionMessage('')
    try {
      const result = await updateManagedUserAction(editingUser.id, editRoleId, editIsActive)
      if (!result.success) { setActionMessage(result.error); return }
      setEditingUser(null)
      setActionMessage(result.message || 'User updated.')
      router.refresh()
    } catch {
      setActionMessage('Could not update this user. Please try again.')
    } finally {
      setEditBusy(false)
    }
  }

  async function removeUser(user: ManagedUser) {
    if (user.id === currentUserId || !window.confirm('Are you sure you want to remove this user?')) return
    setActionMessage('')
    const result = await deleteManagedUserAction(user.id)
    if (!result.success) { setActionMessage(result.error); return }
    setActionMessage(result.message || 'User removed.')
    router.refresh()
  }

  const roleNames = new Map(roles.map((role) => [role.id, role.role_key]))
  const selectedRoleIsSuperadmin = (roleNames.get(form.role_id) || '').toLowerCase() === 'superadmin'
  const visibleRoles = roles.filter((role) => isSuperadmin || role.role_key.toLowerCase() !== 'superadmin')
  const displayRole = (user: ManagedUser) => {
    const roleKey = (user.role_id && roleNames.get(user.role_id)) || user.role
    return roleKey.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) || 'Unassigned'
  }

  return <div className="space-y-6">
    <form onSubmit={submit} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2">
      <h3 className="font-semibold text-slate-900 sm:col-span-2">Add User</h3>
      {(['full_name', 'email', 'phone'] as const).map((key) => <label key={key} className="block text-sm font-medium capitalize text-slate-700">{key.replace('_', ' ')}<input required={key !== 'phone'} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 outline-none focus:ring-2 focus:ring-blue-500" /></label>)}
      <label className="block text-sm font-medium text-slate-700">Role<select required value={form.role_id} onChange={(e) => setForm({ ...form, role_id: e.target.value, branch_id: branches[0]?.id || '' })} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:ring-2 focus:ring-blue-500">{visibleRoles.map((role) => <option key={role.id} value={role.id}>{role.role_key}</option>)}</select></label>
      {isSuperadmin && !selectedRoleIsSuperadmin && <label className="block text-sm font-medium text-slate-700">Branch<select required value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:ring-2 focus:ring-blue-500"><option value="">Select branch</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
      {isSuperadmin && selectedRoleIsSuperadmin && <p className="text-xs text-slate-500">Superadmin users are not assigned to a branch.</p>}
      {message && <p role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700 sm:col-span-2">{message}</p>}
      <div className="sm:col-span-2"><button disabled={busy || !form.role_id} className="rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{busy ? <><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Creating…</> : 'Add User'}</button></div>
    </form>

    {actionMessage && <p role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{actionMessage}</p>}
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-5"><h3 className="font-semibold text-slate-900">Organization users</h3><p className="mt-1 text-sm text-slate-500">{users.length} team member{users.length === 1 ? '' : 's'}</p></div>
      {users.length === 0 ? <p className="p-5 text-sm text-slate-500">No users found.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3 font-medium">Name</th><th className="px-5 py-3 font-medium">Email</th><th className="px-5 py-3 font-medium">Role</th><th className="px-5 py-3 font-medium">Status</th>{canManageUsers && <th className="px-5 py-3 text-right font-medium">Actions</th>}</tr></thead><tbody className="divide-y divide-slate-100">{users.map((user) => <tr key={user.id}><td className="px-5 py-3 font-medium text-slate-900">{user.full_name}{user.id === currentUserId && <span className="ml-2 text-xs font-normal text-slate-400">You</span>}</td><td className="px-5 py-3 text-slate-600">{user.email}</td><td className="px-5 py-3 text-slate-700">{displayRole(user)}</td><td className="px-5 py-3"><span className={user.is_active ? 'rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700' : 'rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600'}>{user.is_active ? (user.is_available ? 'Active · Available' : 'Active · Offline') : 'Inactive'}</span></td>{canManageUsers && <td className="px-5 py-3"><div className="flex justify-end gap-2"><button type="button" onClick={() => openEdit(user)} aria-label={`Edit ${user.full_name}`} title="Edit user" className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 hover:text-blue-700"><Pencil className="h-4 w-4" /></button>{user.id !== currentUserId && <button type="button" onClick={() => void removeUser(user)} aria-label={`Delete ${user.full_name}`} title="Delete user" className="rounded-md border border-red-200 p-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>}</div></td>}</tr>)}</tbody></table></div>}
    </section>

    {editingUser && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !editBusy) setEditingUser(null) }}>
      <form role="dialog" aria-modal="true" aria-labelledby="edit-user-title" onSubmit={saveEdit} className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between"><div><h3 id="edit-user-title" className="text-lg font-semibold text-slate-900">Edit user</h3><p className="mt-1 text-sm text-slate-500">Update role and account status.</p></div><button type="button" disabled={editBusy} onClick={() => setEditingUser(null)} aria-label="Close" className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>
        <label className="block text-sm font-medium text-slate-700">Name<input readOnly value={editingUser.full_name} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600" /></label>
        <label className="block text-sm font-medium text-slate-700">Email<input readOnly value={editingUser.email} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600" /></label>
        <label className="block text-sm font-medium text-slate-700">Role<select required value={editRoleId} onChange={(e) => setEditRoleId(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:ring-2 focus:ring-blue-500">{visibleRoles.map((role) => <option key={role.id} value={role.id}>{role.role_key}</option>)}</select></label>
        <label className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-3 text-sm font-medium text-slate-700"><span>Active account</span><input type="checkbox" checked={editIsActive} onChange={(e) => setEditIsActive(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" /></label>
        {actionMessage && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{actionMessage}</p>}
        <button disabled={editBusy || !editRoleId} className="flex w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{editBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save changes'}</button>
      </form>
    </div>}
  </div>
}

