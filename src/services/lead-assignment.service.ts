import { createAdminClient } from '@/lib/supabase/admin'
import { ensureInitialLifecycle } from '@/services/lead-lifecycle.service'

export type AssignmentMode = 'round_robin' | 'least_busy'

interface OrgSettings {
  lead_assignment_mode?: AssignmentMode
  lead_assignment_fallback_agent?: string
}

/**
 * Lead Assignment Engine for EstateFlow CRM.
 * Implements Round-Robin, Least-Busy, availability-aware routing, and robust fallback rules.
 */
export class LeadAssignmentService {
  static async initializeLeadLifecycle(leadId: string, organizationId: string, startedBy?: string | null) {
    return ensureInitialLifecycle(leadId, organizationId, startedBy)
  }

  /**
   * Automatically select and assign an agent to a new lead.
   * Updates last_assigned_at for the assigned agent to keep sequential tracking correct.
   */
  static async selectAgent(organizationId: string, branchId?: string | null): Promise<string | null> {
    const admin = createAdminClient()

    // 1. Fetch organization settings
    const { data: org } = await admin
      .from('organizations')
      .select('settings')
      .eq('id', organizationId)
      .single() as { data: { settings: OrgSettings | null } | null }

    const settings = org?.settings || {}
    const { data: branch } = branchId
      ? await admin.from('branches').select('assignment_mode').eq('id', branchId).eq('organization_id', organizationId).maybeSingle() as { data: { assignment_mode: AssignmentMode } | null }
      : { data: null }
    const mode = branch?.assignment_mode || settings.lead_assignment_mode || 'round_robin'
    const fallbackAgentId = settings.lead_assignment_fallback_agent

    console.log(`🤖 Lead Assignment triggered. Org: ${organizationId}, Mode: ${mode}`)

    // 2. Fetch all active and available sales agents in organization
    let agentQuery = admin
      .from('profiles')
      .select('id, full_name, role, last_assigned_at')
      .eq('organization_id', organizationId)
      .eq('is_available', true)
      .eq('is_active', true)
      .in('role', ['sales_agent', 'sales_manager', 'admin'])
    if (branchId) agentQuery = agentQuery.eq('branch_id', branchId)
    const { data: agents } = await agentQuery as {
        data: Array<{
          id: string
          full_name: string
          role: string
          last_assigned_at: string | null
        }> | null
      }

    let assignedAgentId: string | null = null

    if (agents && agents.length > 0) {
      if (mode === 'least_busy') {
        // ─── LEAST BUSY ALGORITHM ──────────────────────────────────────────
        // Count active leads (not converted/lost/junk) assigned to each agent
        let activeLeadsQuery = admin
          .from('leads')
          .select('assigned_to')
          .eq('organization_id', organizationId)
          .not('status', 'in', '("converted","lost","junk")')
          .not('assigned_to', 'is', null)
        if (branchId) activeLeadsQuery = activeLeadsQuery.eq('branch_id', branchId)
        const { data: activeLeads } = await activeLeadsQuery as { data: Array<{ assigned_to: string }> | null }

        const leadCounts: Record<string, number> = {}
        agents.forEach((a) => {
          leadCounts[a.id] = 0
        })
        
        if (activeLeads) {
          activeLeads.forEach((l) => {
            if (leadCounts[l.assigned_to] !== undefined) {
              leadCounts[l.assigned_to]++
            }
          })
        }

        // Sort agents by active lead count ascending.
        // Tie-breaker: least recently assigned agent first (oldest last_assigned_at)
        const sortedAgents = [...agents].sort((a, b) => {
          const countA = leadCounts[a.id]
          const countB = leadCounts[b.id]
          if (countA !== countB) return countA - countB

          const dateA = a.last_assigned_at ? new Date(a.last_assigned_at).getTime() : 0
          const dateB = b.last_assigned_at ? new Date(b.last_assigned_at).getTime() : 0
          return dateA - dateB
        })

        assignedAgentId = sortedAgents[0].id
        console.log(`🎯 Least Busy: Assigned to ${sortedAgents[0].full_name} with ${leadCounts[assignedAgentId]} active leads.`)
      } else {
        // ─── ROUND ROBIN ALGORITHM (DEFAULT) ────────────────────────────────
        // Sort by last_assigned_at ascending (nulls first so new agents get leads first)
        const sortedAgents = [...agents].sort((a, b) => {
          if (!a.last_assigned_at) return -1
          if (!b.last_assigned_at) return 1
          return new Date(a.last_assigned_at).getTime() - new Date(b.last_assigned_at).getTime()
        })

        assignedAgentId = sortedAgents[0].id
        console.log(`🎯 Round Robin: Assigned to ${sortedAgents[0].full_name} (Last assigned: ${sortedAgents[0].last_assigned_at}).`)
      }
    }

    // 3. Robust Fallback Rules (If no available agents are found)
    if (!assignedAgentId) {
      console.log('⚠️ No available agents found. Applying fallback logic...')
      
      // Fallback A: Check if a dedicated fallback agent is configured
      if (fallbackAgentId) {
        let fallbackQuery = admin
          .from('profiles')
          .select('id')
          .eq('id', fallbackAgentId)
          .eq('is_active', true)
        if (branchId) fallbackQuery = fallbackQuery.eq('branch_id', branchId)
        const { data: configuredFallback } = await fallbackQuery.maybeSingle() as { data: { id: string } | null }
        
        if (configuredFallback) {
          assignedAgentId = configuredFallback.id
          console.log(`🛡️ Fallback A: Assigned to configured fallback agent ID: ${assignedAgentId}`)
        }
      }

      // Fallback B: Assign to the first active admin or sales manager in the organization
      if (!assignedAgentId) {
        let adminUserQuery = admin
          .from('profiles')
          .select('id, full_name')
          .eq('organization_id', organizationId)
          .eq('is_active', true)
          .in('role', ['admin', 'sales_manager'])
          .order('created_at', { ascending: true })
          .limit(1)
        if (branchId) adminUserQuery = adminUserQuery.eq('branch_id', branchId)
        const { data: adminUser } = await adminUserQuery.maybeSingle() as { data: { id: string; full_name: string } | null }

        if (adminUser) {
          assignedAgentId = adminUser.id
          console.log(`🛡️ Fallback B: Assigned to first organization Admin/Manager: ${adminUser.full_name}`)
        }
      }

      // Fallback C: Assign to any active profile in the organization
      if (!assignedAgentId) {
        let anyUserQuery = admin
          .from('profiles')
          .select('id, full_name')
          .eq('organization_id', organizationId)
          .eq('is_active', true)
          .limit(1)
        if (branchId) anyUserQuery = anyUserQuery.eq('branch_id', branchId)
        const { data: anyUser } = await anyUserQuery.maybeSingle() as { data: { id: string; full_name: string } | null }

        if (anyUser) {
          assignedAgentId = anyUser.id
          console.log(`🛡️ Fallback C: Assigned to any active organization profile: ${anyUser.full_name}`)
        }
      }
    }

    // 4. Update the assigned agent's tracking timestamp
    if (assignedAgentId) {
      await admin
        .from('profiles')
        .update({ last_assigned_at: new Date().toISOString() } as never)
        .eq('id', assignedAgentId)
    }

    return assignedAgentId
  }
}
