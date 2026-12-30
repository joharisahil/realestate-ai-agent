'use client'

import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import {
  User, Phone, Mail, MapPin, IndianRupee,
  X, Loader2, ChevronDown, CheckCircle2,
} from 'lucide-react'
import { createLeadAction, searchReferrerLeads, type ReferrerLeadSearchResult } from '@/modules/leads/actions'
import { createLeadSchema, type CreateLeadInput } from '@/modules/leads/schemas'
import { cn } from '@/lib/utils'

const SOURCES = [
  { value: 'manual', label: '✍️ Manual Entry' },
  { value: 'facebook', label: '📘 Facebook' },
  { value: 'instagram', label: '📸 Instagram' },
  { value: 'whatsapp', label: '💬 WhatsApp' },
  { value: 'website', label: '🌐 Website' },
  { value: 'magicbricks', label: '🏠 MagicBricks' },
  { value: 'housing', label: '🏡 Housing.com' },
  { value: '99acres', label: '🔑 99acres' },
  { value: 'referral', label: '🤝 Referral' },
]

const PRIORITIES = [
  { value: 'low', label: 'Low', color: 'text-slate-500' },
  { value: 'medium', label: 'Medium', color: 'text-amber-400' },
  { value: 'high', label: 'High', color: 'text-orange-400' },
  { value: 'hot', label: '🔥 Hot', color: 'text-rose-400' },
]

interface CreateLeadFormProps {
  onClose?: () => void
}

export default function CreateLeadForm({ onClose }: CreateLeadFormProps) {
  const router = useRouter()
  const [serverError, setServerError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [existingLeadFound, setExistingLeadFound] = useState(false)
  const [referrerQuery, setReferrerQuery] = useState('')
  const [referrerMatches, setReferrerMatches] = useState<ReferrerLeadSearchResult[]>([])
  const [selectedReferrer, setSelectedReferrer] = useState<ReferrerLeadSearchResult | null>(null)
  const [referrerLoading, setReferrerLoading] = useState(false)
  const [referrerOpen, setReferrerOpen] = useState(false)
  const [activeReferrerIndex, setActiveReferrerIndex] = useState(-1)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
    watch,
    setValue,
  } = useForm<CreateLeadInput>({
    resolver: zodResolver(createLeadSchema),
    defaultValues: {
      source: 'manual',
      status: 'new',
      priority: 'medium',
      priority_call: false,
      is_referral: false,
    },
  })
  const isReferral = watch('is_referral')

  useEffect(() => {
    if (!isReferral) {
      setReferrerQuery('')
      setReferrerMatches([])
      setSelectedReferrer(null)
      setReferrerOpen(false)
      setActiveReferrerIndex(-1)
      setValue('referred_by_name', '')
      setValue('referred_by_relation', '')
      setValue('referred_by_lead_id', '')
      setValue('referred_by_phone', '')
      setValue('referred_by_branch_id', '')
      setValue('referred_by_branch_name', '')
      setValue('referred_by_is_crm', undefined)
    }
  }, [isReferral, setValue])

  useEffect(() => {
    if (!isReferral || selectedReferrer || referrerQuery.trim().length < 2) {
      setReferrerMatches([])
      setReferrerLoading(false)
      return
    }
    const timer = window.setTimeout(async () => {
      setReferrerLoading(true)
      try {
        const results = await searchReferrerLeads(referrerQuery.trim())
        setReferrerMatches(results)
        setActiveReferrerIndex(results.length ? 0 : -1)
        setReferrerOpen(true)
      } finally {
        setReferrerLoading(false)
      }
    }, 275)
    return () => window.clearTimeout(timer)
  }, [isReferral, referrerQuery, selectedReferrer])

  function selectReferrer(referrer: ReferrerLeadSearchResult) {
    setSelectedReferrer(referrer)
    setReferrerQuery(referrer.full_name)
    setReferrerOpen(false)
    setReferrerMatches([])
    setValue('referred_by_name', referrer.full_name, { shouldDirty: true })
    setValue('referred_by_lead_id', referrer.id, { shouldDirty: true })
    setValue('referred_by_phone', referrer.phone || '', { shouldDirty: true })
    setValue('referred_by_branch_id', referrer.branch_id || '', { shouldDirty: true })
    setValue('referred_by_branch_name', referrer.branch_name || '', { shouldDirty: true })
    setValue('referred_by_is_crm', true, { shouldDirty: true })
  }

  function clearSelectedReferrer() {
    setSelectedReferrer(null)
    setReferrerQuery('')
    setReferrerOpen(false)
    setValue('referred_by_name', '', { shouldDirty: true })
    setValue('referred_by_lead_id', '', { shouldDirty: true })
    setValue('referred_by_phone', '', { shouldDirty: true })
    setValue('referred_by_branch_id', '', { shouldDirty: true })
    setValue('referred_by_branch_name', '', { shouldDirty: true })
    setValue('referred_by_is_crm', false, { shouldDirty: true })
  }

  function handleReferrerKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setReferrerOpen(false)
      setActiveReferrerIndex(-1)
      return
    }
    if (event.key === 'ArrowDown' && referrerMatches.length) {
      event.preventDefault()
      setReferrerOpen(true)
      setActiveReferrerIndex(index => (index + 1) % referrerMatches.length)
    } else if (event.key === 'ArrowUp' && referrerMatches.length) {
      event.preventDefault()
      setReferrerOpen(true)
      setActiveReferrerIndex(index => index <= 0 ? referrerMatches.length - 1 : index - 1)
    } else if (event.key === 'Enter' && referrerOpen && activeReferrerIndex >= 0 && referrerMatches[activeReferrerIndex]) {
      event.preventDefault()
      selectReferrer(referrerMatches[activeReferrerIndex])
    }
  }

  const onSubmit = async (data: CreateLeadInput) => {
    setServerError(null)
    const result = await createLeadAction(data)
    if (result.success) {
      setExistingLeadFound(Boolean(result.data.existing))
      setSuccess(true)
      reset()
      setTimeout(() => {
        if (onClose) onClose()
        router.push(result.data.existing ? `/leads/${result.data.id}` : '/leads')
        router.refresh()
      }, 1200)
    } else {
      setServerError(result.error)
    }
  }

  if (success) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="flex flex-col items-center justify-center py-12 gap-4"
      >
        <div className="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-400" />
        </div>
        <div className="text-center">
          <p className="text-slate-900 font-semibold">{existingLeadFound ? 'Returning Lead Updated' : 'Lead Created!'}</p>
          <p className="text-slate-500 text-sm mt-1">{existingLeadFound ? 'This inquiry was added to the existing lead history.' : 'Added to the call queue for business hours'}</p>
        </div>
      </motion.div>
    )
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
      {serverError && (
        <div className="flex items-center gap-3 rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-3">
          <p className="text-red-400 text-sm">{serverError}</p>
        </div>
      )}

      {/* Section: Contact Info */}
      <div className="space-y-1 mb-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Contact Info</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Full Name */}
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-sm font-medium text-slate-700" htmlFor="full_name">
            Full Name <span className="text-rose-500">*</span>
          </label>
          <div className="relative">
            <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              id="full_name"
              type="text"
              placeholder="Arjun Mehta"
              className="input-field pl-10"
              {...register('full_name')}
            />
          </div>
          {errors.full_name && <p className="text-red-400 text-xs">{errors.full_name.message}</p>}
        </div>

        {/* Phone */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-slate-700" htmlFor="phone">
            Phone <span className="text-rose-500">*</span>
          </label>
          <div className="relative">
            <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              id="phone"
              type="tel"
              placeholder="+91 98765 43210"
              className="input-field pl-10"
              {...register('phone')}
            />
          </div>
          {errors.phone && <p className="text-red-400 text-xs">{errors.phone.message}</p>}
        </div>

        {/* Alternate Phone */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-slate-700" htmlFor="alternate_phone">
            Alternate Phone
          </label>
          <div className="relative">
            <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              id="alternate_phone"
              type="tel"
              placeholder="+91 98765 00000"
              className="input-field pl-10"
              {...register('alternate_phone')}
            />
          </div>
        </div>

        {/* Email */}
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-sm font-medium text-slate-700" htmlFor="email">
            Email <span className="text-slate-500 font-normal">(optional)</span>
          </label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              id="email"
              type="email"
              placeholder="arjun@example.com"
              className="input-field pl-10"
              {...register('email')}
            />
          </div>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 sm:col-span-2">
        <div className="flex items-start gap-3">
          <input
            id="is_referral"
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            {...register('is_referral', {
              onChange: event => {
                setValue('source', event.target.checked ? 'referral' : 'manual')
                if (!event.target.checked) clearSelectedReferrer()
              },
            })}
          />
          <div className="min-w-0 flex-1">
            <label htmlFor="is_referral" className="text-sm font-semibold text-slate-900">Is this a referral?</label>
            <p className="mt-0.5 text-xs text-slate-500">Add who referred this lead and their relationship.</p>
            {isReferral && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="relative space-y-1.5 text-sm font-medium text-slate-700">
                  <label htmlFor="referred_by_name">Referred By</label>
                  {selectedReferrer ? (
                    <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2" aria-live="polite">
                      <span className="font-semibold text-slate-900">{selectedReferrer.full_name}</span>
                      {selectedReferrer.phone && <span className="text-xs text-slate-600">{selectedReferrer.phone}</span>}
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-blue-700">{selectedReferrer.branch_name || 'No branch'}</span>
                      <button type="button" aria-label="Clear selected referrer" onClick={clearSelectedReferrer} className="ml-auto rounded p-1 text-slate-500 hover:bg-blue-100 hover:text-slate-800"><X className="h-4 w-4" /></button>
                    </div>
                  ) : (
                    <div className="relative">
                      <input
                        id="referred_by_name"
                        type="text"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={referrerOpen && referrerMatches.length > 0}
                        aria-controls="referrer-lead-options"
                        aria-activedescendant={referrerOpen && activeReferrerIndex >= 0 ? `referrer-option-${activeReferrerIndex}` : undefined}
                        autoComplete="off"
                        placeholder="Search client by name or phone"
                        className="input-field pr-10"
                        value={referrerQuery}
                        onFocus={() => { if (referrerMatches.length) setReferrerOpen(true) }}
                        onKeyDown={handleReferrerKeyDown}
                        onChange={event => {
                          const value = event.target.value
                          setReferrerQuery(value)
                          setReferrerOpen(value.trim().length >= 2)
                          setActiveReferrerIndex(-1)
                          setValue('referred_by_name', value, { shouldDirty: true })
                          setValue('referred_by_lead_id', '', { shouldDirty: true })
                          setValue('referred_by_phone', '', { shouldDirty: true })
                          setValue('referred_by_branch_id', '', { shouldDirty: true })
                          setValue('referred_by_branch_name', '', { shouldDirty: true })
                          setValue('referred_by_is_crm', false, { shouldDirty: true })
                        }}
                        onBlur={() => window.setTimeout(() => setReferrerOpen(false), 120)}
                      />
                      {referrerLoading && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-blue-600" aria-label="Searching referrers" />}
                      {referrerOpen && referrerQuery.trim().length >= 2 && !referrerLoading && (
                        <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl" role="listbox" id="referrer-lead-options">
                          {referrerMatches.length ? referrerMatches.map((item, index) => (
                            <button
                              type="button"
                              key={item.id}
                              id={`referrer-option-${index}`}
                              role="option"
                              aria-selected={index === activeReferrerIndex}
                              onMouseEnter={() => setActiveReferrerIndex(index)}
                              onMouseDown={event => event.preventDefault()}
                              onClick={() => selectReferrer(item)}
                              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left ${index === activeReferrerIndex ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
                            >
                              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{item.full_name}</span><span className="mt-0.5 block text-xs text-slate-500">{item.phone || 'No phone'}</span></span>
                              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-600">{item.branch_name || 'No branch'}</span>
                            </button>
                          )) : <p className="px-3 py-2 text-xs text-slate-500">No CRM client found — will be saved as external referrer</p>}
                        </div>
                      )}
                      {referrerQuery.trim().length >= 2 && !referrerLoading && !referrerMatches.length && !referrerOpen && <p className="mt-1 text-xs text-slate-500">No CRM client found — will be saved as external referrer</p>}
                    </div>
                  )}
                </div>
                <label htmlFor="referred_by_relation" className="space-y-1.5 text-sm font-medium text-slate-700">
                  Relationship
                  <select id="referred_by_relation" className="input-field" {...register('referred_by_relation')}>
                    <option value="">Select relationship</option>
                    <option value="friend">Friend</option>
                    <option value="family">Family</option>
                    <option value="colleague">Colleague</option>
                    <option value="other">Other</option>
                  </select>
                </label>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section: Lead Details */}
      <div className="space-y-1 pt-2 mb-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Lead Details</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Source */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-slate-700" htmlFor="source">
            Lead Source
          </label>
          {isReferral ? (
            <div className="input-field flex items-center text-sm font-medium text-violet-700">Referral</div>
          ) : (
            <div className="relative">
              <select id="source" className="input-field appearance-none pr-8" {...register('source')}>
                {SOURCES.filter(source => source.value !== 'referral').map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
            </div>
          )}
        </div>

        {/* Priority */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-slate-700" htmlFor="priority">
            Priority
          </label>
          <div className="relative">
            <select id="priority" className="input-field appearance-none pr-8" {...register('priority')}>
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 sm:col-span-2">
          <input id="priority_call" type="checkbox" onClick={(e) => e.stopPropagation()}  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" {...register('priority_call')} />
          <label htmlFor="priority_call" className="cursor-pointer">
            <span className="block text-sm font-semibold text-slate-900">Priority Call (Jump Queue)</span>
            <span className="mt-0.5 block text-xs text-slate-600">Place this lead ahead of normal calls in the automated call queue.</span>
          </label>
        </div>

        {/* Interested In */}
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-sm font-medium text-slate-700" htmlFor="interested_in">
            Interested In
          </label>
          <input
            id="interested_in"
            type="text"
            placeholder="3BHK apartment in Whitefield, Bangalore"
            className="input-field"
            {...register('interested_in')}
          />
        </div>

        {/* Budget */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-slate-700" htmlFor="budget_min">
            Budget Min (₹)
          </label>
          <div className="relative">
            <IndianRupee className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              id="budget_min"
              type="number"
              placeholder="5000000"
              className="input-field pl-10"
              {...register('budget_min')}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-slate-700" htmlFor="budget_max">
            Budget Max (₹)
          </label>
          <div className="relative">
            <IndianRupee className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              id="budget_max"
              type="number"
              placeholder="8000000"
              className="input-field pl-10"
              {...register('budget_max')}
            />
          </div>
        </div>

        {/* Location */}
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-sm font-medium text-slate-700" htmlFor="location_preference">
            Location Preference
          </label>
          <div className="relative">
            <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              id="location_preference"
              type="text"
              placeholder="Whitefield, Bangalore"
              className="input-field pl-10"
              {...register('location_preference')}
            />
          </div>
        </div>

        {/* Notes */}
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-sm font-medium text-slate-700" htmlFor="notes">
            Notes
          </label>
          <textarea
            id="notes"
            rows={3}
            placeholder="Any additional context about this lead..."
            className="input-field resize-none"
            {...register('notes')}
          />
        </div>
      </div>

      {/* Submit */}
      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full gradient-brand text-white font-semibold rounded-xl py-3.5 mt-2 active:scale-95 transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed disabled:scale-100"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Creating lead...
          </>
        ) : (
          'Create Lead'
        )}
      </button>
    </form>
  )
}
