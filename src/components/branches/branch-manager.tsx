'use client'

import { FormEvent, useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Edit3, LoaderCircle, Plus, Power } from 'lucide-react'
import { createBranch, setDefaultBranch, toggleBranchActive, updateBranch, type BranchInput } from '@/modules/branches/actions'
import type { Branch } from '@/types'
import { IndiaPhoneInput } from '@/components/ui/india-phone-input'

type FormValues = {
  name: string; address: string; phone: string; map_url: string; business_days: string[]
  start: string; end: string; break_start: string; break_end: string; has_break: boolean
  meta_page_names: string; is_default: boolean; assignment_mode: 'round_robin' | 'least_busy'
}
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const DEFAULT_FORM: FormValues = { name: '', address: '', phone: '', map_url: '', business_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], start: '09:00', end: '18:00', break_start: '13:00', break_end: '14:00', has_break: true, meta_page_names: '', is_default: false, assignment_mode: 'round_robin' }

function record(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {} }
function branchToForm(branch: Branch): FormValues {
  const hours = record(branch.business_hours)
  const breaks = record(branch.break_hours)
  return {
    name: branch.name, address: branch.address || '', phone: branch.phone || '', map_url: branch.map_url || '',
    business_days: branch.business_days || [], start: typeof hours.start === 'string' ? hours.start : '09:00', end: typeof hours.end === 'string' ? hours.end : '18:00',
    break_start: typeof breaks.start === 'string' ? breaks.start : '13:00', break_end: typeof breaks.end === 'string' ? breaks.end : '14:00', has_break: !!breaks.start && !!breaks.end,
    meta_page_names: (branch.meta_page_names || []).join(', '), is_default: branch.is_default, assignment_mode: branch.assignment_mode,
  }
}
function toInput(form: FormValues): BranchInput {
  return {
    name: form.name, address: form.address || null, phone: form.phone || null, map_url: form.map_url || null,
    business_days: form.business_days, business_hours: { start: form.start, end: form.end },
    break_hours: form.has_break ? { start: form.break_start, end: form.break_end } : null,
    meta_page_names: form.meta_page_names.split(',').map(value => value.trim()).filter(Boolean),
    is_default: form.is_default, assignment_mode: form.assignment_mode,
  }
}

export default function BranchManager({ initialBranches }: { initialBranches: Branch[] }) {
  const router = useRouter()
  const [branches, setBranches] = useState(initialBranches)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormValues>(DEFAULT_FORM)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [nameError, setNameError] = useState('')
  const [pending, startTransition] = useTransition()

  useEffect(() => setBranches(initialBranches), [initialBranches])

  function startCreate() { setEditingId(null); setForm(DEFAULT_FORM); setMessage(null); setNameError('') }
  function startEdit(branch: Branch) { setEditingId(branch.id); setForm(branchToForm(branch)); setMessage(null); setNameError('') }
  function updateField<K extends keyof FormValues>(key: K, value: FormValues[K]) { setForm(previous => ({ ...previous, [key]: value })) }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage(null)
    const trimmedName = form.name.trim()
    const duplicateName = branches.some(branch => branch.id !== editingId && branch.name.trim() === trimmedName)
    if (duplicateName) {
      setNameError('A branch with this name already exists. Please choose a different name.')
      return
    }
    setNameError('')
    startTransition(async () => {
      const result = editingId ? await updateBranch(editingId, toInput(form)) : await createBranch(toInput(form))
      if (!result.success) {
        if (result.error.toLowerCase().includes('branch with this name')) setNameError(result.error)
        else setMessage({ ok: false, text: result.error })
        return
      }
      setMessage({ ok: true, text: result.message || 'Saved branch.' })
      router.refresh()
      if (!editingId) { setForm(DEFAULT_FORM); setEditingId(null) }
    })
  }

  function runAction(action: () => Promise<{ success: boolean; error?: string; message?: string }>) {
    startTransition(async () => {
      const result = await action()
      setMessage({ ok: result.success, text: result.success ? result.message || 'Branch updated.' : result.error || 'Could not update branch.' })
      if (result.success) router.refresh()
    })
  }

  return <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(20rem,.9fr)]">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">{editingId ? 'Edit branch' : 'Create branch'}</h2><p className="mt-1 text-sm text-slate-500">Manage branch operations and routing defaults.</p></div>{editingId && <button type="button" onClick={startCreate} className="text-sm font-medium text-blue-600">New branch</button>}</div>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium text-slate-700">Branch name<input required value={form.name} onChange={e => { updateField('name', e.target.value); setNameError('') }} aria-invalid={Boolean(nameError)} className={`mt-1 block w-full rounded-lg border px-3 py-2 text-slate-900 ${nameError ? 'border-red-300' : 'border-slate-300'}`} />{nameError && <span role="alert" className="mt-1 block text-xs font-normal text-red-600">{nameError}</span>}</label>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Phone<span className="mt-1 block"><IndiaPhoneInput value={form.phone} onChange={phone => updateField('phone', phone)} inputClassName="min-w-0 flex-1 bg-transparent px-3 py-2 text-slate-900 outline-none" /></span></label><label className="text-sm font-medium text-slate-700">Map URL<input type="url" value={form.map_url} onChange={e => updateField('map_url', e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900" /></label></div>
        <label className="block text-sm font-medium text-slate-700">Address<textarea rows={2} value={form.address} onChange={e => updateField('address', e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900" /></label>
        <fieldset><legend className="mb-2 text-sm font-medium text-slate-700">Business days</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{DAYS.map(day => <label key={day} className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={form.business_days.includes(day)} onChange={e => updateField('business_days', e.target.checked ? [...form.business_days, day] : form.business_days.filter(value => value !== day))} className="rounded border-slate-300 text-blue-600" />{day.slice(0, 3)}</label>)}</div></fieldset>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Opening time<input type="time" required value={form.start} onChange={e => updateField('start', e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900" /></label><label className="text-sm font-medium text-slate-700">Closing time<input type="time" required value={form.end} onChange={e => updateField('end', e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900" /></label></div>
        <fieldset className="rounded-xl border border-slate-200 p-3"><label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={form.has_break} onChange={e => updateField('has_break', e.target.checked)} className="rounded border-slate-300 text-blue-600" />Configure break hours</label>{form.has_break && <div className="mt-3 grid gap-4 sm:grid-cols-2"><label className="text-sm text-slate-600">Break start<input type="time" value={form.break_start} onChange={e => updateField('break_start', e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900" /></label><label className="text-sm text-slate-600">Break end<input type="time" value={form.break_end} onChange={e => updateField('break_end', e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900" /></label></div>}</fieldset>
        <div className="block text-sm font-medium text-slate-700">Meta page names <span className="font-normal text-slate-400">(press Enter or comma to add)</span><input value={form.meta_page_names} onChange={e => updateField('meta_page_names', e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && form.meta_page_names.trim() && !form.meta_page_names.trim().endsWith(',')) { e.preventDefault(); updateField('meta_page_names', `${form.meta_page_names.trim()}, `) } }} placeholder="Facebook page name or ID" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900" /><div className="mt-2 flex flex-wrap gap-2">{form.meta_page_names.split(',').map(value => value.trim()).filter(Boolean).map((value, index) => <span key={`${value}-${index}`} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">{value}<button type="button" aria-label={`Remove ${value}`} onClick={() => updateField('meta_page_names', form.meta_page_names.split(',').map(item => item.trim()).filter((_, itemIndex) => itemIndex !== index).join(', '))} className="ml-1 text-blue-500 hover:text-blue-900">×</button></span>)}</div></div>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Assignment mode<select value={form.assignment_mode} onChange={e => updateField('assignment_mode', e.target.value as FormValues['assignment_mode'])} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"><option value="round_robin">Round robin</option><option value="least_busy">Least busy</option></select></label><label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700"><input type="checkbox" checked={form.is_default} onChange={e => updateField('is_default', e.target.checked)} className="rounded border-slate-300 text-blue-600" />Set as default branch</label></div>
        {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}
        <button disabled={pending} className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">{pending ? <><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Saving…</> : editingId ? 'Save changes' : <><Plus className="mr-1 inline h-4 w-4" />Create branch</>}</button>
      </form>
    </section>
    <section className="space-y-3"><h2 className="text-lg font-semibold text-slate-900">Organization branches</h2>{branches.map(branch => <article key={branch.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-slate-900">{branch.name} {branch.is_default && <span className="ml-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">Default</span>}</h3><p className="mt-1 text-xs text-slate-500">{branch.is_active ? 'Active' : 'Inactive'} · {branch.assignment_mode === 'least_busy' ? 'Least busy' : 'Round robin'}</p></div><div className="flex gap-1"><button type="button" title="Edit branch" onClick={() => startEdit(branch)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-blue-600"><Edit3 className="h-4 w-4" /></button><button type="button" title={branch.is_active ? 'Deactivate branch' : 'Activate branch'} onClick={() => runAction(() => toggleBranchActive(branch.id, !branch.is_active))} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Power className="h-4 w-4" /></button>{!branch.is_default && <button type="button" title="Set default branch" onClick={() => runAction(() => setDefaultBranch(branch.id))} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-blue-600"><Check className="h-4 w-4" /></button>}</div></div><p className="mt-3 line-clamp-2 text-sm text-slate-600">{branch.address || 'No address configured'}</p><p className="mt-2 text-xs text-slate-500">Pages: {branch.meta_page_names?.join(', ') || 'None mapped'}</p></article>)}{!branches.length && <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">No branches have been created yet.</p>}</section>
  </div>
}
