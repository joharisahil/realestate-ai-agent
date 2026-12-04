import { z } from 'zod'

export const createFollowUpSchema = z.object({
  lead_id: z.string().uuid('Invalid lead ID'),
  due_at: z.string().min(1, 'Due date is required'),
  type: z.enum(['call', 'whatsapp', 'email', 'site_visit', 'other']).default('call'),
  property_id: z.string().uuid('Invalid property ID').optional().nullable(),
  notes: z.string().max(1000).optional().or(z.literal('')),
  assigned_to: z.string().uuid('Invalid agent ID').optional().or(z.literal('')),
})

export const completeFollowUpSchema = z.object({
  id: z.string().uuid('Invalid follow-up ID'),
  outcome_notes: z.string().max(1000).optional().or(z.literal('')),
})

export const snoozeFollowUpSchema = z.object({
  id: z.string().uuid('Invalid follow-up ID'),
  due_at: z.string().min(1, 'Due date is required'),
})

export type CreateFollowUpInput = z.infer<typeof createFollowUpSchema>
export type CompleteFollowUpInput = z.infer<typeof completeFollowUpSchema>
export type SnoozeFollowUpInput = z.infer<typeof snoozeFollowUpSchema>
