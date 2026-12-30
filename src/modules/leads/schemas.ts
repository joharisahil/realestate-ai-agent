import { z } from 'zod'

export const createLeadSchema = z.object({
  full_name: z.string().min(2, 'Name must be at least 2 characters').max(100),
  phone: z
    .string()
    .min(7, 'Enter a valid phone number')
    .regex(/^[+]?[\d\s\-()]{7,20}$/, 'Invalid phone number'),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  alternate_phone: z
    .string()
    .regex(/^[+]?[\d\s\-()]{7,20}$/, 'Invalid phone number')
    .optional()
    .or(z.literal('')),
  source: z.enum([
    'facebook', 'instagram', 'whatsapp', 'website',
    'magicbricks', 'housing', 'manual', 'api', 'referral', '99acres',
  ]).default('manual'),
  is_referral: z.boolean().optional().default(false),
  referred_by_name: z.string().max(100).optional().or(z.literal('')),
  referred_by_relation: z.enum(['friend', 'family', 'colleague', 'other']).optional().or(z.literal('')),
  referred_by_lead_id: z.string().uuid().optional().or(z.literal('')),
  referred_by_phone: z.string().max(30).optional().or(z.literal('')),
  referred_by_branch_id: z.string().uuid().optional().or(z.literal('')),
  referred_by_branch_name: z.string().max(120).optional().or(z.literal('')),
  referred_by_is_crm: z.boolean().optional(),
  status: z.enum([
    'new', 'contacted', 'interested', 'site_visit_scheduled',
    'site_visit_done', 'negotiation', 'converted', 'lost', 'junk',
  ]).default('new'),
  priority: z.enum(['low', 'medium', 'high', 'hot']).default('medium'),
  priority_call: z.boolean().optional().default(false),
  interested_in: z.string().max(200).optional().or(z.literal('')),
  budget_min: z.coerce.number().min(0).optional(),
  budget_max: z.coerce.number().min(0).optional(),
  location_preference: z.string().max(200).optional().or(z.literal('')),
  notes: z.string().max(2000).optional().or(z.literal('')),
})

export const updateLeadStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum([
    'new', 'contacted', 'interested', 'site_visit_scheduled',
    'site_visit_done', 'negotiation', 'converted', 'lost', 'junk',
  ]),
})

export const addLeadNoteSchema = z.object({
  lead_id: z.string().uuid(),
  body: z.string().min(1, 'Note cannot be empty').max(2000),
})

export type CreateLeadInput = z.infer<typeof createLeadSchema>
export type UpdateLeadStatusInput = z.infer<typeof updateLeadStatusSchema>
export type AddLeadNoteInput = z.infer<typeof addLeadNoteSchema>
