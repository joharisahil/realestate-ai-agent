'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import {
  checkLifecycleTriggerForLead,
  revertLifecycleForLead,
  startNewLifecycleForLead,
} from '@/services/lead-lifecycle.service'

async function getLifecycleActionContext(leadId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase.from('profiles').select('id, organization_id').eq('id', user.id)
    .maybeSingle() as { data: { id: string; organization_id: string } | null }
  if (!profile) return null
  const { data: lead } = await supabase.from('leads').select('id, organization_id').eq('id', leadId)
    .eq('organization_id', profile.organization_id).maybeSingle() as {
      data: { id: string; organization_id: string } | null
    }
  return lead ? { user, profile, lead } : null
}

export async function startNewLifecycle(leadId: string, triggerReason: string) {
  const context = await getLifecycleActionContext(leadId)
  if (!context) return { success: false, error: 'Lead not found or you are not authorized.' }
  const lifecycleId = await startNewLifecycleForLead(leadId, triggerReason, context.user.id)
  revalidatePath('/leads')
  revalidatePath(`/leads/${leadId}`)
  return { success: true, lifecycleId }
}

export async function revertToLastLifecycle(leadId: string) {
  const context = await getLifecycleActionContext(leadId)
  if (!context) return { success: false, error: 'Lead not found or you are not authorized.' }
  const lifecycleId = await revertLifecycleForLead(leadId, context.user.id)
  revalidatePath('/leads')
  revalidatePath(`/leads/${leadId}`)
  return { success: true, lifecycleId }
}

export async function checkLifecycleTrigger(leadId: string) {
  const context = await getLifecycleActionContext(leadId)
  if (!context) return { shouldStartNew: false as const }
  return checkLifecycleTriggerForLead(leadId)
}
