import { z } from 'zod'

export const createFollowUpSchema = z.object({
  lead_id: z.string().uuid('Invalid lead ID'),
  due_at: z.string().min(1, 'Due date is required'),
  type: z.enum(['call', 'whatsapp', 'email', 'site_visit', 'other']).default('call'),
  property_id: z.string().uuid('Invalid property ID').optional().nullable(),
  notes: z.string().max(1000).optional().or(z.literal('')),
  assigned_to: z.string().uuid('Invalid agent ID').optional().or(z.literal('')),
  duplicate_behavior: z.enum(['replace', 'keep']).optional(),
})

export const completeFollowUpSchema = z.object({
  id: z.string().uuid('Invalid follow-up ID'),
  outcome_notes: z.string().max(1000).optional().or(z.literal('')),
  outcome: z.enum(['completed', 'no_show']).optional().default('completed'),
  gps_photo_data_url: z.string().max(900_000).optional(),
  gps_latitude: z.number().finite().optional(),
  gps_longitude: z.number().finite().optional(),
})

export const snoozeFollowUpSchema = z.object({
  id: z.string().uuid('Invalid follow-up ID'),
  due_at: z.string().min(1, 'Due date is required'),
})

export type CreateFollowUpInput = z.infer<typeof createFollowUpSchema>
export type CompleteFollowUpInput = z.input<typeof completeFollowUpSchema>
export type SnoozeFollowUpInput = z.infer<typeof snoozeFollowUpSchema>
