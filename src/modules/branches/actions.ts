'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ACTIVE_BRANCH_COOKIE, LEGACY_ACTIVE_BRANCH_COOKIE, getBranchContext } from './context'
import type { ActionResult, Json } from '@/types'
import { normalizeIndiaPhone } from '@/lib/phone'

const DUPLICATE_BRANCH_NAME_ERROR = 'A branch with this name already exists. Please choose a different name.'

async function hasDuplicateBranchName(organizationId: string, name: string, excludeBranchId?: string) {
  let query: any = createAdminClient().from('branches').select('id')
    .eq('organization_id', organizationId).eq('name', name)
  if (excludeBranchId) query = query.neq('id', excludeBranchId)
  const { data, error } = await query.limit(1).maybeSingle() as { data: { id: string } | null; error: unknown }
  if (error) throw error
  return Boolean(data)
}

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM time.')
const branchSchema = z.object({
  name: z.string().trim().min(2).max(100),
  address: z.string().trim().max(500).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  map_url: z.string().trim().url().nullable().or(z.literal('')).optional(),
  business_days: z.array(z.string().min(1)).default([]),
  business_hours: z.object({ start: timeSchema, end: timeSchema }),
  break_hours: z.object({ start: timeSchema, end: timeSchema }).nullable().optional(),
  meta_page_names: z.array(z.string().trim().min(1).max(100)).default([]),
  is_default: z.boolean().default(false),
  assignment_mode: z.enum(['round_robin', 'least_busy']).default('round_robin'),
})

async function requireSuperadmin() {
  const context = await getBranchContext()
  return context?.isSuperadmin ? context : null
}

export type BranchInput = z.input<typeof branchSchema>

export async function createBranch(input: BranchInput): Promise<ActionResult<{ id: string }>> {
  const context = await requireSuperadmin()
  if (!context) return { success: false, error: 'Only a superadmin can manage branches.' }
  const parsed = branchSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Invalid branch details.' }

  const admin = createAdminClient()
  try {
    if (await hasDuplicateBranchName(context.organizationId, parsed.data.name)) {
      return { success: false, error: DUPLICATE_BRANCH_NAME_ERROR }
    }
  } catch (error) {
    console.error('[branches.create] Could not validate branch name uniqueness:', error)
    return { success: false, error: 'Could not validate the branch name. Please try again.' }
  }
  if (parsed.data.is_default) {
    const { error: clearError } = await admin.from('branches').update({ is_default: false } as never).eq('organization_id', context.organizationId)
    if (clearError) return { success: false, error: clearError.message }
  }
  const { data, error } = await admin.from('branches').insert({
    ...parsed.data,
    organization_id: context.organizationId,
    address: parsed.data.address || null,
    phone: parsed.data.phone ? normalizeIndiaPhone(parsed.data.phone) : null,
    map_url: parsed.data.map_url || null,
    business_hours: parsed.data.business_hours as Json,
    break_hours: (parsed.data.break_hours ?? null) as Json,
  } as never).select('id').single() as { data: { id: string } | null; error: { message: string; code?: string } | null }
  if (error || !data) return { success: false, error: error?.code === '23505' ? DUPLICATE_BRANCH_NAME_ERROR : error?.message || 'Could not create branch.' }
  revalidatePath('/branches')
  return { success: true, data, message: 'Branch created.' }
}

export async function updateBranch(id: string, input: BranchInput): Promise<ActionResult> {
  const context = await requireSuperadmin()
  if (!context) return { success: false, error: 'Only a superadmin can manage branches.' }
  const parsed = branchSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || 'Invalid branch details.' }
  const admin = createAdminClient()
  try {
    if (await hasDuplicateBranchName(context.organizationId, parsed.data.name, id)) {
      return { success: false, error: DUPLICATE_BRANCH_NAME_ERROR }
    }
  } catch (error) {
    console.error('[branches.update] Could not validate branch name uniqueness:', error)
    return { success: false, error: 'Could not validate the branch name. Please try again.' }
  }
  if (parsed.data.is_default) {
    const { error: clearError } = await admin.from('branches').update({ is_default: false } as never).eq('organization_id', context.organizationId)
    if (clearError) return { success: false, error: clearError.message }
  }
  const { error } = await admin.from('branches').update({
    ...parsed.data,
    address: parsed.data.address || null,
    phone: parsed.data.phone ? normalizeIndiaPhone(parsed.data.phone) : null,
    map_url: parsed.data.map_url || null,
    business_hours: parsed.data.business_hours as Json,
    break_hours: (parsed.data.break_hours ?? null) as Json,
  } as never).eq('id', id).eq('organization_id', context.organizationId)
  if (error) return { success: false, error: error.code === '23505' ? DUPLICATE_BRANCH_NAME_ERROR : error.message }
  revalidatePath('/branches')
  return { success: true, data: undefined, message: 'Branch updated.' }
}

export async function setDefaultBranch(id: string): Promise<ActionResult> {
  const context = await requireSuperadmin()
  if (!context) return { success: false, error: 'Only a superadmin can manage branches.' }
  const admin = createAdminClient()
  const { error: clearError } = await admin.from('branches').update({ is_default: false } as never).eq('organization_id', context.organizationId)
  if (clearError) return { success: false, error: clearError.message }
  const { error } = await admin.from('branches').update({ is_default: true } as never).eq('id', id).eq('organization_id', context.organizationId)
  if (error) return { success: false, error: error.message }
  revalidatePath('/branches')
  return { success: true, data: undefined, message: 'Default branch updated.' }
}

export async function toggleBranchActive(id: string, isActive: boolean): Promise<ActionResult> {
  const context = await requireSuperadmin()
  if (!context) return { success: false, error: 'Only a superadmin can manage branches.' }
  const { error } = await createAdminClient().from('branches').update({ is_active: isActive } as never)
    .eq('id', id).eq('organization_id', context.organizationId)
  if (error) return { success: false, error: error.message }
  revalidatePath('/branches')
  return { success: true, data: undefined }
}

export async function setActiveBranch(id: string | null): Promise<ActionResult> {
  const context = await requireSuperadmin()
  if (!context) return { success: false, error: 'Only a superadmin can switch branches.' }
  if (id) {
    const { data, error } = await context.supabase.from('branches').select('id')
      .eq('id', id).eq('organization_id', context.organizationId).eq('is_active', true).maybeSingle()
    if (error || !data) return { success: false, error: 'Branch not found or inactive.' }
  }
  const cookieStore = await cookies()
  cookieStore.delete(LEGACY_ACTIVE_BRANCH_COOKIE)
  cookieStore.set(ACTIVE_BRANCH_COOKIE, id || 'all', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' })
  revalidatePath('/', 'layout')
  return { success: true, data: undefined }
}

export async function clearActiveBranch(): Promise<ActionResult> {
  const context = await requireSuperadmin()
  if (!context) return { success: false, error: 'Only a superadmin can switch branches.' }

  const cookieStore = await cookies()
  cookieStore.delete(ACTIVE_BRANCH_COOKIE)
  cookieStore.delete(LEGACY_ACTIVE_BRANCH_COOKIE)
  revalidatePath('/', 'layout')
  return { success: true, data: undefined }
}
