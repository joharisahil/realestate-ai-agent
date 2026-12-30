'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeIndiaPhone } from '@/lib/phone'
import { cookies } from 'next/headers'
import { ACTIVE_BRANCH_COOKIE, LEGACY_ACTIVE_BRANCH_COOKIE } from '@/modules/branches/context'
import { isSuperadmin } from '@/lib/permissions'
import { slugify } from '@/lib/utils'
import {
  signUpSchema,
  signInSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  type SignUpInput,
  type SignInInput,
  type ForgotPasswordInput,
  type ResetPasswordInput,
} from './schemas'
import type { ActionResult } from '@/types'

// ─────────────────────────────────────────────────────────────────────────────
// SIGN UP
// ─────────────────────────────────────────────────────────────────────────────
export async function signUpAction(input: SignUpInput): Promise<ActionResult> {
  const parsed = signUpSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed',
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const { email, password, full_name, organization_name, phone } = parsed.data
  const adminClient = createAdminClient()

  const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name },
  })

  if (authError || !authData.user) {
    if (authError?.message?.includes('already registered')) {
      return { success: false, error: 'An account with this email already exists.' }
    }
    return { success: false, error: authError?.message ?? 'Failed to create account.' }
  }

  const userId = authData.user.id

  try {
    const slug = `${slugify(organization_name)}-${userId.slice(0, 8)}`
    const { data: org, error: orgError } = await adminClient
      .from('organizations')
      .insert({ name: organization_name, slug, plan: 'free' } as never)
      .select('id')
      .single() as { data: { id: string } | null; error: Error | null }

    if (orgError || !org) {
      await adminClient.auth.admin.deleteUser(userId)
      return { success: false, error: 'Failed to create organization. Please try again.' }
    }

    const { error: profileError } = await adminClient
      .from('profiles')
      .insert({
        id: userId,
        organization_id: org.id,
        full_name,
        email,
        phone: phone ? normalizeIndiaPhone(phone) : null,
        role: 'admin',
        is_available: true,
        is_active: true,
      } as never)

    if (profileError) {
      await adminClient.auth.admin.deleteUser(userId)
      await adminClient.from('organizations').delete().eq('id', org.id)
      return { success: false, error: 'Failed to create profile. Please try again.' }
    }

    const supabase = await createClient()
    await supabase.auth.signInWithPassword({ email, password })

    return { success: true, data: undefined, message: 'Account created successfully!' }
  } catch {
    await adminClient.auth.admin.deleteUser(userId)
    return { success: false, error: 'An unexpected error occurred. Please try again.' }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SIGN IN
// ─────────────────────────────────────────────────────────────────────────────
export async function signInAction(input: SignInInput): Promise<ActionResult<{ role: string | null; hasBranchSelection: boolean }>> {
  const parsed = signInSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed',
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const { email, password } = parsed.data
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) {
    if (error.message.includes('Invalid login credentials')) {
      return { success: false, error: 'Invalid email or password.' }
    }
    return { success: false, error: error.message }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, role_id')
    .eq('id', data.user.id)
    .maybeSingle() as { data: { role: string | null; role_id: string | null } | null }

  // FIX: superadmin takes precedence over roles.role_key
  const profileRole = (profile?.role || '').trim().toLowerCase()
  let role = profile?.role ?? null
  if (profile?.role_id && profileRole !== 'superadmin') {
    const { data: roleRecord } = await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
    role = roleRecord?.role_key ?? role
  }

  const cookieStore = await cookies()
  const superadmin = isSuperadmin(role)

  // FIX: superadmin always starts at branch selection unless they explicitly pick a branch
  if (superadmin) {
    cookieStore.delete(ACTIVE_BRANCH_COOKIE)
    cookieStore.delete(LEGACY_ACTIVE_BRANCH_COOKIE)
  }

  return {
    success: true,
    data: {
      role,
      hasBranchSelection: superadmin
        ? false
        : cookieStore.get(ACTIVE_BRANCH_COOKIE)?.value != null || cookieStore.get(LEGACY_ACTIVE_BRANCH_COOKIE)?.value != null,
    },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SIGN OUT
// ─────────────────────────────────────────────────────────────────────────────
export async function signOutAction(): Promise<void> {
  const supabase = await createClient()
  await supabase.auth.signOut()
  const cookieStore = await cookies()
  cookieStore.delete(ACTIVE_BRANCH_COOKIE)
  cookieStore.delete(LEGACY_ACTIVE_BRANCH_COOKIE)
  revalidatePath('/', 'layout')
  redirect('/login')
}

// ─────────────────────────────────────────────────────────────────────────────
// FORGOT PASSWORD
// ─────────────────────────────────────────────────────────────────────────────
export async function forgotPasswordAction(input: ForgotPasswordInput): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: 'Please enter a valid email address.' }
  }

  const supabase = await createClient()
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${appUrl}/reset-password`,
  })

  if (error) return { success: false, error: error.message }

  return {
    success: true,
    data: undefined,
    message: 'If this email exists, a reset link has been sent.',
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RESET PASSWORD
// ─────────────────────────────────────────────────────────────────────────────
export async function resetPasswordAction(input: ResetPasswordInput): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed',
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password })

  if (error) return { success: false, error: error.message }

  return { success: true, data: undefined, message: 'Password updated successfully!' }
}
