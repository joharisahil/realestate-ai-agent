'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Loader2, Upload, X, Check, FileText } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { createPropertyAction, addPropertyMediaAction } from '@/modules/properties/actions'
import { createPropertySchema } from '@/modules/properties/schemas'
import Link from 'next/link'

interface CreatePropertyFormProps {
  userId: string
  orgId: string
  branches: Array<{ id: string; name: string }>
  initialBranchId: string | null
  branchLocked: boolean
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

export default function CreatePropertyForm({ userId, orgId, branches, initialBranchId, branchLocked }: CreatePropertyFormProps) {
  const router = useRouter()
  const supabase = createClient()

  const [formData, setFormData] = useState({
    branch_id: initialBranchId || '',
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
  const [images, setImages] = useState<File[]>([])
  const [imagePreviews, setImagePreviews] = useState<string[]>([])
  const [brochure, setBrochure] = useState<File | null>(null)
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

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return
    const files = Array.from(e.target.files)
    const validFiles = files.filter((file) => file.type.startsWith('image/'))
    if (validFiles.length !== files.length) {
      setError('Only image files are allowed.')
      return
    }
    setImages((prev) => [...prev, ...validFiles])
    const newPreviews = validFiles.map((file) => URL.createObjectURL(file))
    setImagePreviews((prev) => [...prev, ...newPreviews])
  }

  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index))
    URL.revokeObjectURL(imagePreviews[index])
    setImagePreviews((prev) => prev.filter((_, i) => i !== index))
  }

  const handleBrochureChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return
    const file = e.target.files[0]
    if (file.type !== 'application/pdf') {
      setError('Brochure must be a PDF document.')
      return
    }
    setBrochure(file)
  }

  const numeric = (value: string): number | null => {
    const cleaned = value.replace(/[^0-9.-]/g, '')
    if (cleaned === '' || cleaned === '-' || cleaned === '.') return null
    const n = Number(cleaned)
    return Number.isFinite(n) ? n : null
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)
    setError(null)
    setUploadMessage('')

    try {
      const payload = {
        branch_id: formData.branch_id || null,
        title: formData.title.trim(),
        description: formData.description.trim(),
        type: formData.type,
        price: numeric(formData.price) ?? 0,
        location: formData.location.trim(),
        address: formData.address.trim(),
        bedrooms: numeric(formData.bedrooms),
        bathrooms: numeric(formData.bathrooms),
        area_sqft: numeric(formData.area_sqft),
        furnishing: formData.furnishing,
        availability: formData.availability,
        amenities: selectedAmenities,
        owner_name: formData.owner_name.trim(),
        owner_phone: formData.owner_phone.trim(),
        owner_email: formData.owner_email.trim(),
      }

      const validation = createPropertySchema.safeParse(payload)
      if (!validation.success) {
        setError(validation.error.errors[0]?.message || 'Please check the property details.')
        setIsSubmitting(false)
        return
      }

      setUploadMessage('Saving property details in database...')
      const result = await createPropertyAction(validation.data)
      if (!result.success) {
        setError(result.error)
        setIsSubmitting(false)
        return
      }
      if (!result.data) {
        setError('Failed to save property record.')
        setIsSubmitting(false)
        return
      }

      const propertyId = result.data.id

      const uploadedImageUrls: string[] = []
      if (images.length > 0) {
        for (let i = 0; i < images.length; i++) {
          const img = images[i]
          setUploadMessage(`Uploading image ${i + 1} of ${images.length}...`)
          const ext = img.name.split('.').pop()
          const filePath = `${orgId}/${propertyId}/image_${i}_${Date.now()}.${ext}`
          const { error: uploadErr } = await supabase.storage.from('properties').upload(filePath, img)
          if (uploadErr) {
            console.error('Image upload failed:', uploadErr)
            setError(`Failed to upload image "${img.name}": ${uploadErr.message}`)
            setIsSubmitting(false)
            return
          }
          const { data: { publicUrl } } = supabase.storage.from('properties').getPublicUrl(filePath)
          uploadedImageUrls.push(publicUrl)
        }
      }

      let uploadedBrochureUrl = ''
      if (brochure) {
        setUploadMessage('Uploading PDF brochure...')
        const ext = brochure.name.split('.').pop()
        const filePath = `${orgId}/${propertyId}/brochure_${Date.now()}.${ext}`
        const { error: uploadErr } = await supabase.storage.from('properties').upload(filePath, brochure)
        if (uploadErr) {
          console.error('Brochure upload failed:', uploadErr)
          setError('Failed to upload PDF brochure.')
          setIsSubmitting(false)
          return
        }
        const { data: { publicUrl } } = supabase.storage.from('properties').getPublicUrl(filePath)
        uploadedBrochureUrl = publicUrl
      }

      if (uploadedImageUrls.length > 0 || uploadedBrochureUrl) {
        setUploadMessage('Linking media files to property record...')
        const mediaResult = await addPropertyMediaAction(
          propertyId,
          uploadedImageUrls,
          uploadedBrochureUrl ? [{ title: 'Property Brochure PDF', url: uploadedBrochureUrl }] : []
        )
        if (!mediaResult.success) {
          setError(mediaResult.error || 'Property saved, but failed to link uploaded files.')
          setIsSubmitting(false)
          return
        }
      }

      setUploadMessage('Success! Redirecting to inventory...')
      router.push('/properties')
    } catch (err: any) {
      console.error(err)
      setError(err?.message || 'An unexpected error occurred.')
      setIsSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 w-full">
      <div className="flex items-center gap-4 w-full">
        <Link
          href="/properties"
          className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-colors active:scale-95 shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Add New Property</h1>
          <p className="text-xs text-slate-500 mt-0.5">List a new property in your organization&apos;s CRM inventory.</p>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-600 text-sm">
          ⚠️ {error}
        </div>
      )}

      {/* 1. Core Information */}
      <div className="glass-card rounded-2xl p-6 border border-slate-200 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-slate-200 pb-2">
          1. Basic Information
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Branch *</label>
            <select
              name="branch_id"
              required
              disabled={branchLocked}
              value={formData.branch_id}
              onChange={handleInputChange}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="" disabled>Select a branch</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
            {branchLocked && <p className="text-xs text-slate-500">Properties are assigned to your branch.</p>}
          </div>

          <div className="md:col-span-2 space-y-2">
            <label className="text-xs font-semibold text-slate-500">Property Title *</label>
            <input
              type="text"
              name="title"
              required
              placeholder="e.g. Premium 3BHK Apartment in Indiranagar"
              value={formData.title}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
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
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 resize-none"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Property Type *</label>
            <select
              name="type"
              value={formData.type}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-700 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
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
              min={0}
              placeholder="e.g. 15000000"
              value={formData.price}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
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
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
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
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      </div>

      {/* 2. Specifications */}
      <div className="glass-card rounded-2xl p-6 border border-slate-200 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-slate-200 pb-2">
          2. Specifications
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Bedrooms (BHK)</label>
            <input
              type="number"
              name="bedrooms"
              min={0}
              placeholder="e.g. 3"
              value={formData.bedrooms}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Bathrooms</label>
            <input
              type="number"
              name="bathrooms"
              min={0}
              placeholder="e.g. 3"
              value={formData.bathrooms}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Super Builtup Area (Sq.Ft)</label>
            <input
              type="number"
              name="area_sqft"
              min={0}
              placeholder="e.g. 1850"
              value={formData.area_sqft}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-500">Furnishing State</label>
            <select
              name="furnishing"
              value={formData.furnishing}
              onChange={handleInputChange}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-700 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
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
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-700 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="available">Available</option>
              <option value="sold">Sold</option>
              <option value="rented">Rented</option>
            </select>
          </div>
        </div>
      </div>

      {/* 3. Amenities */}
      <div className="glass-card rounded-2xl p-6 border border-slate-200 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-slate-200 pb-2">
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
                    ? 'bg-blue-50 border-blue-300 text-blue-700'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                <span>{item}</span>
                {isChecked && <Check className="w-3.5 h-3.5 shrink-0 text-blue-600" />}
              </button>
            )
          })}
        </div>
      </div>

      {/* 4. Owner */}
      <div className="glass-card rounded-2xl p-6 border border-slate-200 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-slate-200 pb-2">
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
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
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
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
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
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      </div>

      {/* 5. Media */}
      <div className="glass-card rounded-2xl p-6 border border-slate-200 space-y-5">
        <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider border-b border-slate-200 pb-2">
          5. Media & Brochure Attachments
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <label className="text-xs font-semibold text-slate-500 block">Property Images (Multiple)</label>
            <div className="border border-dashed border-slate-300 rounded-2xl p-6 text-center hover:border-blue-400 transition-colors relative cursor-pointer group bg-slate-50">
              <input
                type="file"
                multiple
                accept="image/*"
                onChange={handleImageChange}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2 group-hover:text-blue-500 transition-colors" />
              <span className="text-xs font-medium text-slate-700 block">Drag & drop files here, or browse</span>
              <span className="text-[10px] text-slate-500 mt-1 block">Supports PNG, JPEG up to 5MB each.</span>
            </div>

            {imagePreviews.length > 0 && (
              <div className="grid grid-cols-4 gap-2.5 pt-2">
                {imagePreviews.map((preview, idx) => (
                  <div key={idx} className="aspect-square bg-slate-100 border border-slate-200 rounded-xl overflow-hidden relative group">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={preview} alt="Thumbnail preview" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeImage(idx)}
                      className="absolute top-1 right-1 w-5 h-5 rounded-lg bg-white/90 backdrop-blur-sm border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors active:scale-95"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <label className="text-xs font-semibold text-slate-500 block">Property PDF Brochure</label>
            {!brochure ? (
              <div className="border border-dashed border-slate-300 rounded-2xl p-6 text-center hover:border-blue-400 transition-colors relative cursor-pointer group bg-slate-50">
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={handleBrochureChange}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2 group-hover:text-blue-500 transition-colors" />
                <span className="text-xs font-medium text-slate-700 block">Select property PDF brochure</span>
                <span className="text-[10px] text-slate-500 mt-1 block">Brochure must be in PDF format.</span>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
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
                  className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-6">
        <Link
          href="/properties"
          className="px-5 py-2.5 border border-slate-300 hover:bg-slate-50 rounded-xl text-sm font-semibold text-slate-600 transition-colors active:scale-95"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={isSubmitting}
          className="gradient-brand hover:brightness-110 text-white px-6 py-2.5 rounded-xl text-sm font-semibold shadow-lg shadow-blue-500/10 transition-all duration-200 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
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