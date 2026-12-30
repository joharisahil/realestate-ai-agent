'use server'

import { revalidatePath } from 'next/cache'
import { randomUUID } from 'node:crypto'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NotificationService } from '@/services/notification.service'
import { enqueueLead } from '@/services/queue.service'
import { CallService } from '@/services/call.service'
import { getNextAutoCallAgent } from '@/services/auto-call-routing.service'
import {
  createLeadSchema,
  updateLeadStatusSchema,
  addLeadNoteSchema,
  type CreateLeadInput,
  type UpdateLeadStatusInput,
  type AddLeadNoteInput,
} from './schemas'
import type { ActionResult } from '@/types'
import { findMatchingProperties } from '@/services/ai/matching.service'
import { sendPropertyWhatsAppMessage, sendWhatsAppTextMessage } from '@/services/whatsapp/whatsapp.service'
import { revertLeadStatusAfterSiteVisitCancellation } from '@/services/site-visit-status.service'
import { z } from 'zod'
import { isManagerLike } from '@/lib/permissions'
import { getBranchContext } from '@/modules/branches/context'
import { normalizeIndiaPhone } from '@/lib/phone'

const aiRequirementsOverrideSchema = z.object({
  property_type: z.string().trim().max(100).nullable().optional(),
  configuration: z.string().trim().max(100).nullable().optional(),
  budget_min: z.number().finite().min(0).nullable().optional(),
  budget_max: z.number().finite().min(0).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  timeline: z.string().trim().max(200).nullable().optional(),
  financing_needed: z.boolean().nullable().optional(),
}).strict()

const approvalLeadStatusSchema = z.enum([
  'new', 'contacted', 'interested', 'site_visit_scheduled', 'site_visit_done',
  'negotiation', 'converted', 'lost', 'junk',
])

function normalizePhoneForComparison(phone: string) {
  return phone.replace(/\D/g, '')
}

function getPropertyMicrositeUrl(token: string) {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '')
  if (!baseUrl) throw new Error('NEXT_PUBLIC_APP_URL must be configured to create trackable property links.')
  return `${baseUrl}/p/${token}`
}

async function hasPendingSiteVisit(supabase: any, leadId: string, organizationId: string) {
  const { data, error } = await supabase.from('followups').select('id')
    .eq('lead_id', leadId).eq('organization_id', organizationId)
    .eq('type', 'site_visit').eq('status', 'pending').limit(1).maybeSingle()
  if (error) throw error
  return Boolean(data)
}

// ─────────────────────────────────────────────────────────────────────────────
// GET CURRENT USER'S ORG + PROFILE
// ─────────────────────────────────────────────────────────────────────────────
async function getContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role, role_id, branch_id')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string; role_id: string | null; branch_id: string | null } | null }

  if (!profile) return null
  const branchContext = await getBranchContext()
  let branchId = branchContext?.branchId ?? profile.branch_id
  if (branchContext?.isSuperadmin && !branchId) {
    const { data: defaultBranch } = await supabase.from('branches').select('id')
      .eq('organization_id', profile.organization_id).eq('is_default', true).eq('is_active', true).maybeSingle() as {
        data: { id: string } | null
      }
    branchId = defaultBranch?.id ?? null
  }
  const { data: assignedRole } = profile.role_id
    ? await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
    : { data: null }
  return { supabase, user, profile: { ...profile, role: assignedRole?.role_key || profile.role }, branchId }
}

export type ReferrerLeadSearchResult = {
  id: string
  full_name: string
  phone: string | null
  branch_id: string | null
  branch_name: string | null
}

function normalizeReferrerPhone(value: string) {
  return value.replace(/\D/g, '')
}

function escapeIlike(value: string) {
  return value.replace(/[\\%_,()]/g, ' ')
}

/** Searches CRM-wide within the caller's organization, bypassing branch-only RLS safely. */
export async function searchReferrerLeads(query: string, excludeLeadId?: string): Promise<ReferrerLeadSearchResult[]> {
  const ctx = await getContext()
  if (!ctx) return []
  const trimmed = query.trim()
  if (trimmed.length < 2) return []

  const safeText = escapeIlike(trimmed).replace(/\s+/g, ' ').trim()
  const digits = normalizeReferrerPhone(trimmed)
  const patterns = [`full_name.ilike.%${safeText}%`]
  if (digits.length >= 2) {
    const digitPattern = digits.split('').join('%')
    patterns.push(`phone.ilike.%${digitPattern}%`, `alternate_phone.ilike.%${digitPattern}%`)
  }
  if (trimmed.includes('+') || /\s/.test(trimmed)) {
    patterns.push(`phone.ilike.%${safeText}%`, `alternate_phone.ilike.%${safeText}%`)
  }

  // The service-role client bypasses branch-scoped RLS. Every query is still
  // explicitly constrained to the authenticated user's organization.
  const admin = createAdminClient() as any
  const { data, error } = await admin.from('leads')
    .select('id, full_name, phone, alternate_phone, branch_id, updated_at')
    .eq('organization_id', ctx.profile.organization_id)
    .or(patterns.join(','))
    .order('updated_at', { ascending: false })
    .limit(100) as {
      data: Array<{
        id: string; full_name: string; phone: string | null; alternate_phone: string | null
        branch_id: string | null; updated_at: string | null
      }> | null
      error: unknown
    }
  if (error) {
    console.error('Could not search CRM referrers:', error)
    return []
  }

  const branchIds = Array.from(new Set((data || []).map(item => item.branch_id).filter((id): id is string => Boolean(id))))
  const branchNameById = new Map<string, string>()
  if (branchIds.length) {
    const { data: branches, error: branchesError } = await admin.from('branches').select('id, name')
      .eq('organization_id', ctx.profile.organization_id).in('id', branchIds) as {
        data: Array<{ id: string; name: string }> | null; error: unknown
      }
    if (branchesError) console.error('Could not load branch names for CRM referrers:', branchesError)
    for (const branch of branches || []) branchNameById.set(branch.id, branch.name)
  }

  const normalizedQuery = digits
  const nameQuery = trimmed.toLocaleLowerCase()
  const results = (data || []).filter(item => {
    if (item.id === excludeLeadId) return false
    if (!normalizedQuery) return item.full_name.toLocaleLowerCase().includes(nameQuery)
    return item.full_name.toLocaleLowerCase().includes(nameQuery) ||
      normalizeReferrerPhone(item.phone || '').includes(normalizedQuery) ||
      normalizeReferrerPhone(item.alternate_phone || '').includes(normalizedQuery)
  }).map(item => {
    const normalizedPhone = normalizeReferrerPhone(item.phone || '')
    const normalizedAlternate = normalizeReferrerPhone(item.alternate_phone || '')
    const exactPhone = Boolean(normalizedQuery && (normalizedPhone === normalizedQuery || normalizedAlternate === normalizedQuery))
    const normalizedName = item.full_name.toLocaleLowerCase()
    const namePrefix = normalizedName.startsWith(nameQuery)
    return {
      result: {
        id: item.id,
        full_name: item.full_name,
        phone: item.phone,
        branch_id: item.branch_id,
        branch_name: item.branch_id ? branchNameById.get(item.branch_id) || null : null,
      } satisfies ReferrerLeadSearchResult,
      exactPhone,
      namePrefix,
      updatedAt: item.updated_at ? new Date(item.updated_at).getTime() : 0,
    }
  })

  return results
    .sort((left, right) => Number(right.exactPhone) - Number(left.exactPhone) ||
      Number(right.namePrefix) - Number(left.namePrefix) || right.updatedAt - left.updatedAt)
    .slice(0, 10)
    .map(item => item.result)
}

// ─────────────────────────────────────────────────────────────────────────────
import { LeadAssignmentService } from '@/services/lead-assignment.service'

// ─────────────────────────────────────────────────────────────────────────────
// AUTO-ASSIGN: Centralized Lead Assignment Engine (Round-robin / Least-busy)
// ─────────────────────────────────────────────────────────────────────────────
export async function autoAssignAgent(organizationId: string, branchId?: string | null): Promise<string | null> {
  return LeadAssignmentService.selectAgent(organizationId, branchId)
}

export async function updateLeadStatus(leadId: string, newStatus: string): Promise<ActionResult> {
  const parsed = updateLeadStatusSchema.safeParse({ id: leadId, status: newStatus })
  if (!parsed.success) return { success: false, error: 'Invalid lead or status.' }

  try {
    const ctx = await getContext()
    if (!ctx) return { success: false, error: 'Not authenticated.' }

    const { data: lead, error: lookupError } = await ctx.supabase
      .from('leads')
      .select('status')
      .eq('id', parsed.data.id)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as { data: { status: string } | null; error: unknown }

    if (lookupError) throw lookupError
    if (!lead) return { success: false, error: 'Lead not found in your organization.' }
    if (parsed.data.status === 'site_visit_scheduled' && !(await hasPendingSiteVisit(ctx.supabase, parsed.data.id, ctx.profile.organization_id))) {
      return { success: false, error: 'Please schedule a site visit follow-up before setting this status.' }
    }

    const { error: updateError } = await ctx.supabase
      .from('leads')
      .update({ status: parsed.data.status } as never)
      .eq('id', parsed.data.id)
      .eq('organization_id', ctx.profile.organization_id)
    if (updateError) throw updateError

    const { error: activityError } = await ctx.supabase.from('lead_activities').insert({
      lead_id: parsed.data.id,
      organization_id: ctx.profile.organization_id,
      performed_by: ctx.profile.id,
      type: 'status_change',
      title: `Status changed to ${parsed.data.status}`,
      body: `Previous status: ${lead.status}`,
      metadata: { previous_status: lead.status, status: parsed.data.status },
    } as never)

    if (activityError) console.error('Lead moved, but status activity could not be recorded:', activityError)
    revalidatePath('/leads')
    revalidatePath(`/leads/${parsed.data.id}`)

    return {
      success: true,
      data: undefined,
      message: activityError ? 'Lead moved, but the activity log could not be saved.' : 'Lead status updated.',
    }
  } catch (error) {
    console.error('Failed to update lead status from Kanban:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not update lead status.' }
  }
}

export async function updateLeadDetailsAction(input: {
  leadId: string
  fullName: string
  phone: string
  alternatePhone?: string
  interestedIn: string
}): Promise<ActionResult> {
  const parsed = z.object({
    leadId: z.string().uuid(),
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(8).max(24).regex(/^\+?[0-9 ()-]+$/),
    alternatePhone: z.string().trim().max(24).regex(/^\+?[0-9 ()-]*$/).optional(),
    interestedIn: z.string().trim().max(1000),
  }).safeParse(input)
  if (!parsed.success) return { success: false, error: 'Enter a valid name, phone number, and requirement.' }

  try {
    const normalizedPhone = normalizeIndiaPhone(parsed.data.phone)
    const normalizedAlternatePhone = parsed.data.alternatePhone ? normalizeIndiaPhone(parsed.data.alternatePhone) : null
    const ctx = await getContext()
    if (!ctx) return { success: false, error: 'Not authenticated.' }
    const { data: lead, error: lookupError } = await ctx.supabase.from('leads')
      .select('id, full_name, phone, interested_in')
      .eq('id', parsed.data.leadId)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as {
        data: { id: string; full_name: string; phone: string | null; interested_in: string | null } | null
        error: unknown
      }
    if (lookupError) throw lookupError
    if (!lead) return { success: false, error: 'Lead not found in your organization.' }

    const newRequirement = parsed.data.interestedIn || null
    const requirementChanged = (lead.interested_in || '') !== (newRequirement || '')
    const { error: updateError } = await ctx.supabase.from('leads').update({
      full_name: parsed.data.fullName,
      phone: normalizedPhone,
      alternate_phone: normalizedAlternatePhone,
      interested_in: newRequirement,
    } as never).eq('id', lead.id).eq('organization_id', ctx.profile.organization_id)
    if (updateError) throw updateError

    if (requirementChanged) {
      const oldRequirement = lead.interested_in || 'Not specified'
      const updatedRequirement = newRequirement || 'Not specified'
      const { error: activityError } = await ctx.supabase.from('lead_activities').insert({
        lead_id: lead.id,
        organization_id: ctx.profile.organization_id,
        performed_by: ctx.profile.id,
        type: 'note',
        title: 'Requirements updated',
        body: `Requirements updated from ${oldRequirement} to ${updatedRequirement}`,
        metadata: { previous_requirements: lead.interested_in, new_requirements: newRequirement },
      } as never)
      if (activityError) console.error('Lead updated but requirement history could not be recorded:', activityError)
    }

    revalidatePath('/leads')
    revalidatePath(`/leads/${lead.id}`)
    return { success: true, data: undefined, message: 'Lead details saved.' }
  } catch (error) {
    console.error('Failed to update lead details:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not update lead details.' }
  }
}

export async function assignLeadAgentAction(leadId: string, agentId: string | null): Promise<ActionResult> {
  const parsedLeadId = z.string().uuid().safeParse(leadId)
  const parsedAgentId = agentId === null ? { success: true as const, data: null } : z.string().uuid().safeParse(agentId)
  if (!parsedLeadId.success || !parsedAgentId.success) return { success: false, error: 'Choose a valid lead and agent.' }

  try {
    const ctx = await getContext()
    if (!ctx) return { success: false, error: 'Not authenticated.' }
    if (!isManagerLike(ctx.profile.role)) {
      return { success: false, error: 'Only admins or sales managers can reassign leads.' }
    }

    const { data: lead, error: leadError } = await ctx.supabase.from('leads')
      .select('id, assigned_to, branch_id')
      .eq('id', parsedLeadId.data)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as { data: { id: string; assigned_to: string | null; branch_id: string | null } | null; error: unknown }
    if (leadError) throw leadError
    if (!lead) return { success: false, error: 'Lead not found in your organization.' }

    let agentName = 'Unassigned'
    if (parsedAgentId.data) {
      const { data: agent, error: agentError } = await ctx.supabase.from('profiles')
        .select('id, full_name')
        .eq('id', parsedAgentId.data)
        .eq('organization_id', ctx.profile.organization_id)
        .eq('is_active', true)
        .eq('branch_id', lead.branch_id || '00000000-0000-0000-0000-000000000000')
        .maybeSingle() as { data: { id: string; full_name: string } | null; error: unknown }
      if (agentError) throw agentError
      if (!agent) return { success: false, error: 'Selected agent is not active in your organization.' }
      agentName = agent.full_name
    }

    const { error: updateError } = await ctx.supabase.from('leads').update({
      assigned_to: parsedAgentId.data,
      assigned_at: parsedAgentId.data ? new Date().toISOString() : null,
    } as never).eq('id', lead.id).eq('organization_id', ctx.profile.organization_id)
    if (updateError) throw updateError

    if (lead.assigned_to !== parsedAgentId.data) {
      const { error: activityError } = await ctx.supabase.from('lead_activities').insert({
        lead_id: lead.id,
        organization_id: ctx.profile.organization_id,
        performed_by: ctx.profile.id,
        type: 'assignment',
        title: `Lead assigned to ${agentName}`,
        body: 'Lead assignment updated by an administrator.',
        metadata: { previous_assigned_to: lead.assigned_to, assigned_to: parsedAgentId.data },
      } as never)
      if (activityError) console.error('Lead reassigned but assignment activity could not be recorded:', activityError)
    }

    revalidatePath('/leads')
    revalidatePath(`/leads/${lead.id}`)
    return { success: true, data: undefined, message: `Lead assigned to ${agentName}.` }
  } catch (error) {
    console.error('Failed to reassign lead:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not reassign lead.' }
  }
}

export async function transferLeadBranchAction(leadId: string, targetBranchId: string): Promise<ActionResult> {
  const parsedLeadId = z.string().uuid().safeParse(leadId)
  const parsedBranchId = z.string().uuid().safeParse(targetBranchId)
  if (!parsedLeadId.success || !parsedBranchId.success) return { success: false, error: 'Choose a valid lead and branch.' }
  try {
    const context = await getBranchContext()
    if (!context?.isSuperadmin) return { success: false, error: 'Only a superadmin can transfer leads between branches.' }
    const admin = createAdminClient()
    const { data: lead, error: leadError } = await admin.from('leads').select('id, branch_id, lifecycle_id')
      .eq('id', parsedLeadId.data).eq('organization_id', context.organizationId).maybeSingle() as {
        data: { id: string; branch_id: string | null; lifecycle_id: string | null } | null; error: unknown
      }
    if (leadError) throw leadError
    if (!lead) return { success: false, error: 'Lead not found in your organization.' }
    const { data: target, error: targetError } = await admin.from('branches').select('id, name')
      .eq('id', parsedBranchId.data).eq('organization_id', context.organizationId).eq('is_active', true).maybeSingle() as {
        data: { id: string; name: string } | null; error: unknown
      }
    if (targetError) throw targetError
    if (!target) return { success: false, error: 'Select an active branch in your organization.' }
    if (lead.branch_id === target.id) return { success: true, data: undefined, message: 'Lead is already in that branch.' }

    const { data: oldBranch } = lead.branch_id
      ? await admin.from('branches').select('name').eq('id', lead.branch_id).maybeSingle() as { data: { name: string } | null }
      : { data: null }
    const { data: actor } = await admin.from('profiles').select('full_name').eq('id', context.userId).maybeSingle() as { data: { full_name: string } | null }
    const { error: updateError } = await admin.from('leads').update({ branch_id: target.id } as never)
      .eq('id', lead.id).eq('organization_id', context.organizationId)
    if (updateError) throw updateError
    const { error: activityError } = await admin.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: context.organizationId,
      performed_by: context.userId,
      lifecycle_id: lead.lifecycle_id,
      type: 'assignment',
      title: `Lead transferred from ${oldBranch?.name || 'Unassigned'} to ${target.name} by ${actor?.full_name || 'Superadmin'}`,
      body: 'Lead moved to another branch. Existing activity history has been preserved.',
      metadata: { previous_branch_id: lead.branch_id, branch_id: target.id },
    } as never)
    if (activityError) console.error('Lead branch transfer succeeded but its activity could not be logged:', activityError)
    revalidatePath('/leads')
    revalidatePath(`/leads/${lead.id}`)
    revalidatePath('/team')
    return { success: true, data: undefined, message: `Lead transferred to ${target.name}.` }
  } catch (error) {
    console.error('Failed to transfer lead branch:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not transfer this lead.' }
  }
}

export async function approveAiAnalysis(
  callId: string,
  requirementsOverride: unknown,
  newStatus: string
): Promise<ActionResult> {
  const parsedCallId = z.string().uuid().safeParse(callId)
  const parsedRequirements = aiRequirementsOverrideSchema.safeParse(requirementsOverride)
  const parsedStatus = approvalLeadStatusSchema.safeParse(newStatus)
  if (!parsedCallId.success || !parsedRequirements.success || !parsedStatus.success) {
    return { success: false, error: 'Please check the review fields and selected lead status.' }
  }

  try {
    const ctx = await getContext()
    if (!ctx) return { success: false, error: 'Not authenticated.' }

    const { data: call, error: callLookupError } = await ctx.supabase
      .from('calls')
      .select('id, lead_id, ai_insights, ai_approved')
      .eq('id', parsedCallId.data)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as { data: { id: string; lead_id: string; ai_insights: unknown; ai_approved: boolean } | null; error: unknown }

    if (callLookupError) throw callLookupError
    if (!call) return { success: false, error: 'Call not found in your organization.' }
    if (!call.ai_insights || typeof call.ai_insights !== 'object') {
      return { success: false, error: 'AI analysis is not ready for review.' }
    }

    const { data: lead, error: leadLookupError } = await ctx.supabase
      .from('leads')
      .select('id')
      .eq('id', call.lead_id)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as { data: { id: string } | null; error: unknown }

    if (leadLookupError) throw leadLookupError
    if (!lead) return { success: false, error: 'Lead not found in your organization.' }
    if (parsedStatus.data === 'site_visit_scheduled' && !(await hasPendingSiteVisit(ctx.supabase, lead.id, ctx.profile.organization_id))) {
      return { success: false, error: 'Please schedule a site visit follow-up before setting this status.' }
    }

    const { data: agent, error: agentError } = await ctx.supabase
      .from('profiles')
      .select('full_name')
      .eq('id', ctx.profile.id)
      .maybeSingle() as { data: { full_name: string } | null; error: unknown }
    if (agentError) throw agentError

    const insights = call.ai_insights as { requirements?: Record<string, unknown> }
    const mergedRequirements = { ...(insights.requirements ?? {}), ...parsedRequirements.data }

    const { error: leadUpdateError } = await ctx.supabase
      .from('leads')
      .update({ status: parsedStatus.data } as never)
      .eq('id', lead.id)
      .eq('organization_id', ctx.profile.organization_id)
    if (leadUpdateError) throw leadUpdateError

    const { error: callUpdateError } = await ctx.supabase
      .from('calls')
      .update({ ai_approved: true, requirements_override: mergedRequirements } as never)
      .eq('id', call.id)
      .eq('organization_id', ctx.profile.organization_id)
    if (callUpdateError) throw callUpdateError

    const agentName = agent?.full_name || 'Agent'
    const { error: activityError } = await ctx.supabase.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: ctx.profile.organization_id,
      performed_by: ctx.profile.id,
      type: 'note',
      title: `AI Analysis Approved by ${agentName}`,
      body: `AI requirements reviewed and lead status set to ${parsedStatus.data}.`,
      metadata: { call_id: call.id, requirements: mergedRequirements, status: parsedStatus.data },
    } as never)

    if (activityError) console.error('AI approval saved, but the lead activity could not be recorded:', activityError)
    revalidatePath('/leads')
    revalidatePath(`/leads/${lead.id}`)
    return {
      success: true,
      data: undefined,
      message: activityError ? 'Analysis approved; the activity note could not be saved.' : 'AI analysis approved and requirements saved.',
    }
  } catch (error) {
    console.error('Failed to approve AI analysis:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not approve AI analysis.' }
  }
}

export async function getPropertyMatchesForLead(leadId: string) {
  const ctx = await getContext()
  if (!ctx) return []

  const { data: lead, error: leadError } = await ctx.supabase
    .from('leads')
    .select('id')
    .eq('id', leadId)
    .eq('organization_id', ctx.profile.organization_id)
    .maybeSingle() as { data: { id: string } | null; error: unknown }

  if (leadError) throw leadError
  if (!lead) return []

  const { data: calls, error: callError } = await ctx.supabase
    .from('calls')
    .select('ai_insights')
    .eq('lead_id', lead.id)
    .eq('organization_id', ctx.profile.organization_id)
    .not('ai_insights', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1) as { data: Array<{ ai_insights: unknown }> | null; error: unknown }

  if (callError) throw callError

  const insights = calls?.[0]?.ai_insights
  const requirements = insights && typeof insights === 'object' && 'requirements' in insights
    ? (insights as { requirements?: Parameters<typeof findMatchingProperties>[0] }).requirements
    : null

  return findMatchingProperties(requirements, ctx.profile.organization_id)
}

const followupTypeSchema = z.enum(['call', 'whatsapp', 'email', 'site_visit', 'reminder'])

export async function getWhatsAppFollowupTemplates(): Promise<ActionResult<Array<{ id: string; name: string; category: string | null }>>> {
  try {
    const ctx = await getContext()
    if (!ctx) return { success: false, error: 'Not authenticated.' }

    const { data, error } = await (ctx.supabase as any).from('whatsapp_templates')
      .select('id, name, category')
      .eq('organization_id', ctx.profile.organization_id)
      .order('name', { ascending: true }) as { data: Array<{ id: string; name: string; category: string | null }> | null; error: unknown }
    if (error) throw error
    return { success: true, data: data ?? [] }
  } catch (error) {
    console.error('Failed to load WhatsApp follow-up templates:', error)
    return { success: false, error: 'Could not load WhatsApp templates.' }
  }
}

export async function createFollowup(
  leadId: string,
  type: string,
  dueDate: string,
  notes: string,
  newStatus: string,
  propertyId?: string,
  duplicateBehavior?: 'replace' | 'keep'
): Promise<ActionResult<{ id: string }> | { success: false; error: string; warning: true; existingDueAt: string }> {
  const parsed = z.object({
    leadId: z.string().uuid(),
    type: followupTypeSchema,
    dueDate: z.string().datetime(),
    notes: z.string().max(1000),
    newStatus: approvalLeadStatusSchema,
    propertyId: z.string().uuid().nullable().optional(),
  }).safeParse({ leadId, type, dueDate, notes, newStatus, propertyId })
  if (!parsed.success) return { success: false, error: 'Please check the follow-up details.' }
  if (parsed.data.type === 'site_visit' && !parsed.data.propertyId) {
    return { success: false, error: 'Select a property for the site visit.' }
  }

  try {
    const ctx = await getContext()
    if (!ctx) return { success: false, error: 'Not authenticated.' }
    const { data: lead, error: leadError } = await ctx.supabase.from('leads')
      .select('id, status').eq('id', parsed.data.leadId)
      .eq('organization_id', ctx.profile.organization_id).maybeSingle() as {
        data: { id: string; status: string } | null; error: unknown
      }
    if (leadError) throw leadError
    if (!lead) return { success: false, error: 'Lead not found in your organization.' }

      if (parsed.data.type === 'site_visit' && parsed.data.propertyId) {
        const { data: property, error: propertyError } = await ctx.supabase.from('properties')
          .select('id').eq('id', parsed.data.propertyId)
          .eq('organization_id', ctx.profile.organization_id).maybeSingle() as {
            data: { id: string } | null; error: unknown
          }
        if (propertyError) throw propertyError
        if (!property) return { success: false, error: 'Selected property was not found in your organization.' }
      }

    const scheduled = new Date(parsed.data.dueDate)
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(scheduled)
    const nextDay = new Date(`${day}T00:00:00Z`)
    nextDay.setUTCDate(nextDay.getUTCDate() + 1)
    const nextDayKey = nextDay.toISOString().slice(0, 10)
    const dayStart = new Date(`${day}T00:00:00+05:30`).toISOString()
    const dayEnd = new Date(`${nextDayKey}T00:00:00+05:30`).toISOString()
    const { data: duplicateFollowups, error: duplicateError } = await (ctx.supabase as any).from('followups')
      .select('id, due_at, type').eq('organization_id', ctx.profile.organization_id).eq('lead_id', lead.id)
      .eq('status', 'pending').gte('due_at', dayStart).lt('due_at', dayEnd)
      .order('due_at', { ascending: true }) as { data: Array<{ id: string; due_at: string }> | null; error: unknown }
    if (duplicateError) throw duplicateError
    if (duplicateFollowups?.length && !duplicateBehavior) {
      const existing = duplicateFollowups[0]
      return {
        success: false,
        error: `You already have a pending follow-up at ${new Date(existing.due_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}. Replace it or keep both?`,
        warning: true,
        existingDueAt: existing.due_at,
      }
    }
    let replacedSiteVisit = false
    if (duplicateFollowups?.length && duplicateBehavior === 'replace') {
      const { error: replaceError } = await (ctx.supabase as any).from('followups').update({ status: 'cancelled', resolution_required: false })
        .eq('organization_id', ctx.profile.organization_id).eq('lead_id', lead.id).eq('status', 'pending')
        .gte('due_at', dayStart).lt('due_at', dayEnd)
      if (replaceError) throw replaceError
      replacedSiteVisit = duplicateFollowups.some((item: { id: string; type?: string }) => item.type === 'site_visit')
      await (ctx.supabase as any).from('call_queue').update({ status: 'failed' })
        .eq('organization_id', ctx.profile.organization_id).in('related_followup_id', duplicateFollowups.map(item => item.id)).eq('status', 'pending')
    }

    const dbType = parsed.data.type === 'reminder' ? 'other' : parsed.data.type
    const { data: followup, error: insertError } = await ctx.supabase.from('followups')
      .insert({
        organization_id: ctx.profile.organization_id,
        lead_id: lead.id,
        assigned_to: ctx.profile.id,
        due_at: parsed.data.dueDate,
        type: dbType,
          property_id: dbType === 'site_visit' ? parsed.data.propertyId ?? null : null,
        notes: parsed.data.notes.trim() || null,
        status: 'pending',
      } as never).select('id').single() as { data: { id: string } | null; error: unknown }
    if (insertError || !followup) throw insertError ?? new Error('Follow-up was not created.')

    if (replacedSiteVisit && parsed.data.type !== 'site_visit') {
      await revertLeadStatusAfterSiteVisitCancellation(createAdminClient(), lead.id, ctx.profile.organization_id, ctx.profile.id)
    }

    if (parsed.data.type === 'call') {
      await enqueueLead(lead.id, false, ctx.profile.organization_id, {
        relatedFollowupId: followup.id,
        assignedAgentId: ctx.profile.id,
        scheduledAt: parsed.data.dueDate,
        notifyAfterHours: false,
      })
    }

    const { data: nextFollowup, error: nextError } = await ctx.supabase.from('followups')
      .select('due_at').eq('lead_id', lead.id).eq('organization_id', ctx.profile.organization_id)
      .eq('status', 'pending').order('due_at', { ascending: true }).limit(1).maybeSingle() as {
        data: { due_at: string } | null; error: unknown
      }
    if (nextError) throw nextError

    const effectiveStatus = parsed.data.type === 'site_visit'
      ? 'site_visit_scheduled'
      : parsed.data.newStatus === 'site_visit_scheduled'
        ? (lead.status === 'site_visit_scheduled' && !(await hasPendingSiteVisit(ctx.supabase, lead.id, ctx.profile.organization_id))
            ? 'interested'
            : lead.status)
        : parsed.data.newStatus

    const { error: updateError } = await ctx.supabase.from('leads')
      .update({ status: effectiveStatus, next_follow_up: nextFollowup?.due_at ?? null } as never)
      .eq('id', lead.id).eq('organization_id', ctx.profile.organization_id)
    if (updateError) throw updateError

    const displayType = parsed.data.type === 'site_visit' ? 'Site Visit' : parsed.data.type[0].toUpperCase() + parsed.data.type.slice(1)
    const when = new Date(parsed.data.dueDate).toLocaleString()
    const { error: activityError } = await ctx.supabase.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: ctx.profile.organization_id,
      performed_by: ctx.profile.id,
      type: 'follow_up_set',
      title: `Follow-up scheduled via ${displayType} for ${when}`,
      body: parsed.data.notes.trim() || null,
      metadata: { followup_id: followup.id, type: dbType, due_at: parsed.data.dueDate, status: effectiveStatus },
    } as never)
    if (activityError) console.error('Follow-up saved but timeline activity failed:', activityError)

    return { success: true, data: { id: followup.id }, message: 'Follow-up scheduled and lead status updated.' }
  } catch (error) {
    console.error('Failed to create follow-up:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not schedule follow-up.' }
  }
}

export async function sendPropertiesToLead(
  leadId: string,
  propertyIds: string[]
): Promise<ActionResult<{ messageId: string | null; sharedCount: number }>> {
  const parsed = z.object({ leadId: z.string().uuid(), propertyIds: z.array(z.string().uuid()).min(1).max(10) })
    .safeParse({ leadId, propertyIds: [...new Set(propertyIds)] })
  if (!parsed.success) return { success: false, error: 'Select between 1 and 10 valid properties.' }

  try {
    const ctx = await getContext()
    if (!ctx) return { success: false, error: 'Not authenticated.' }
    const { data: lead, error: leadError } = await ctx.supabase.from('leads')
      .select('id, full_name, phone').eq('id', parsed.data.leadId)
      .eq('organization_id', ctx.profile.organization_id).maybeSingle() as {
        data: { id: string; full_name: string; phone: string | null } | null; error: unknown
      }
    if (leadError) throw leadError
    if (!lead) return { success: false, error: 'Lead not found in your organization.' }
    if (!lead.phone) return { success: false, error: 'This lead does not have a phone number.' }

    const { data: properties, error: propertiesError } = await ctx.supabase.from('properties')
      .select('id, title, price, location').eq('organization_id', ctx.profile.organization_id)
      .in('id', parsed.data.propertyIds) as { data: Array<{ id: string; title: string; price: number; location: string }> | null; error: unknown }
    if (propertiesError) throw propertiesError
    if (!properties || properties.length !== parsed.data.propertyIds.length) {
      return { success: false, error: 'One or more properties are unavailable in your organization.' }
    }

    const { data: docs, error: docsError } = await ctx.supabase.from('property_documents')
      .select('property_id, title, url').in('property_id', parsed.data.propertyIds)
      .order('created_at', { ascending: true }) as { data: Array<{ property_id: string; title: string; url: string }> | null; error: unknown }
    if (docsError) throw docsError

    const trackingTokens = new Map(properties.map((property) => [property.id, randomUUID()]))
    const propertyUrls = new Map(Array.from(trackingTokens, ([propertyId, token]) => [propertyId, getPropertyMicrositeUrl(token)]))
    for (const [propertyId, trackingToken] of trackingTokens) {
      console.log('📱 [WhatsApp] Generated token:', trackingToken)
      console.log('📱 [WhatsApp] Property URL:', propertyUrls.get(propertyId))
    }

    const windowStart = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: recentActivities, error: activityLookupError } = await ctx.supabase.from('lead_activities')
      .select('metadata').eq('lead_id', lead.id).eq('type', 'whatsapp').gte('created_at', windowStart)
      .limit(100) as { data: Array<{ metadata: Record<string, unknown> | null }> | null; error: unknown }
    if (activityLookupError) throw activityLookupError
    const serviceWindowOpen = (recentActivities ?? []).some(({ metadata }) =>
      metadata?.direction === 'inbound' || metadata?.is_inbound === true)

    const { data: agent, error: agentError } = await ctx.supabase.from('profiles')
      .select('full_name').eq('id', ctx.profile.id).maybeSingle() as { data: { full_name: string } | null; error: unknown }
    if (agentError) throw agentError
    const formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
    const listing = properties.map((property, index) => {
      const brochure = docs?.find(doc => doc.property_id === property.id)
      return `${index + 1}. ${property.title}\nPrice: ${formatter.format(property.price)}\nLocation: ${property.location}\nView property: ${propertyUrls.get(property.id)}${brochure?.url ? `\nBrochure: ${brochure.url}` : ''}`
    }).join('\n\n')
    const message = `Hi ${lead.full_name}, here are the properties we selected for you:\n\n${listing}\n\nShared by ${agent?.full_name || 'your EstateFlow agent'}, EstateFlow`
    const result = await sendWhatsAppTextMessage(lead.phone, message, serviceWindowOpen)
    if (!result.success) return { success: false, error: result.error }

    const sentAt = new Date().toISOString()
    const admin = createAdminClient()
    const shareRows = properties.map(property => ({
      organization_id: ctx.profile.organization_id, lead_id: lead.id, property_id: property.id,
      sent_by: ctx.profile.id, message_id: result.messageId, status: 'sent', created_at: sentAt,
      tracking_token: trackingTokens.get(property.id),
    }))
    const { data: savedShares, error: shareError } = await admin.from('property_shares')
      .insert(shareRows as never).select('id, property_id') as {
        data: Array<{ id: string; property_id: string }> | null; error: unknown
      }
    if (shareError || !savedShares) {
      console.error('WhatsApp sent, but share tracking could not be saved:', shareError)
      return { success: false, error: 'WhatsApp sent, but delivery tracking could not be saved.' }
    }

    const activities = properties.map(property => {
      const share = savedShares.find(item => item.property_id === property.id)
      return {
        lead_id: lead.id, organization_id: ctx.profile.organization_id, performed_by: ctx.profile.id,
        type: 'whatsapp', title: `Shared ${property.title} via WhatsApp`,
        body: `Sent to ${lead.full_name} at ${new Date(sentAt).toLocaleString()}.`, created_at: sentAt,
        metadata: { property_id: property.id, property_share_id: share?.id, message_id: result.messageId, status: 'sent', sent_at: sentAt },
      }
    })
    const { error: logError } = await admin.from('lead_activities').insert(activities as never)
    if (logError) console.error('Property shares saved, but activity logging failed:', logError)

    revalidatePath(`/leads/${lead.id}`)
    revalidatePath('/leads')
    return { success: true, data: { messageId: result.messageId, sharedCount: properties.length }, message: 'Properties shared on WhatsApp.' }
  } catch (error) {
    console.error('Failed to share properties on WhatsApp:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not share properties on WhatsApp.' }
  }
}

export async function sendPropertyToLead(
  leadId: string,
  propertyId: string
): Promise<ActionResult<{ messageId: string | null }>> {
  try {
    const ctx = await getContext()
    if (!ctx) return { success: false, error: 'Not authenticated' }

    const { data: lead, error: leadError } = await ctx.supabase
      .from('leads')
      .select('id, full_name, phone')
      .eq('id', leadId)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as { data: { id: string; full_name: string; phone: string | null } | null; error: unknown }
    if (leadError) throw leadError
    if (!lead) return { success: false, error: 'Lead not found.' }
    if (!lead.phone) return { success: false, error: 'This lead does not have a phone number.' }

    const { data: property, error: propertyError } = await ctx.supabase
      .from('properties')
      .select('id, title, price, location, description')
      .eq('id', propertyId)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as { data: { id: string; title: string; price: number; location: string; description: string | null } | null; error: unknown }
    if (propertyError) throw propertyError
    if (!property) return { success: false, error: 'Property not found.' }

    const { data: agent, error: agentError } = await ctx.supabase
      .from('profiles')
      .select('full_name')
      .eq('id', ctx.profile.id)
      .maybeSingle() as { data: { full_name: string } | null; error: unknown }
    if (agentError) throw agentError

    const windowStart = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: recentWhatsAppActivities, error: activityError } = await ctx.supabase
      .from('lead_activities')
      .select('metadata')
      .eq('lead_id', lead.id)
      .eq('type', 'whatsapp')
      .gte('created_at', windowStart)
      .limit(100) as { data: Array<{ metadata: Record<string, unknown> | null }> | null; error: unknown }
    if (activityError) throw activityError

    // Only an explicitly recorded inbound/customer message opens the free-form window.
    const customerServiceWindowOpen = (recentWhatsAppActivities ?? []).some(({ metadata }) =>
      metadata?.direction === 'inbound' || metadata?.is_inbound === true
    )

    const { data: images, error: imageError } = await ctx.supabase
      .from('property_images')
      .select('url')
      .eq('property_id', property.id)
      .order('created_at', { ascending: true })
      .limit(1) as { data: Array<{ url: string }> | null; error: unknown }
    if (imageError) throw imageError

    const trackingToken = randomUUID()
    const propertyUrl = getPropertyMicrositeUrl(trackingToken)
    console.log('📱 [WhatsApp] Generated token:', trackingToken)
    console.log('📱 [WhatsApp] Property URL:', propertyUrl)

    const result = await sendPropertyWhatsAppMessage(lead.phone, {
      title: property.title,
      price: property.price,
      location: property.location,
      description: property.description,
      imageUrl: images?.[0]?.url ?? null,
      propertyUrl,
      leadName: lead.full_name,
      agentName: agent?.full_name || 'EstateFlow Agent',
      customerServiceWindowOpen,
    })

    if (!result.success) return { success: false, error: result.error }

    const admin = createAdminClient()
    const { data: share, error: shareError } = await admin
      .from('property_shares')
      .insert({
        organization_id: ctx.profile.organization_id,
        lead_id: lead.id,
        property_id: property.id,
        sent_by: ctx.profile.id,
        message_id: result.messageId,
        status: 'sent',
        tracking_token: trackingToken,
      } as never)
      .select('id')
      .single() as { data: { id: string } | null; error: unknown }

    if (shareError || !share) {
      console.error('WhatsApp sent but property share tracking could not be saved:', shareError)
      return { success: false, error: 'WhatsApp sent, but delivery tracking could not be saved.' }
    }

    const { error: activityInsertError } = await admin.from('lead_activities').insert({
      lead_id: lead.id,
      organization_id: ctx.profile.organization_id,
      performed_by: ctx.profile.id,
      type: 'whatsapp',
      title: `Shared ${property.title} via WhatsApp`,
      body: `Property shared with ${lead.full_name}.`,
      metadata: { property_id: property.id, property_share_id: share.id, message_id: result.messageId, status: 'sent' },
    } as never)

    if (activityInsertError) {
      console.error('WhatsApp share logged, but lead activity insert failed:', activityInsertError)
    }

    revalidatePath(`/leads/${lead.id}`)
    return {
      success: true,
      data: { messageId: result.messageId },
      message: activityInsertError ? 'Property shared; timeline activity could not be recorded.' : 'Property shared on WhatsApp.',
    }
  } catch (error) {
    console.error('Failed to share property on WhatsApp:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Could not share the property on WhatsApp.',
    }
  }
}

/** Public microsite action. The opaque share token is required to authorize the request. */
export async function triggerPropertyCall(
  leadId: string,
  propertyId: string,
  trackingToken: string
): Promise<ActionResult<{ queued: boolean }>> {
  const parsed = z.object({
    leadId: z.string().uuid(),
    propertyId: z.string().uuid(),
    trackingToken: z.string().uuid(),
  }).safeParse({ leadId, propertyId, trackingToken })
  if (!parsed.success) return { success: false, error: 'This property link is invalid.' }

  try {
    const admin = createAdminClient()
    const { data: share, error: shareError } = await admin.from('property_shares')
      .select('organization_id, lead_id, property_id')
      .eq('tracking_token', parsed.data.trackingToken)
      .eq('lead_id', parsed.data.leadId)
      .eq('property_id', parsed.data.propertyId)
      .maybeSingle() as { data: { organization_id: string; lead_id: string; property_id: string } | null; error: unknown }
    if (shareError) throw shareError
    if (!share) return { success: false, error: 'This property link is invalid or expired.' }

    const { data: lead, error: leadError } = await admin.from('leads')
      .select('id, organization_id, branch_id')
      .eq('id', share.lead_id)
      .eq('organization_id', share.organization_id)
      .maybeSingle() as { data: { id: string; organization_id: string; branch_id: string | null } | null; error: unknown }
    if (leadError) throw leadError
    if (!lead) return { success: false, error: 'The lead could not be found.' }

    const { data: lastCall, error: lastCallError } = await admin.from('calls')
      .select('agent_id')
      .eq('lead_id', lead.id)
      .eq('organization_id', lead.organization_id)
      .not('agent_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle() as { data: { agent_id: string | null } | null; error: unknown }
    if (lastCallError) throw lastCallError

    const excludedAgentIds = new Set<string>()
    const tryAgent = async (agentId: string) => {
      let profileQuery = admin.from('profiles')
        .select('id')
        .eq('id', agentId)
        .eq('organization_id', lead.organization_id)
        .eq('is_active', true)
        .eq('is_available', true)
      if (lead.branch_id) profileQuery = profileQuery.eq('branch_id', lead.branch_id)
      const { data: profile, error: profileError } = await profileQuery.maybeSingle() as { data: { id: string } | null; error: unknown }
      if (profileError) throw profileError
      if (!profile) return false

      let activeCallQuery = admin.from('calls')
        .select('id')
        .eq('organization_id', lead.organization_id)
        .eq('agent_id', agentId)
        .in('status', ['initiated', 'ringing', 'answered', 'in-progress'])
        .limit(1)
      if (lead.branch_id) activeCallQuery = activeCallQuery.eq('branch_id', lead.branch_id)
      const { data: activeCall, error: activeCallError } = await activeCallQuery.maybeSingle() as { data: { id: string } | null; error: unknown }
      if (activeCallError) throw activeCallError
      if (activeCall) return false
      return CallService.triggerAgentCallForAgent(lead.id, agentId, { isPriority: true })
    }

    const primaryAgentId = lastCall?.agent_id ?? null
    if (primaryAgentId) {
      excludedAgentIds.add(primaryAgentId)
      if (await tryAgent(primaryAgentId)) {
        return { success: true, data: { queued: false }, message: 'Your request has been sent to the agent.' }
      }
    }

    let useGlobalOrder = false
    for (let attempt = 0; attempt < 100; attempt++) {
      const agent = await getNextAutoCallAgent(
        lead.organization_id,
        useGlobalOrder ? null : share.property_id,
        Array.from(excludedAgentIds),
        lead.branch_id
      )
      if (!agent && !useGlobalOrder) {
        useGlobalOrder = true
        attempt--
        continue
      }
      if (!agent) break
      excludedAgentIds.add(agent.id)
      if (await tryAgent(agent.id)) {
        return { success: true, data: { queued: false }, message: 'Your request has been sent to an available agent.' }
      }
    }

    let orgAgentsQuery = admin.from('profiles')
      .select('id')
      .eq('organization_id', lead.organization_id)
      .eq('is_active', true)
      .in('role', ['sales_agent', 'sales_manager', 'admin', 'field_executive'])
    if (lead.branch_id) orgAgentsQuery = orgAgentsQuery.eq('branch_id', lead.branch_id)
    const { data: orgAgents, error: agentsError } = await orgAgentsQuery as {
        data: Array<{ id: string }> | null; error: unknown
      }
    if (agentsError) throw agentsError
    const deferredExclusions = primaryAgentId
      ? (orgAgents ?? []).map((agent) => agent.id).filter((id) => id !== primaryAgentId)
      : []
    const queueEntry = await enqueueLead(lead.id, true, lead.organization_id, { excludedAgentIds: deferredExclusions })
    if (queueEntry.alreadyQueued) {
      const { error: queueUpdateError } = await admin.from('call_queue')
        .update({ priority: 1, excluded_agent_ids: deferredExclusions } as never)
        .eq('id', queueEntry.id)
        .eq('status', 'pending')
      if (queueUpdateError) throw queueUpdateError
    }
    return { success: true, data: { queued: true }, message: 'All agents are busy. Your request has been queued as a priority call.' }
  } catch (error) {
    console.error('Property microsite call request failed:', error)
    return { success: false, error: 'We could not connect your request. Please try again shortly.' }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CREATE LEAD
// ─────────────────────────────────────────────────────────────────────────────
export async function createLeadFromReferral(
  callId: string,
  referralName: string,
  phoneNumber: string
): Promise<ActionResult<{ id: string }>> {
  const parsedInput = z.object({
    callId: z.string().uuid(),
    referralName: z.string().trim().min(2).max(100),
    phoneNumber: z.string().trim().regex(/^[+]?\d[\d\s\-()]{6,19}$/, 'Enter a valid referral phone number.'),
  }).safeParse({ callId, referralName, phoneNumber })
  if (!parsedInput.success) return { success: false, error: 'Enter the referral name and a valid phone number.' }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated.' }
  const normalizedReferralPhone = normalizeIndiaPhone(parsedInput.data.phoneNumber)

  try {
    const { data: call, error: callError } = await ctx.supabase.from('calls')
      .select('id, lead_id, organization_id, agent_id, referral')
      .eq('id', parsedInput.data.callId)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as { data: { id: string; lead_id: string; organization_id: string; agent_id: string | null; referral: unknown } | null; error: unknown }
    if (callError) throw callError
    if (!call) return { success: false, error: 'Call not found in your organization.' }

    const referralSchema = z.object({
      name: z.string().nullable().optional(),
      relation: z.string().nullable().optional(),
      requirements: z.string().nullable().optional(),
    })
    const referralResult = referralSchema.safeParse(call.referral)
    if (!referralResult.success || !call.referral) return { success: false, error: 'This call has no unconverted referral.' }

    const { data: originalLead, error: originalLeadError } = await ctx.supabase.from('leads')
      .select('id, full_name, phone')
      .eq('id', call.lead_id)
      .eq('organization_id', ctx.profile.organization_id)
      .maybeSingle() as { data: { id: string; full_name: string; phone: string } | null; error: unknown }
    if (originalLeadError) throw originalLeadError
    if (!originalLead) return { success: false, error: 'The referring lead could not be found.' }

    if (normalizePhoneForComparison(normalizedReferralPhone) === normalizePhoneForComparison(normalizeIndiaPhone(originalLead.phone))) {
      const { error: duplicatePhoneActivityError } = await ctx.supabase.from('lead_activities').insert({
        lead_id: originalLead.id,
        organization_id: ctx.profile.organization_id,
        performed_by: ctx.profile.id,
        type: 'note',
        title: 'AI referral phone matches the original customer',
        body: `AI detected a referral (Name: ${parsedInput.data.referralName}), but the phone number provided was the same as the current customer. Agent must collect the correct number.`,
        metadata: { call_id: call.id, referral_name: parsedInput.data.referralName, duplicate_phone: true },
      } as never)
      if (duplicatePhoneActivityError) throw duplicatePhoneActivityError
      revalidatePath(`/leads/${originalLead.id}`)
      return { success: false, error: 'This phone number matches the current customer. Collect the referral’s correct number before creating a lead.' }
    }

    // Claim the referral by clearing the JSON before insertion so concurrent clicks
    // cannot create duplicate leads. Restore it if lead insertion fails.
    const { data: claim, error: claimError } = await ctx.supabase.from('calls')
      .update({ referral: null } as never)
      .eq('id', call.id).eq('organization_id', ctx.profile.organization_id)
      .not('referral', 'is', null).select('id').maybeSingle() as { data: { id: string } | null; error: unknown }
    if (claimError) throw claimError
    if (!claim) return { success: false, error: 'This referral has already been converted.' }

    const referral = referralResult.data
    const leadNotes = [
      `Referred by ${originalLead.full_name}.`,
      referral.requirements?.trim() ? `Referral requirements: ${referral.requirements.trim()}` : null,
    ].filter(Boolean).join('\n')
    const { data: newLead, error: insertError } = await ctx.supabase.from('leads')
      .insert({
        organization_id: ctx.profile.organization_id,
        full_name: parsedInput.data.referralName,
        phone: normalizedReferralPhone,
        source: 'referral',
        status: 'new',
        priority: 'medium',
        notes: leadNotes,
        referred_by_name: originalLead.full_name,
        referred_by_relation: referral.relation?.trim() || null,
        assigned_to: call.agent_id,
        assigned_at: call.agent_id ? new Date().toISOString() : null,
      } as never).select('id').single() as { data: { id: string } | null; error: unknown }
    if (insertError || !newLead) {
      await ctx.supabase.from('calls').update({ referral: call.referral as never } as never)
        .eq('id', call.id).eq('organization_id', ctx.profile.organization_id).is('referral', null)
      throw insertError ?? new Error('Could not create the referred lead.')
    }

    try {
      await LeadAssignmentService.initializeLeadLifecycle(newLead.id, ctx.profile.organization_id, ctx.profile.id)
    } catch (lifecycleError) {
      console.error('Referral lead was created but its initial lifecycle could not be initialized:', lifecycleError)
    }

    try {
      await enqueueLead(newLead.id, false, ctx.profile.organization_id)
    } catch (queueError) {
      console.error('Referral lead was created but could not be queued for an Ainvox call:', queueError)
    }

    const { error: activityError } = await ctx.supabase.from('lead_activities').insert({
      lead_id: originalLead.id,
      organization_id: ctx.profile.organization_id,
      performed_by: ctx.profile.id,
      type: 'note',
      title: 'Referral converted to a new lead.',
      body: `${parsedInput.data.referralName} was created as a referral lead.`,
      metadata: { call_id: call.id, referred_lead_id: newLead.id },
    } as never)
    if (activityError) console.error('Referral lead created, but original lead activity could not be logged:', activityError)

    revalidatePath('/leads')
    revalidatePath(`/leads/${originalLead.id}`)
    revalidatePath(`/leads/${newLead.id}`)
    return { success: true, data: { id: newLead.id }, message: 'Referral converted to a new lead.' }
  } catch (error) {
    console.error('Failed to convert AI referral:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Could not create a lead from this referral.' }
  }
}

export async function createLeadAction(input: CreateLeadInput): Promise<ActionResult<{ id: string; existing?: boolean }>> {
  const parsed = createLeadSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed',
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { profile } = ctx
  const data = parsed.data
  const normalizedPhone = normalizeIndiaPhone(data.phone)
  const normalizedAlternatePhone = data.alternate_phone ? normalizeIndiaPhone(data.alternate_phone) : ''
  let referralFields: {
    referredByName: string | null
    referredByRelation: string | null
    metadata: Record<string, unknown>
  } = { referredByName: null, referredByRelation: null, metadata: {} }
  if (data.is_referral) {
    type SelectedReferrer = { id: string; full_name: string; phone: string | null; branch_id: string | null }
    let selectedReferrer: SelectedReferrer | null = null
    if (data.referred_by_lead_id) {
      const { data: referrer, error: referrerError } = await (createAdminClient() as any).from('leads')
        .select('id, full_name, phone, branch_id')
        .eq('id', data.referred_by_lead_id)
        .eq('organization_id', profile.organization_id)
        .maybeSingle() as { data: SelectedReferrer | null; error: unknown }
      if (referrerError) return { success: false, error: 'Could not verify the selected CRM referrer.' }
      if (!referrer) return { success: false, error: 'The selected CRM referrer is no longer available.' }
      selectedReferrer = referrer
    }
    let branchName: string | null = null
    if (selectedReferrer?.branch_id) {
      const { data: branch } = await (createAdminClient() as any).from('branches').select('name')
        .eq('id', selectedReferrer.branch_id).eq('organization_id', profile.organization_id).maybeSingle() as {
          data: { name: string } | null
        }
      branchName = branch?.name || null
    }
    referralFields = {
      referredByName: selectedReferrer?.full_name || data.referred_by_name?.trim() || null,
      referredByRelation: data.referred_by_relation || null,
      metadata: selectedReferrer ? {
        referred_by_lead_id: selectedReferrer.id,
        referred_by_phone: selectedReferrer.phone,
        referred_by_branch_id: selectedReferrer.branch_id,
        referred_by_branch_name: branchName,
        referred_by_is_crm: true,
      } : {
        referred_by_lead_id: null,
        referred_by_phone: null,
        referred_by_branch_id: null,
        referred_by_branch_name: null,
        referred_by_is_crm: false,
      },
    }
  }

  const { data: existingLead, error: duplicateLookupError } = await ctx.supabase.from('leads')
    .select('id, full_name, phone, interested_in, budget_min, budget_max, location_preference, status, metadata, assigned_to')
    .eq('organization_id', profile.organization_id)
    .eq('phone', normalizedPhone)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle() as { data: { id: string; full_name: string; phone: string; interested_in: string | null; budget_min: number | null; budget_max: number | null; location_preference: string | null; status: string; metadata: Record<string, unknown> | null; assigned_to: string | null } | null; error: unknown }

  if (duplicateLookupError) return { success: false, error: 'Could not check for an existing lead. Please try again.' }
  if (existingLead) {
    const newRequirements = {
      interested_in: data.interested_in || existingLead.interested_in,
      budget_min: data.budget_min ?? existingLead.budget_min,
      budget_max: data.budget_max ?? existingLead.budget_max,
      location_preference: data.location_preference || existingLead.location_preference,
    }
    const nextStatus = data.interested_in || data.budget_min != null || data.budget_max != null || data.location_preference
      ? 'interested'
      : 'new'
    const { error: updateError } = await ctx.supabase.from('leads').update({
      full_name: data.full_name,
      email: data.email || undefined,
      alternate_phone: normalizedAlternatePhone || undefined,
      interested_in: newRequirements.interested_in,
      budget_min: newRequirements.budget_min,
      budget_max: newRequirements.budget_max,
      location_preference: newRequirements.location_preference,
      status: nextStatus,
      ...(data.is_referral ? {
        referred_by_name: referralFields.referredByName,
        referred_by_relation: referralFields.referredByRelation,
        metadata: { ...(existingLead.metadata || {}), ...referralFields.metadata },
      } : {}),
    } as never).eq('id', existingLead.id).eq('organization_id', profile.organization_id)
    if (updateError) return { success: false, error: 'Could not update the existing lead.' }

    const oldRequirements = {
      interested_in: existingLead.interested_in,
      budget_min: existingLead.budget_min,
      budget_max: existingLead.budget_max,
      location_preference: existingLead.location_preference,
    }
    const source = data.is_referral ? 'referral' : data.source
    const { error: activityError } = await ctx.supabase.from('lead_activities').insert({
      lead_id: existingLead.id,
      organization_id: profile.organization_id,
      performed_by: profile.id,
      type: 'note',
      title: 'Returning Customer',
      body: `Customer returned via ${source}. Previous requirements: ${JSON.stringify(oldRequirements)}. New requirements: ${JSON.stringify(newRequirements)}.`,
      metadata: { source, previous_requirements: oldRequirements, new_requirements: newRequirements, ...(data.is_referral ? referralFields.metadata : {}) },
    } as never)
    if (activityError) console.error('Returning customer updated, but activity logging failed:', activityError)
    try {
      await enqueueLead(existingLead.id, data.priority_call || data.priority === 'hot', profile.organization_id, {
        assignedAgentId: existingLead.assigned_to,
      })
    } catch (queueError) {
      console.error('Returning customer updated but could not be queued for an Ainvox call:', queueError)
    }
    revalidatePath('/leads')
    revalidatePath(`/leads/${existingLead.id}`)
    return { success: true, data: { id: existingLead.id, existing: true }, message: 'Existing lead found and updated with this inquiry.' }
  }

  // Auto-assign an agent
  const assignedTo = await autoAssignAgent(profile.organization_id, ctx.branchId)

  const insertData = {
    organization_id: profile.organization_id,
    branch_id: ctx.branchId,
    full_name: data.full_name,
    phone: normalizedPhone,
    email: data.email || null,
    alternate_phone: normalizedAlternatePhone || null,
    source: data.is_referral ? 'referral' : data.source,
    referred_by_name: referralFields.referredByName,
    referred_by_relation: referralFields.referredByRelation,
    status: data.status,
    priority: data.priority,
    interested_in: data.interested_in || null,
    budget_min: data.budget_min || null,
    budget_max: data.budget_max || null,
    location_preference: data.location_preference || null,
    notes: data.notes || null,
    assigned_to: assignedTo,
    assigned_at: assignedTo ? new Date().toISOString() : null,
  }

  const { data: lead, error } = await ctx.supabase
    .from('leads')
    .insert(insertData as never)
    .select('id')
    .single() as { data: { id: string } | null; error: Error | null }

  if (error || !lead) {
    return { success: false, error: 'Failed to create lead. Please try again.' }
  }

  let lifecycleId: string | null = null
  try {
    lifecycleId = await LeadAssignmentService.initializeLeadLifecycle(lead.id, profile.organization_id, profile.id)
  } catch (lifecycleError) {
    console.error('Lead was created but its initial lifecycle could not be initialized:', lifecycleError)
  }

  // Log activity
  await ctx.supabase.from('lead_activities').insert({
    lead_id: lead.id,
    organization_id: profile.organization_id,
    lifecycle_id: lifecycleId,
    performed_by: profile.id,
    type: 'note',
    title: 'Lead created',
    body: data.notes || null,
    metadata: { source: data.is_referral ? 'referral' : data.source, assigned_to: assignedTo, ...referralFields.metadata },
  } as never)

  revalidatePath('/leads')

  // Queue standard lead calls. Reception's explicit auto-call action remains a direct bypass.
  if (lead.id) {
    let queuedForCallbackAt: string | null = null
    try {
      const queued = await enqueueLead(lead.id, data.priority_call || data.priority === 'hot', profile.organization_id, {
        assignedAgentId: assignedTo,
      })
      if (queued.delayed) queuedForCallbackAt = queued.scheduledAt
    } catch (queueError) {
      console.error('Lead was created but could not be queued for an Ainvox call:', queueError)
    }

    // Trigger realtime notification to the assigned agent
    if (assignedTo) {
      NotificationService.sendNotification({
        organizationId: profile.organization_id,
        userId: assignedTo,
        type: 'lead_assigned',
        title: 'New Lead Assigned 👤',
        body: `${data.full_name} is now assigned to you. Source: ${(data.is_referral ? 'referral' : data.source).toUpperCase()}.${queuedForCallbackAt ? ` Queued for callback at ${new Date(queuedForCallbackAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}.` : ''}`,
        data: { lead_id: lead.id },
      }).catch((err) => console.error('Failed to dispatch lead assignment notification:', err))
    }
  }

  return { success: true, data: { id: lead.id }, message: 'Lead created successfully!' }
}

// ─────────────────────────────────────────────────────────────────────────────
// UPDATE LEAD STATUS
// ─────────────────────────────────────────────────────────────────────────────
export async function updateLeadStatusAction(
  input: UpdateLeadStatusInput
): Promise<ActionResult> {
  const parsed = updateLeadStatusSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: 'Invalid input' }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  // Get old status for activity log
  const { data: oldLead } = await ctx.supabase
    .from('leads')
    .select('status')
    .eq('id', parsed.data.id)
    .eq('organization_id', ctx.profile.organization_id)
    .single() as { data: { status: string } | null }

  if (parsed.data.status === 'site_visit_scheduled' && !(await hasPendingSiteVisit(ctx.supabase, parsed.data.id, ctx.profile.organization_id))) {
    return { success: false, error: 'Please schedule a site visit follow-up before setting this status.' }
  }

  const { error } = await ctx.supabase
    .from('leads')
    .update({ status: parsed.data.status } as never)
    .eq('id', parsed.data.id)
    .eq('organization_id', ctx.profile.organization_id)

  if (error) return { success: false, error: 'Failed to update status' }

  // Log activity
  await ctx.supabase.from('lead_activities').insert({
    lead_id: parsed.data.id,
    organization_id: ctx.profile.organization_id,
    performed_by: ctx.profile.id,
    type: 'status_change',
    title: `Status changed to ${parsed.data.status}`,
    body: `Previous status: ${oldLead?.status ?? 'unknown'}`,
  } as never)

  return { success: true, data: undefined }
}

// ─────────────────────────────────────────────────────────────────────────────
// ADD NOTE TO LEAD
// ─────────────────────────────────────────────────────────────────────────────
export async function addLeadNoteAction(input: AddLeadNoteInput): Promise<ActionResult> {
  const parsed = addLeadNoteSchema.safeParse(input)
  if (!parsed.success) return { success: false, error: 'Note cannot be empty' }

  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const { error } = await ctx.supabase.from('lead_activities').insert({
    lead_id: parsed.data.lead_id,
    organization_id: ctx.profile.organization_id,
    performed_by: ctx.profile.id,
    type: 'note',
    title: 'Note added',
    body: parsed.data.body,
  } as never)

  if (error) return { success: false, error: 'Failed to add note' }

  return { success: true, data: undefined, message: 'Note added' }
}

/** Starts the existing Ainvox bridge for an authenticated agent from the pre-call brief. */
export async function startPreCallForLead(leadId: string): Promise<ActionResult<{ callStarted: boolean }>> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated.' }
  const { data: lead, error } = await ctx.supabase.from('leads')
    .select('id, assigned_to')
    .eq('id', leadId)
    .eq('organization_id', ctx.profile.organization_id)
    .maybeSingle() as { data: { id: string; assigned_to: string | null } | null; error: unknown }
  if (error || !lead) return { success: false, error: 'Lead not found in your organization.' }

  try {
    const callStarted = lead.assigned_to
      ? await CallService.triggerAgentCallForAgent(lead.id, lead.assigned_to)
      : await CallService.triggerAgentCall(lead.id)
    if (!callStarted) return { success: false, error: 'No available assigned agent could be reached.' }
    revalidatePath(`/leads/${leadId}`)
    revalidatePath('/call-board')
    return { success: true, data: { callStarted: true }, message: 'Call initiated.' }
  } catch (cause) {
    console.error('Pre-call bridge could not be started:', cause)
    return { success: false, error: cause instanceof Error ? cause.message : 'Could not start the call.' }
  }
}
