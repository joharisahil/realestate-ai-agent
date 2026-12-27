import { z } from 'zod'

const nullableNumber = z.preprocess((val) => {
  if (val === '' || val === undefined || val === null) return null
  const n = Number(val)
  return Number.isFinite(n) ? n : null
}, z.number().min(0, 'Value must be greater than or equal to 0').nullable())

export const createPropertySchema = z.object({
  branch_id: z.string().uuid('Select a valid branch.').nullable().optional(),
  title: z.string().min(3, 'Title must be at least 3 characters'),
  description: z.string().optional(),
  location: z.string().min(2, 'Location is required'),
  address: z.string().optional(),
  type: z.enum(['apartment', 'villa', 'commercial', 'plot', 'other']),
  price: z.preprocess((val) => {
    if (val === '' || val === undefined || val === null) return 0
    const cleaned = typeof val === 'string' ? val.replace(/[^0-9.-]/g, '') : val
    const n = Number(cleaned)
    return Number.isFinite(n) ? n : 0
  }, z.number().min(0, 'Price must be a positive number')),
  bedrooms: nullableNumber,
  bathrooms: nullableNumber,
  area_sqft: nullableNumber,
  furnishing: z.enum(['unfurnished', 'semi-furnished', 'fully-furnished']).nullable().optional(),
  availability: z.enum(['available', 'sold', 'rented']).default('available'),
  amenities: z.array(z.string()).default([]),
  owner_name: z.string().optional(),
  owner_phone: z.string().optional(),
  owner_email: z.string().optional(),
})

export type CreatePropertyInput = z.infer<typeof createPropertySchema>