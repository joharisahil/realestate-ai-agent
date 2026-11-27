'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Loader2, Upload, X, Check, Image as ImageIcon, FileText } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { createPropertyAction, addPropertyMediaAction } from '@/modules/properties/actions'
import { createPropertySchema } from '@/modules/properties/schemas'
import Link from 'next/link'

interface CreatePropertyFormProps {
  userId: string
  orgId: string
}

const AMENITIES_OPTIONS = [
  'Swimming Pool',
  'Gymnasium',
  'Clubhouse',
  'Children Play Area',
  '24/7 Security',
  'Power Backup',
  'Lift / Elevator',
  'Covered Parking',
  'Intercom System',
  'Fire Safety Systems',
  'Rainwater Harvesting',
  'WiFi / High-Speed Internet',
]

export default function CreatePropertyForm({ userId, orgId }: CreatePropertyFormProps) {
  const router = useRouter()
  const supabase = createClient()

  // Form states
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    type: 'apartment' as 'apartment' | 'villa' | 'commercial' | 'plot' | 'other',
    price: '',
    location: '',
    address: '',
    bedrooms: '',
    bathrooms: '',
    area_sqft: '',
    furnishing: 'unfurnished' as 'unfurnished' | 'semi-furnished' | 'fully-furnished',
    availability: 'available' as 'available' | 'sold' | 'rented',
    owner_name: '',
    owner_phone: '',
    owner_email: '',
  })
  
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([])
  
  // Media states
  const [images, setImages] = useState<File[]>([])
  const [imagePreviews, setImagePreviews] = useState<string[]>([])
  const [brochure, setBrochure] = useState<File | null>(null)
  
  // UX states
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [uploadMessage, setUploadMessage] = useState('')
  const [error, setError] = useState<string | null>(null)

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleAmenityToggle = (amenity: string) => {
    setSelectedAmenities((prev) =>
      prev.includes(amenity) ? prev.filter((a) => a !== amenity) : [...prev, amenity]
    )
  }

  // Handle image selections
  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return
    const files = Array.from(e.target.files)
    
    // Validate images
    const validFiles = files.filter((file) => file.type.startsWith('image/'))
    if (validFiles.length !== files.length) {
      setError('Only image files are allowed.')
      return
    }

    setImages((prev) => [...prev, ...validFiles])
    
    // Create previews
    const newPreviews = validFiles.map((file) => URL.createObjectURL(file))
    setImagePreviews((prev) => [...prev, ...newPreviews])
  }

  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index))
    // Revoke object URL
    URL.revokeObjectURL(imagePreviews[index])
    setImagePreviews((prev) => prev.filter((_, i) => i !== index))
  }

  // Handle brochure selection
  const handleBrochureChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return
    const file = e.target.files[0]
    
    if (file.type !== 'application/pdf') {
      setError('Brochure must be a PDF document.')
      return
    }
    setBrochure(file)
  }

  // Submit flow
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)
    setError(null)
    setUploadMessage('')

    try {
      // 1. Prepare data for validation
      const payload = {
        title: formData.title,
        description: formData.description,
        type: formData.type,
        price: Number(formData.price),
        location: formData.location,
        address: formData.address,
        bedrooms: formData.bedrooms ? Number(formData.bedrooms) : null,
        bathrooms: formData.bathrooms ? Number(formData.bathrooms) : null,
        area_sqft: formData.area_sqft ? Number(formData.area_sqft) : null,
        furnishing: formData.furnishing,
        availability: formData.availability,
        amenities: selectedAmenities,
        owner_name: formData.owner_name,
        owner_phone: formData.owner_phone,
        owner_email: formData.owner_email,
      }

      // Validate via Zod
      const validation = createPropertySchema.safeParse(payload)
      if (!validation.success) {
        throw new Error(validation.error.errors[0].message)
      }

      // 2. Call Server Action to create Property in Database
      setUploadMessage('Saving property details in database...')
      const result = await createPropertyAction(validation.data)
      if (!result.success) {
        throw new Error(result.error)
      }
      if (!result.data) {
        throw new Error('Failed to save property record.')
      }

      const propertyId = result.data.id

      // 3. Upload Images directly to Supabase Storage from browser
      const uploadedImageUrls: string[] = []
      if (images.length > 0) {
        for (let i = 0; i < images.length; i++) {
          const img = images[i]
          setUploadMessage(`Uploading image ${i + 1} of ${images.length}...`)
          const ext = img.name.split('.').pop()
          const filePath = `${orgId}/${propertyId}/image_${i}_${Date.now()}.${ext}`

          const { error: uploadErr } = await supabase.storage
            .from('properties')
            .upload(filePath, img)

          if (uploadErr) {
            console.error('Image upload failed:', uploadErr)
            throw new Error(`Failed to upload image "${img.name}": ${uploadErr.message}`)
          }

          const { data: { publicUrl } } = supabase.storage
            .from('properties')
            .getPublicUrl(filePath)

          uploadedImageUrls.push(publicUrl)
        }
      }

      // 4. Upload PDF Brochure
      let uploadedBrochureUrl = ''
      if (brochure) {
        setUploadMessage('Uploading PDF brochure...')
        const ext = brochure.name.split('.').pop()
        const filePath = `${orgId}/${propertyId}/brochure_${Date.now()}.${ext}`

        const { error: uploadErr } = await supabase.storage
          .from('properties')
          .upload(filePath, brochure)

        if (uploadErr) {
          console.error('Brochure upload failed:', uploadErr)
          throw new Error('Failed to upload PDF brochure.')
        }

        const { data: { publicUrl } } = supabase.storage
          .from('properties')
          .getPublicUrl(filePath)

        uploadedBrochureUrl = publicUrl
      }

      // 5. Link images & documents to the created Property in database
      if (uploadedImageUrls.length > 0 || uploadedBrochureUrl) {
        setUploadMessage('Linking media files to property record...')
        const mediaResult = await addPropertyMediaAction(
          propertyId,
          uploadedImageUrls,
          uploadedBrochureUrl ? [{ title: 'Property Brochure PDF', url: uploadedBrochureUrl }] : []
        )

        if (!mediaResult.success) {
          throw new Error(mediaResult.error || 'Property saved, but failed to link uploaded files.')
        }
      }

      // Success
      setUploadMessage('Success! Redirecting to inventory...')
      router.push('/properties')
    } catch (err: any) {
      console.error(err)
      setError(err.message || 'An unexpected error occurred.')
      setIsSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8 max-w-4xl mx-auto">
      {/* Navigation & Header */}
      <div className="flex items-center gap-4">
        <Link
          href="/properties"
          className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-slate-500 hover:text-slate-700 transition-colors active:scale-95 shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Add New Property</h1>
          <p className="text-xs text-slate-500 mt-0.5">List a new property in your organization&apos;s CRM inventory.</p>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
          ⚠️ {error}
        </div>
      )}

      {/* 1. Core Information Section */}
      <div className="glass-card rounded-2xl p-6 border border-zinc-800/60 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-zinc-800/40 pb-2">
          1. Basic Information
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="md:col-span-2 space-y-2">
            <label className="text-xs font-semibold text-slate-500">Property Title *</label>
            <input
              type="text"
              name="title"
              required
              placeholder="e.g. Premium 3BHK Apartment in Indiranagar"
              value={formData.title}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>

          <div className="md:col-span-2 space-y-2">
            <label className="text-xs font-semibold text-slate-500">Description</label>
            <textarea
              name="description"
              rows={3}
              placeholder="Provide a detailed description of the property, structural details, nearby landmarks, etc..."
              value={formData.description}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50 resize-none"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Property Type *</label>
            <select
              name="type"
              value={formData.type}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-700 focus:outline-none focus:border-rose-500/50"
            >
              <option value="apartment">Apartment</option>
              <option value="villa">Villa / Independent House</option>
              <option value="commercial">Commercial Space</option>
              <option value="plot">Plot / Land</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Price (INR) *</label>
            <input
              type="number"
              name="price"
              required
              placeholder="e.g. 15000000"
              value={formData.price}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Location Area *</label>
            <input
              type="text"
              name="location"
              required
              placeholder="e.g. Indiranagar, Bangalore"
              value={formData.location}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Full Address</label>
            <input
              type="text"
              name="address"
              placeholder="e.g. 12th Main Road, Near Metro Station"
              value={formData.address}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>
        </div>
      </div>

      {/* 2. Specifications Section */}
      <div className="glass-card rounded-2xl p-6 border border-zinc-800/60 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-zinc-800/40 pb-2">
          2. Specifications
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Bedrooms (BHK)</label>
            <input
              type="number"
              name="bedrooms"
              placeholder="e.g. 3"
              value={formData.bedrooms}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Bathrooms</label>
            <input
              type="number"
              name="bathrooms"
              placeholder="e.g. 3"
              value={formData.bathrooms}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Super Builtup Area (Sq.Ft)</label>
            <input
              type="number"
              name="area_sqft"
              placeholder="e.g. 1850"
              value={formData.area_sqft}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Furnishing State</label>
            <select
              name="furnishing"
              value={formData.furnishing}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-700 focus:outline-none focus:border-rose-500/50"
            >
              <option value="unfurnished">Unfurnished</option>
              <option value="semi-furnished">Semi-Furnished</option>
              <option value="fully-furnished">Fully Furnished</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Availability Status</label>
            <select
              name="availability"
              value={formData.availability}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-700 focus:outline-none focus:border-rose-500/50"
            >
              <option value="available">Available</option>
              <option value="sold">Sold</option>
              <option value="rented">Rented</option>
            </select>
          </div>
        </div>
      </div>

      {/* 3. Amenities Section */}
      <div className="glass-card rounded-2xl p-6 border border-zinc-800/60 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-zinc-800/40 pb-2">
          3. Amenities & Facilities
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {AMENITIES_OPTIONS.map((item) => {
            const isChecked = selectedAmenities.includes(item)
            return (
              <button
                type="button"
                key={item}
                onClick={() => handleAmenityToggle(item)}
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between text-left transition-all ${
                  isChecked
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-400 shadow-inner'
                    : 'bg-zinc-950 border-zinc-800/60 text-slate-500 hover:text-slate-700'
                }`}
              >
                <span>{item}</span>
                {isChecked && <Check className="w-3.5 h-3.5 shrink-0 text-rose-400" />}
              </button>
            )
          })}
        </div>
      </div>

      {/* 4. Owner & Contact Information */}
      <div className="glass-card rounded-2xl p-6 border border-zinc-800/60 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-zinc-800/40 pb-2">
          4. Landlord / Owner Contact (Internal CRM Metadata)
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Owner Full Name</label>
            <input
              type="text"
              name="owner_name"
              placeholder="e.g. Rajesh Kumar"
              value={formData.owner_name}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Owner Phone Number</label>
            <input
              type="tel"
              name="owner_phone"
              placeholder="e.g. +919876543210"
              value={formData.owner_phone}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Owner Email Address</label>
            <input
              type="email"
              name="owner_email"
              placeholder="e.g. rajesh@example.com"
              value={formData.owner_email}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
            />
          </div>
        </div>
      </div>

      {/* 5. Media & Attachments Section */}
      <div className="glass-card rounded-2xl p-6 border border-zinc-800/60 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-zinc-800/40 pb-2">
          5. Media & Brochure Attachments
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Images upload dropzone */}
          <div className="space-y-3">
            <label className="text-xs font-semibold text-slate-500 block">Property Images (Multiple)</label>
            <div className="border border-dashed border-zinc-800 rounded-2xl p-6 text-center hover:border-zinc-700 transition-colors relative cursor-pointer group bg-zinc-950/40">
              <input
                type="file"
                multiple
                accept="image/*"
                onChange={handleImageChange}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <Upload className="w-7 h-7 text-slate-500 mx-auto mb-2 group-hover:text-slate-500 transition-colors" />
              <span className="text-xs font-medium text-slate-700 block">Drag & drop files here, or browse</span>
              <span className="text-[10px] text-slate-500 mt-1 block">Supports PNG, JPEG up to 5MB each.</span>
            </div>

            {/* Thumbnail Previews */}
            {imagePreviews.length > 0 && (
              <div className="grid grid-cols-4 gap-2.5 pt-2">
                {imagePreviews.map((preview, idx) => (
                  <div key={idx} className="aspect-square bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden relative group">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={preview} alt="Thumbnail preview" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeImage(idx)}
                      className="absolute top-1 right-1 w-5 h-5 rounded-lg bg-zinc-950/80 backdrop-blur-sm border border-zinc-800/80 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors active:scale-95"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Brochure upload zone */}
          <div className="space-y-3">
            <label className="text-xs font-semibold text-slate-500 block">Property PDF Brochure</label>
            {!brochure ? (
              <div className="border border-dashed border-zinc-800 rounded-2xl p-6 text-center hover:border-zinc-700 transition-colors relative cursor-pointer group bg-zinc-950/40">
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={handleBrochureChange}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <Upload className="w-7 h-7 text-slate-500 mx-auto mb-2 group-hover:text-slate-500 transition-colors" />
                <span className="text-xs font-medium text-slate-700 block">Select property PDF brochure</span>
                <span className="text-[10px] text-slate-500 mt-1 block">Brochure must be in PDF format.</span>
              </div>
            ) : (
              <div className="border border-zinc-800 rounded-2xl p-4 bg-zinc-950/80 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-700 truncate">{brochure.name}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{(brochure.size / 1024 / 1024).toFixed(2)} MB • PDF</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBrochure(null)}
                  className="w-7 h-7 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Submission Actions */}
      <div className="flex items-center justify-end gap-3 border-t border-zinc-900 pt-6">
        <Link
          href="/properties"
          className="px-5 py-2.5 border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 rounded-xl text-sm font-semibold text-slate-500 hover:text-slate-700 transition-colors active:scale-95"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={isSubmitting}
          className="gradient-brand hover:brightness-110 text-white px-6 py-2.5 rounded-xl text-sm font-semibold shadow-lg shadow-rose-500/10 transition-all duration-200 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{uploadMessage || 'Creating...'}</span>
            </>
          ) : (
            <>
              <Upload className="w-4 h-4" />
              <span>Create Property Listing</span>
            </>
          )}
        </button>
      </div>
    </form>
  )
}
