import { createClient } from '@/lib/supabase/server'
import { applyBranchScope, getBranchContext } from '@/modules/branches/context'
import type { Property, PropertyFilters } from './types'

export async function getProperties(orgId: string, filters: PropertyFilters = {}): Promise<Property[]> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== orgId) return []

  let query = supabase
    .from('properties')
    .select('*, images:property_images(*), documents:property_documents(*)')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
  query = applyBranchScope(query, branchContext) as typeof query

  if (filters.search) query = query.ilike('title', `%${filters.search}%`)
  if (filters.location) query = query.ilike('location', `%${filters.location}%`)
  if (filters.type && filters.type !== 'all') query = query.eq('type', filters.type)
  if (filters.furnishing && filters.furnishing !== 'all') query = query.eq('furnishing', filters.furnishing)
  if (filters.availability && filters.availability !== 'all') query = query.eq('availability', filters.availability)
  if (filters.priceMin !== undefined && filters.priceMin !== null) query = query.gte('price', filters.priceMin)
  if (filters.priceMax !== undefined && filters.priceMax !== null) query = query.lte('price', filters.priceMax)
  if (filters.bedrooms !== undefined && filters.bedrooms !== null && filters.bedrooms > 0) query = query.eq('bedrooms', filters.bedrooms)

  const { data, error } = await query as { data: Property[] | null; error: any }
  if (error) {
    console.error('Error fetching properties:', error)
    return []
  }
  return data || []
}

export async function getPropertyById(id: string, orgId: string): Promise<Property | null> {
  const supabase = await createClient()
  const branchContext = await getBranchContext()
  if (!branchContext || branchContext.organizationId !== orgId) return null

  let query = supabase
    .from('properties')
    .select('*, images:property_images(*), documents:property_documents(*)')
    .eq('id', id)
    .eq('organization_id', orgId)
  query = applyBranchScope(query, branchContext) as typeof query
  const { data, error } = await query.single() as { data: Property | null; error: any }

  if (error) {
    console.error('Error fetching property by ID:', error)
    return null
  }
  return data
}