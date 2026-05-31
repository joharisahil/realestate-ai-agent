import { z } from 'zod'

export const createPropertySchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters'),
  description: z.string().optional(),
  location: z.string().min(2, 'Location is required'),
  address: z.string().optional(),
  type: z.enum(['apartment', 'villa', 'commercial', 'plot', 'other']),
  price: z.preprocess((val) => Number(val), z.number().min(0, 'Price must be a positive number')),
  bedrooms: z.preprocess((val) => (val === '' || val === undefined || val === null ? null : Number(val)), z.number().min(0).nullable().optional()),
  bathrooms: z.preprocess((val) => (val === '' || val === undefined || val === null ? null : Number(val)), z.number().min(0).nullable().optional()),
  area_sqft: z.preprocess((val) => (val === '' || val === undefined || val === null ? null : Number(val)), z.number().min(0).nullable().optional()),
  furnishing: z.enum(['unfurnished', 'semi-furnished', 'fully-furnished']).nullable().optional(),
  availability: z.enum(['available', 'sold', 'rented']).default('available'),
  amenities: z.array(z.string()).default([]),
  owner_name: z.string().optional(),
  owner_phone: z.string().optional(),
  owner_email: z.string().optional(),
})

export type CreatePropertyInput = z.infer<typeof createPropertySchema>
