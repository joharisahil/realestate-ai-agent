import { createAdminClient } from '@/lib/supabase/admin'

type PropertyRequirements = {
  budget_min?: number | null
  budget_max?: number | null
  configuration?: string | null
  location?: string | null
  property_type?: string | null
}

export type MatchedProperty = {
  id: string
  title: string
  location: string
  address: string | null
  type: string
  price: number
  bedrooms: number | null
  bathrooms: number | null
  furnishing: string | null
  availability: string
  amenities: unknown
  description: string | null
  created_at: string
  match_score: number
  match_reason: string
  was_sent?: boolean
  sent_at?: string | null
  view_count?: number
}

/** Find available properties in the given organization that fit the lead's AI requirements. */
export async function findMatchingProperties(
  requirements: PropertyRequirements | null | undefined,
  organizationId: string
): Promise<MatchedProperty[]> {
  const criteria = requirements ?? {}
  const budgetMin = typeof criteria.budget_min === 'number' && Number.isFinite(criteria.budget_min)
    ? criteria.budget_min
    : null
  const budgetMax = typeof criteria.budget_max === 'number' && Number.isFinite(criteria.budget_max)
    ? criteria.budget_max
    : null
  const configuration = typeof criteria.configuration === 'string' ? criteria.configuration.trim() : ''
  const bedroomMatch = configuration.match(/(\d+)\s*BHK/i)
  const requiredBedrooms = bedroomMatch ? Number(bedroomMatch[1]) : null
  const location = typeof criteria.location === 'string' ? criteria.location.trim() : ''
  const propertyType = typeof criteria.property_type === 'string' ? criteria.property_type.trim() : ''

  const admin = createAdminClient()
  // Database types have an older availability_status/furnishing shape; migrations
  // define the actual inventory columns as availability and furnishing.
  let query: any = admin
    .from('properties')
    .select('id, title, location, address, type, price, bedrooms, bathrooms, furnishing, availability, amenities, description, created_at')
    .eq('organization_id', organizationId)
    .eq('availability', 'available')

  if (budgetMin !== null) query = query.gte('price', budgetMin * 0.9)
  if (budgetMax !== null) query = query.lte('price', budgetMax * 1.1)
  if (requiredBedrooms !== null) query = query.eq('bedrooms', requiredBedrooms)
  if (location) query = query.ilike('location', `%${location}%`)
  if (propertyType) query = query.ilike('type', propertyType)

  const hasCriteria = budgetMin !== null || budgetMax !== null || requiredBedrooms !== null || Boolean(location) || Boolean(propertyType)
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(hasCriteria ? 100 : 3) as { data: Array<Omit<MatchedProperty, 'match_score' | 'match_reason'>> | null; error: unknown }

  if (error) throw error

  return (data ?? []).map(property => {
    const matches: string[] = []
    const considered: string[] = []

    if (budgetMin !== null || budgetMax !== null) {
      considered.push('budget')
      if ((budgetMin === null || property.price >= budgetMin) && (budgetMax === null || property.price <= budgetMax)) {
        matches.push('budget')
      }
    }
    if (requiredBedrooms !== null) {
      considered.push('configuration')
      if (property.bedrooms === requiredBedrooms) matches.push('configuration')
    }
    if (location) {
      considered.push('location')
      if (property.location.toLocaleLowerCase().includes(location.toLocaleLowerCase())) matches.push('location')
    }
    if (propertyType) {
      considered.push('property type')
      if (property.type.toLocaleLowerCase() === propertyType.toLocaleLowerCase()) matches.push('property type')
    }

    const matchScore = considered.length ? Math.round((matches.length / considered.length) * 100) : 0
    const reasons = matches.map(match => `Matches ${match}`)
    if (budgetMin !== null || budgetMax !== null) {
      const withinFlexibleBudget = (budgetMin === null || property.price >= budgetMin * 0.9) &&
        (budgetMax === null || property.price <= budgetMax * 1.1)
      if (!matches.includes('budget') && withinFlexibleBudget) reasons.push('Within 10% budget flexibility')
    }

    return {
      ...property,
      match_score: matchScore,
      match_reason: reasons.length ? reasons.join(' · ') : 'Available property; no specific requirements matched.',
    }
  }).sort((a, b) => b.match_score - a.match_score)
}
