'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Pencil, Trash2, X } from 'lucide-react'
import { addTeamMemberAction, deleteManagedUserAction, updateManagedUserAction } from '@/modules/team/actions'
import type { RoleRecord } from '@/modules/roles/actions'
import { IndiaPhoneInput } from '@/components/ui/india-phone-input'

interface ManagedUser {
  id: string
  full_name: string
  email: string
  role: string
  role_id: string | null
  phone: string | null
  is_active: boolean
  is_available: boolean
  branch_id: string | null
  branch_name: string | null
}

function isSuperadminRole(role: RoleRecord) {
  const roleKey = role.role_key.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const permissions = role.permissions as Record<string, unknown> | null
  return roleKey === 'superadmin' || permissions?.is_superadmin === true ||
    permissions?.superadmin === true || permissions?.can_manage_all_branches === true
}

export default function UserInviteForm({
  roles,
  users,
  currentUserId,
  canManageUsers,
  isSuperadmin,
  branches,
  creatorBranchId,
  showBranchLabel,
}: {
  roles: RoleRecord[]
  users: ManagedUser[]
  currentUserId: string
  canManageUsers: boolean
  isSuperadmin: boolean
  branches: Array<{ id: string; name: string }>
  creatorBranchId: string | null
  showBranchLabel: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [emailError, setEmailError] = useState('')
  const [phoneError, setPhoneError] = useState('')
  const initialVisibleRoles = roles.filter(role => isSuperadmin || !isSuperadminRole(role))
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', role_id: initialVisibleRoles.find((r) => r.role_key.toLowerCase() === 'sales_agent')?.id || initialVisibleRoles[0]?.id || '', branch_id: creatorBranchId || branches[0]?.id || '' })
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null)
  const [editRoleId, setEditRoleId] = useState('')
  const [editBranchId, setEditBranchId] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editEmailError, setEditEmailError] = useState('')
  const [editPhoneError, setEditPhoneError] = useState('')
  const [editIsActive, setEditIsActive] = useState(true)
  const [editBusy, setEditBusy] = useState(false)
  const [actionMessage, setActionMessage] = useState('')

  function userHasSuperadminRole(user: ManagedUser) {
    const roleKey = (user.role_id && roles.find(role => role.id === user.role_id)?.role_key) || user.role
    const role = roles.find(item => item.role_key.trim().toLowerCase().replace(/[\s-]+/g, '_') === roleKey.trim().toLowerCase().replace(/[\s-]+/g, '_'))
    return role ? isSuperadminRole(role) : roleKey.trim().toLowerCase().replace(/[\s-]+/g, '_') === 'superadmin'
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setMessage(''); setEmailError(''); setPhoneError('')
    try {
      const result = await addTeamMemberAction(form)
      if (!result.success) {
        setMessage(result.error)
        if (result.error.toLowerCase().includes('email')) setEmailError(result.error)
        if (result.error.toLowerCase().includes('phone')) setPhoneError(result.error)
        return
      }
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
    if (!isSuperadmin && userHasSuperadminRole(user)) return
    setEditingUser(user)
    const normalizedLegacyRole = user.role.toLowerCase().trim().replace(/\s+/g, '_')
    const matchingRole = roles.find((role) => role.role_key.toLowerCase().trim().replace(/\s+/g, '_') === normalizedLegacyRole)
    setEditRoleId(user.role_id || matchingRole?.id || form.role_id || roles[0]?.id || '')
    setEditBranchId(user.branch_id || creatorBranchId || branches[0]?.id || '')
    setEditEmail(user.email || '')
    setEditPhone(user.phone || '')
    setEditEmailError('')
    setEditPhoneError('')
    setEditIsActive(user.is_active)
    setActionMessage('')
  }

  async function saveEdit(event: React.FormEvent) {
    event.preventDefault()
    if (!editingUser) return
    setEditBusy(true)
    setActionMessage('')
    setEditEmailError('')
    setEditPhoneError('')
    try {
      const result = await updateManagedUserAction(editingUser.id, editRoleId, editIsActive, editPhone, editEmail, editBranchId)
      if (!result.success) {
        setActionMessage(result.error)
        if (result.error.toLowerCase().includes('email')) setEditEmailError(result.error)
        if (result.error.toLowerCase().includes('phone')) setEditPhoneError(result.error)
        return
      }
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
  const visibleRoles = roles.filter((role) => isSuperadmin || !isSuperadminRole(role))
  const roleIsSuperadminById = (roleId: string) => {
    const role = roles.find(item => item.id === roleId)
    return role ? isSuperadminRole(role) : false
  }
  const selectedRoleIsSuperadmin = roleIsSuperadminById(form.role_id)
  const selectedEditRoleIsSuperadmin = roleIsSuperadminById(editRoleId)
  const initialBranchForRoleChange = creatorBranchId || branches[0]?.id || ''
  const displayRole = (user: ManagedUser) => {
    const roleKey = (user.role_id && roleNames.get(user.role_id)) || user.role
    return roleKey.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) || 'Unassigned'
  }

  return <div className="space-y-6">
    <form onSubmit={submit} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2">
      <h3 className="font-semibold text-slate-900 sm:col-span-2">Add User</h3>
      {(['full_name', 'email'] as const).map((key) => <label key={key} className="block text-sm font-medium capitalize text-slate-700">{key.replace('_', ' ')}<input required type={key === 'email' ? 'email' : 'text'} value={form[key]} onChange={(e) => { setForm({ ...form, [key]: e.target.value }); if (key === 'email') setEmailError('') }} aria-invalid={key === 'email' ? Boolean(emailError) : undefined} className={`mt-1.5 w-full rounded-lg border px-3 py-2.5 text-slate-900 outline-none focus:ring-2 focus:ring-blue-500 ${key === 'email' && emailError ? 'border-red-300' : 'border-slate-300'}`} />{key === 'email' && emailError && <span role="alert" className="mt-1 block text-xs font-normal text-red-600">{emailError}</span>}</label>)}
      <label className="block text-sm font-medium text-slate-700">Phone<IndiaPhoneInput value={form.phone} onChange={(phone) => { setForm({ ...form, phone }); setPhoneError('') }} ariaInvalid={Boolean(phoneError)} inputClassName="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-slate-900 outline-none" />{phoneError && <span role="alert" className="mt-1 block text-xs font-normal text-red-600">{phoneError}</span>}</label>
      <label className="block text-sm font-medium text-slate-700">Role<select required value={form.role_id} onChange={(e) => { const nextRoleId = e.target.value; const nextIsSuperadmin = roleIsSuperadminById(nextRoleId); setForm({ ...form, role_id: nextRoleId, branch_id: nextIsSuperadmin ? '' : form.branch_id || initialBranchForRoleChange }) }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:ring-2 focus:ring-blue-500">{visibleRoles.map((role) => <option key={role.id} value={role.id}>{role.role_key}</option>)}</select></label>
      {!selectedRoleIsSuperadmin && <label className="block text-sm font-medium text-slate-700">Branch<select required value={form.branch_id} disabled={!isSuperadmin} onChange={(e) => setForm({ ...form, branch_id: e.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-500"><option value="">Select branch</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
      {selectedRoleIsSuperadmin && <p className="text-sm text-slate-600 sm:col-span-2">All Branches (Organization-wide)</p>}
      {message && <p role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700 sm:col-span-2">{message}</p>}
      <div className="sm:col-span-2"><button disabled={busy || !form.role_id} className="rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{busy ? <><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Creating…</> : 'Add User'}</button></div>
    </form>

    {actionMessage && <p role="status" className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{actionMessage}</p>}
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-5"><h3 className="font-semibold text-slate-900">Organization users</h3><p className="mt-1 text-sm text-slate-500">{users.length} team member{users.length === 1 ? '' : 's'}</p></div>
    {users.length === 0 ? <p className="p-5 text-sm text-slate-500">No users found.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3 font-medium">Name</th><th className="px-5 py-3 font-medium">Email</th>{showBranchLabel && <th className="px-5 py-3 font-medium">Branch</th>}<th className="px-5 py-3 font-medium">Role</th><th className="px-5 py-3 font-medium">Status</th>{canManageUsers && <th className="px-5 py-3 text-right font-medium">Actions</th>}</tr></thead><tbody className="divide-y divide-slate-100">{users.map((user) => <tr key={user.id}><td className="px-5 py-3 font-medium text-slate-900">{user.full_name}{user.id === currentUserId && <span className="ml-2 text-xs font-normal text-slate-400">You</span>}</td><td className="px-5 py-3 text-slate-600">{user.email}</td>{showBranchLabel && <td className="px-5 py-3"><span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">{userHasSuperadminRole(user) ? 'All Branches' : user.branch_name || 'No branch'}</span></td>}<td className="px-5 py-3 text-slate-700">{displayRole(user)}</td><td className="px-5 py-3"><span className={user.is_active ? 'rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700' : 'rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600'}>{user.is_active ? (user.is_available ? 'Active · Available' : 'Active · Offline') : 'Inactive'}</span></td>{canManageUsers && <td className="px-5 py-3"><div className="flex justify-end gap-2">{(isSuperadmin || !userHasSuperadminRole(user)) && <button type="button" onClick={() => openEdit(user)} aria-label={`Edit ${user.full_name}`} title="Edit user" className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 hover:text-blue-700"><Pencil className="h-4 w-4" /></button>}{user.id !== currentUserId && (isSuperadmin || !userHasSuperadminRole(user)) && <button type="button" onClick={() => void removeUser(user)} aria-label={`Delete ${user.full_name}`} title="Delete user" className="rounded-md border border-red-200 p-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>}</div></td>}</tr>)}</tbody></table></div>}
    </section>

    {editingUser && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !editBusy) setEditingUser(null) }}>
      <form role="dialog" aria-modal="true" aria-labelledby="edit-user-title" onSubmit={saveEdit} className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between"><div><h3 id="edit-user-title" className="text-lg font-semibold text-slate-900">Edit user</h3><p className="mt-1 text-sm text-slate-500">Update role and account status.</p></div><button type="button" disabled={editBusy} onClick={() => setEditingUser(null)} aria-label="Close" className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>
        <label className="block text-sm font-medium text-slate-700">Name<input readOnly value={editingUser.full_name} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600" /></label>
        <label className="block text-sm font-medium text-slate-700">Email<input type="email" required value={editEmail} onChange={(event) => { setEditEmail(event.target.value); setEditEmailError('') }} aria-invalid={Boolean(editEmailError)} className={`mt-1.5 w-full rounded-lg border px-3 py-2.5 text-slate-900 focus:ring-2 focus:ring-blue-500 ${editEmailError ? 'border-red-300' : 'border-slate-300'}`} />{editEmailError && <span role="alert" className="mt-1 block text-xs font-normal text-red-600">{editEmailError}</span>}</label>
        <label className="block text-sm font-medium text-slate-700">Phone<IndiaPhoneInput value={editPhone} onChange={(phone) => { setEditPhone(phone); setEditPhoneError('') }} ariaInvalid={Boolean(editPhoneError)} inputClassName="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-slate-900 outline-none" />{editPhoneError && <span role="alert" className="mt-1 block text-xs font-normal text-red-600">{editPhoneError}</span>}</label>
        <label className="block text-sm font-medium text-slate-700">Role<select required value={editRoleId} onChange={(event) => { const nextRoleId = event.target.value; setEditRoleId(nextRoleId); if (roleIsSuperadminById(nextRoleId)) setEditBranchId(''); else setEditBranchId((current) => current || editingUser.branch_id || creatorBranchId || branches[0]?.id || '') }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:ring-2 focus:ring-blue-500">{visibleRoles.map((role) => <option key={role.id} value={role.id}>{role.role_key}</option>)}</select></label>
        {!selectedEditRoleIsSuperadmin && <label className="block text-sm font-medium text-slate-700">Branch<select required value={editBranchId} disabled={!isSuperadmin} onChange={(event) => setEditBranchId(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-500"><option value="">Select branch</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
        {selectedEditRoleIsSuperadmin && <p className="text-sm text-slate-600">All Branches (Organization-wide)</p>}
        <label className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-3 text-sm font-medium text-slate-700"><span>Active account</span><input type="checkbox" checked={editIsActive} onChange={(e) => setEditIsActive(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" /></label>
        {actionMessage && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{actionMessage}</p>}
        <button disabled={editBusy || !editRoleId} className="flex w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{editBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save changes'}</button>
      </form>
    </div>}
  </div>
}

