'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { createPropertySchema, type CreatePropertyInput } from './schemas'
import type { ActionResult } from '@/types'
import { PropertyShareService, type MatchedProspect } from '@/services/property-share.service'
import { getBranchContext } from '@/modules/branches/context'
import { isAdminLike } from '@/lib/permissions'

// Helper to get authenticated context
async function getContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, organization_id, role, branch_id')
    .eq('id', user.id)
    .single() as { data: { id: string; organization_id: string; role: string; branch_id: string | null } | null }

  const branchContext = await getBranchContext()
  return profile ? { supabase, user, profile, branchContext } : null
}

/**
 * Server Action to create a new property
 */
export async function createPropertyAction(input: CreatePropertyInput): Promise<ActionResult<{ id: string }>> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const result = createPropertySchema.safeParse(input)
  if (!result.success) {
    return { success: false, error: result.error.errors[0].message }
  }

  const data = result.data
  const role = ctx.branchContext?.role ?? ctx.profile.role
  if (!isAdminLike(role)) return { success: false, error: 'Only branch admins can create properties.' }

  let branchId = ctx.profile.branch_id
  if (ctx.branchContext?.isSuperadmin) {
    branchId = data.branch_id ?? ctx.branchContext.branchId
    if (!branchId) return { success: false, error: 'Select a branch for this property.' }
    const { data: selectedBranch, error: branchError } = await ctx.supabase.from('branches')
      .select('id').eq('id', branchId).eq('organization_id', ctx.profile.organization_id).eq('is_active', true).maybeSingle()
    if (branchError || !selectedBranch) return { success: false, error: 'The selected branch is unavailable.' }
  }
  if (!branchId) return { success: false, error: 'Your profile is not assigned to a branch.' }

  const { data: newProp, error } = await ctx.supabase
    .from('properties')
    .insert({
      organization_id: ctx.profile.organization_id,
      branch_id: branchId,
      title: data.title,
      description: data.description || null,
      location: data.location,
      address: data.address || null,
      type: data.type,
      price: data.price,
      bedrooms: data.bedrooms ?? null,
      bathrooms: data.bathrooms ?? null,
      area_sqft: data.area_sqft ?? null,
      furnishing: data.furnishing ?? null,
      availability: data.availability,
      amenities: data.amenities,
      owner_name: data.owner_name || null,
      owner_phone: data.owner_phone || null,
      owner_email: data.owner_email || null,
    } as never)
    .select('id')
    .single() as { data: { id: string } | null; error: any }

  if (error || !newProp) {
    console.error('Error creating property:', error)
    return { success: false, error: 'Failed to create property record' }
  }

  revalidatePath('/properties')
  return { success: true, data: { id: newProp.id }, message: 'Property created successfully!' }
}

/**
 * Server Action to update an existing property
 */
export async function updatePropertyAction(id: string, input: CreatePropertyInput): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const result = createPropertySchema.safeParse(input)
  if (!result.success) {
    return { success: false, error: result.error.errors[0].message }
  }

  const data = result.data

  const { error } = await ctx.supabase
    .from('properties')
    .update({
      title: data.title,
      description: data.description || null,
      location: data.location,
      address: data.address || null,
      type: data.type,
      price: data.price,
      bedrooms: data.bedrooms ?? null,
      bathrooms: data.bathrooms ?? null,
      area_sqft: data.area_sqft ?? null,
      furnishing: data.furnishing ?? null,
      availability: data.availability,
      amenities: data.amenities,
      owner_name: data.owner_name || null,
      owner_phone: data.owner_phone || null,
      owner_email: data.owner_email || null,
      updated_at: new Date().toISOString(),
    } as never)
    .eq('id', id)
    .eq('organization_id', ctx.profile.organization_id)

  if (error) {
    console.error('Error updating property:', error)
    return { success: false, error: 'Failed to update property record' }
  }

  revalidatePath('/properties')
  revalidatePath(`/properties/${id}`)
  return { success: true, data: undefined, message: 'Property updated successfully!' }
}

/**
 * Server Action to delete a property and associated media from storage
 */
export async function deletePropertyAction(id: string): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  // 1. Get attachments to delete files from storage if possible
  const { data: images } = await ctx.supabase
    .from('property_images')
    .select('url')
    .eq('property_id', id) as { data: { url: string }[] | null }

  const { data: docs } = await ctx.supabase
    .from('property_documents')
    .select('url')
    .eq('property_id', id) as { data: { url: string }[] | null }

  // 2. Delete database record (cascades image and document relations)
  const { error } = await ctx.supabase
    .from('properties')
    .delete()
    .eq('id', id)
    .eq('organization_id', ctx.profile.organization_id)

  if (error) {
    console.error('Error deleting property:', error)
    return { success: false, error: 'Failed to delete property record' }
  }

  // 3. Try to clean up files in storage
  try {
    const filesToRemove: string[] = []
    
    // Helper to extract file path from URL
    const getFilePathFromUrl = (url: string) => {
      // standard Supabase public storage URL matches:
      // https://<ref>.supabase.co/storage/v1/object/public/properties/org_id/property_id/filename
      const match = url.match(/public\/properties\/(.+)$/)
      return match ? match[1] : null
    }

    if (images) {
      images.forEach(img => {
        const path = getFilePathFromUrl(img.url)
        if (path) filesToRemove.push(path)
      })
    }

    if (docs) {
      docs.forEach(doc => {
        const path = getFilePathFromUrl(doc.url)
        if (path) filesToRemove.push(path)
      })
    }

    if (filesToRemove.length > 0) {
      await ctx.supabase.storage.from('properties').remove(filesToRemove)
    }
  } catch (storageErr) {
    console.error('Warning: Failed to clear media files from storage:', storageErr)
  }

  revalidatePath('/properties')
  return { success: true, data: undefined, message: 'Property deleted successfully!' }
}

/**
 * Server Action to link uploaded media URLs to a property
 */
export async function addPropertyMediaAction(
  propertyId: string,
  imageUrls: string[],
  documentUrls: { title: string; url: string }[]
): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  // 1. Verify property belongs to organization
  const { data: prop, error: propErr } = await ctx.supabase
    .from('properties')
    .select('id')
    .eq('id', propertyId)
    .eq('organization_id', ctx.profile.organization_id)
    .single()

  if (propErr || !prop) {
    return { success: false, error: 'Property not found or unauthorized' }
  }

  // 2. Insert images
  if (imageUrls.length > 0) {
    const imagesToInsert = imageUrls.map(url => ({
      property_id: propertyId,
      url,
    }))
    const { error: imgErr } = await ctx.supabase
      .from('property_images')
      .insert(imagesToInsert as never)
    
    if (imgErr) {
      console.error('Error inserting property images:', imgErr)
      return { success: false, error: 'Failed to save property images' }
    }
  }

  // 3. Insert documents
  if (documentUrls.length > 0) {
    const docsToInsert = documentUrls.map(doc => ({
      property_id: propertyId,
      title: doc.title,
      url: doc.url,
    }))
    const { error: docErr } = await ctx.supabase
      .from('property_documents')
      .insert(docsToInsert as never)

    if (docErr) {
      console.error('Error inserting property documents:', docErr)
      return { success: false, error: 'Failed to save property documents' }
    }
  }

  revalidatePath('/properties')
  revalidatePath(`/properties/${propertyId}`)
  return { success: true, data: undefined }
}

/**
 * Server Action to fetch matched prospects for a property listing
 */
export async function getMatchingProspectsAction(
  propertyId: string
): Promise<ActionResult<MatchedProspect[]>> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const prospects = await PropertyShareService.getMatchingProspectsForProperty(
    propertyId,
    ctx.profile.organization_id
  )

  return { success: true, data: prospects }
}

/**
 * Server Action to trigger one-click property brochure sharing to a matched lead
 */
export async function sharePropertyAction(
  propertyId: string,
  leadId: string,
  channel: 'whatsapp' | 'sms' | 'email'
): Promise<ActionResult> {
  const ctx = await getContext()
  if (!ctx) return { success: false, error: 'Not authenticated' }

  const success = await PropertyShareService.sharePropertyToLead(
    propertyId,
    leadId,
    channel,
    ctx.profile.id
  )

  if (!success) {
    return { success: false, error: 'Failed to share property flyer. Check logs.' }
  }

  return { success: true, data: undefined, message: `Successfully shared property flyer via ${channel.toUpperCase()}!` }
}
