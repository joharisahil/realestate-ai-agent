'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createOrganizationRoleAction, type RoleRecord } from '@/modules/roles/actions'

const PERMISSIONS = [
  ['can_view_leads', 'View Leads'],
  ['can_edit_leads', 'Edit Leads'],
  ['can_view_reception', 'View Reception'],
  ['can_view_reports', 'View Reports'],
  ['can_manage_users', 'Manage Users'],
] as const

export default function RolesManager({ roles }: { roles: RoleRecord[] }) {
  const router = useRouter()
  const [isCreating, setIsCreating] = useState(false)
  const [name, setName] = useState('')
  const [permissions, setPermissions] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    const result = await createOrganizationRoleAction({ name, permissions })
    if (!result.success) setError(result.error)
    else { setName(''); setPermissions({}); setIsCreating(false); router.refresh() }
    setSaving(false)
  }

  return <div className="space-y-5">
    <div className="flex justify-end"><button type="button" onClick={() => setIsCreating((value) => !value)} className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">{isCreating ? 'Close form' : 'Create New Role'}</button></div>
    {isCreating && <form onSubmit={submit} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2">
      <div className="sm:col-span-2"><h2 className="font-semibold text-slate-900">Create a role</h2><p className="mt-1 text-sm text-slate-500">Choose a name and the permissions this role needs.</p></div>
      <label className="block text-sm font-medium text-slate-700">Role name<input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:ring-2 focus:ring-blue-500" /></label>
      <fieldset className="space-y-2 sm:row-span-2"><legend className="mb-2 text-sm font-medium text-slate-700">Permissions</legend>{PERMISSIONS.map(([key, label]) => <label key={key} className="flex items-center gap-2.5 text-sm text-slate-700"><input type="checkbox" checked={permissions[key] === true} onChange={(e) => setPermissions((p) => ({ ...p, [key]: e.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />{label}<span className="text-xs text-slate-400">({key})</span></label>)}</fieldset>
      {error && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{error}</p>}
      <button disabled={saving} className="self-start rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{saving ? 'Creating…' : 'Create Role'}</button>
    </form>}
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-5"><h2 className="font-semibold text-slate-900">Organization roles</h2><p className="mt-1 text-sm text-slate-500">Permissions assigned to each role.</p></div>
      <ul className="divide-y divide-slate-100">
        {roles.map((role) => <li key={role.id} className="flex items-center justify-between gap-4 p-4">
          <div><p className="font-medium text-slate-900">{role.role_key}</p></div>
          <div className="flex flex-wrap justify-end gap-1.5">{PERMISSIONS.filter(([key]) => role.permissions?.[key]).map(([, label]) => <span key={label} className="rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-700">{label}</span>)}</div>
        </li>)}
      </ul>
    </section>
  </div>
}

