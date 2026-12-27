'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Trash2, Share2, MapPin, Building, BedDouble, Bath, Compass, Hammer, Calendar, Phone, Mail, User, FileText, CheckCircle2, Download, Loader2, MessageSquare, Send, Check, Sparkles } from 'lucide-react'
import type { Property } from '@/modules/properties/types'
import { deletePropertyAction, getMatchingProspectsAction, sharePropertyAction } from '@/modules/properties/actions'
import type { MatchedProspect } from '@/services/property-share.service'

interface PropertyDetailsClientProps {
  property: Property
}

export default function PropertyDetailsClient({ property }: PropertyDetailsClientProps) {
  const router = useRouter()
  const [activeImageIdx, setActiveImageIdx] = useState(0)
  const [isDeleting, setIsDeleting] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  const [prospects, setProspects] = useState<MatchedProspect[]>([])
  const [loadingProspects, setLoadingProspects] = useState(true)
  const [sharingStates, setSharingStates] = useState<Record<string, string>>({})

  useEffect(() => {
    async function loadProspects() {
      try {
        const res = await getMatchingProspectsAction(property.id)
        if (res.success && res.data) {
          setProspects(res.data)
        }
      } catch (err) {
        console.error('Failed to load matching prospects:', err)
      } finally {
        setLoadingProspects(false)
      }
    }
    loadProspects()
  }, [property.id])

  const handleShareToLead = async (leadId: string, channel: 'whatsapp' | 'sms' | 'email') => {
    setSharingStates((prev) => ({ ...prev, [leadId]: `${channel}_loading` }))
    try {
      const res = await sharePropertyAction(property.id, leadId, channel)
      if (res.success) {
        setSharingStates((prev) => ({ ...prev, [leadId]: `${channel}_success` }))
        alert(`Successfully shared property flyer via ${channel.toUpperCase()}!`)
        setTimeout(() => {
          setSharingStates((prev) => ({ ...prev, [leadId]: 'idle' }))
        }, 2000)
      } else {
        alert(res.error || 'Failed to share flyer.')
        setSharingStates((prev) => ({ ...prev, [leadId]: 'idle' }))
      }
    } catch (err) {
      console.error(err)
      alert('An unexpected share error occurred.')
      setSharingStates((prev) => ({ ...prev, [leadId]: 'idle' }))
    }
  }

  const formatINR = (num: number) => {
    if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`
    if (num >= 100000) return `₹${(num / 100000).toFixed(1)} Lakh`
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(num)
  }

  const handleDelete = async () => {
    setIsDeleting(true)
    try {
      const res = await deletePropertyAction(property.id)
      if (res.success) {
        router.push('/properties')
      } else {
        alert(res.error || 'Failed to delete property.')
        setIsDeleting(false)
        setShowDeleteConfirm(false)
      }
    } catch (err) {
      console.error(err)
      alert('An error occurred while deleting the property.')
      setIsDeleting(false)
      setShowDeleteConfirm(false)
    }
  }

  const handleShare = () => {
    const shareText = `*${property.title}*\n📍 Location: ${property.location}\n💰 Price: ${formatINR(property.price)}\n📐 Area: ${property.area_sqft || '—'} sqft\n📞 Contact Agent for details!`
    navigator.clipboard.writeText(shareText)
    alert('Listing details copied to clipboard!')
  }

  const hasImages = property.images && property.images.length > 0
  const activeImage = hasImages ? property.images![activeImageIdx].url : null

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/properties"
            className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-colors active:scale-95 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-slate-900 line-clamp-1">{property.title}</h1>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>{property.location}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleShare}
            className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:border-slate-300 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-all active:scale-95"
            title="Share property details"
          >
            <Share2 className="w-4 h-4" />
          </button>

          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="w-9 h-9 rounded-xl bg-red-50 border border-red-200 hover:border-red-300 flex items-center justify-center text-red-600 hover:text-red-700 transition-all active:scale-95"
            title="Delete property"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Delete confirmation */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xl max-w-sm w-full space-y-4">
            <h3 className="text-base font-bold text-slate-900">Delete Property Listing?</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Are you sure you want to permanently delete this property listing? All linked images and documents will be cleared from Supabase Storage. This action is irreversible.
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                disabled={isDeleting}
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-50 rounded-lg text-xs font-semibold text-slate-600 transition-colors"
              >
                Cancel
              </button>
              <button
                disabled={isDeleting}
                onClick={handleDelete}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 rounded-lg text-xs font-semibold text-white transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Confirm Delete
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Media + Blueprint */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-3">
          <div className="aspect-[16/9] bg-slate-100 rounded-2xl overflow-hidden relative border border-slate-200">
            {hasImages ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={activeImage!} alt={property.title} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-100 to-slate-200 flex flex-col items-center justify-center gap-3">
                <div className="w-16 h-16 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
                  <Building className="w-7 h-7" />
                </div>
                <p className="text-xs uppercase font-bold tracking-widest text-slate-500">No Image Uploaded</p>
              </div>
            )}

            <div className="absolute top-4 left-4 right-4 flex justify-between items-center pointer-events-none">
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-white/90 backdrop-blur-md border border-slate-200 text-slate-700">
                {property.type}
              </span>
              <span
                className={`status-badge border shadow-sm px-3 py-1 ${
                  property.availability === 'available'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : property.availability === 'rented'
                    ? 'bg-blue-50 border-blue-200 text-blue-700'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {property.availability}
              </span>
            </div>

            <div className="absolute bottom-4 left-4 px-4 py-2 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200 text-lg font-bold text-slate-900 shadow-sm">
              {formatINR(property.price)}
            </div>
          </div>

          {hasImages && property.images!.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {property.images!.map((img, idx) => (
                <button
                  key={img.id}
                  onClick={() => setActiveImageIdx(idx)}
                  className={`w-20 aspect-[16/10] rounded-lg overflow-hidden border shrink-0 transition-all ${
                    activeImageIdx === idx ? 'border-blue-500 scale-95' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt="Thumbnail" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Blueprint */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-widest border-b border-slate-200 pb-2">
              Property Blueprint
            </h3>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600">
                  <BedDouble className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Bedrooms</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{property.bedrooms ? `${property.bedrooms} BHK` : '—'}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600">
                  <Bath className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Bathrooms</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{property.bathrooms ? `${property.bathrooms}` : '—'}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600">
                  <Compass className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Super Area</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{property.area_sqft ? `${property.area_sqft} sqft` : '—'}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600">
                  <Hammer className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Furnishing</p>
                  <p className="text-sm font-bold text-slate-900 mt-1 capitalize">{property.furnishing?.replace('-', ' ') || '—'}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex justify-between text-xs text-slate-500">
              <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Listed On</span>
              <span className="font-semibold text-slate-700">
                {new Date(property.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}
              </span>
            </div>
            <div className="flex justify-between text-xs text-slate-500 pt-1.5 border-t border-slate-200">
              <span className="flex items-center gap-1.5"><Building className="w-3.5 h-3.5" /> Property ID</span>
              <span className="font-mono text-slate-600 text-[10px] uppercase truncate max-w-[120px]" title={property.id}>
                {property.id.split('-')[0]}...
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Description + Amenities + Sidebar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-6">
          <div className="bg-white rounded-2xl p-6 border border-slate-200 space-y-3">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-slate-200 pb-2">
              Listing Description
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
              {property.description || 'No property description provided for this listing.'}
            </p>
          </div>

          <div className="bg-white rounded-2xl p-6 border border-slate-200 space-y-4">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-slate-200 pb-2">
              Amenities & Facilities
            </h3>
            {property.amenities.length === 0 ? (
              <p className="text-xs text-slate-500">No specific amenities catalogued for this listing.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {property.amenities.map((item) => (
                  <div key={item} className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-6">
          {/* Documents */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-slate-200 pb-2">
              Documents & Brochures
            </h3>
            {!property.documents || property.documents.length === 0 ? (
              <p className="text-xs text-slate-500">No PDF brochures catalogued.</p>
            ) : (
              <div className="space-y-2">
                {property.documents.map((doc) => (
                  <a
                    key={doc.id}
                    href={doc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-300 transition-all group min-w-0"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4.5 h-4.5 text-blue-600 shrink-0" />
                      <span className="text-xs font-semibold text-slate-700 group-hover:text-slate-900 truncate pr-2">
                        {doc.title}
                      </span>
                    </div>
                    <Download className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Owner */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-slate-200 pb-2 flex items-center gap-1.5">
              <User className="w-4 h-4 text-blue-600" />
              Owner Contact Info
            </h3>

            <div className="space-y-3.5 text-xs">
              <div className="flex items-start gap-2.5 min-w-0">
                <User className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-500">Owner Name</p>
                  <p className="font-semibold text-slate-700 truncate mt-0.5">{property.owner_name || 'Not catalogued'}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 min-w-0">
                <Phone className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-500">Phone Number</p>
                  <p className="font-semibold text-slate-700 truncate mt-0.5">{property.owner_phone || 'Not catalogued'}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 min-w-0">
                <Mail className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-500">Email Address</p>
                  <p className="font-semibold text-slate-700 truncate mt-0.5">{property.owner_email || 'Not catalogued'}</p>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[10px] text-slate-500 leading-relaxed">
              🔒 **CRM Privacy Notice**: Owner contact information is locked and only visible internally to logged-in agents of your organization.
            </div>
          </div>

          {/* AI Matching Prospects */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-slate-200 pb-2 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-500" />
              AI Matching Prospects
            </h3>

            {loadingProspects ? (
              <div className="space-y-3">
                <div className="h-16 rounded-xl bg-slate-200 animate-pulse border border-slate-200" />
                <div className="h-16 rounded-xl bg-slate-200 animate-pulse border border-slate-200" />
              </div>
            ) : prospects.length === 0 ? (
              <div className="text-center py-6">
                <p className="text-xs text-slate-500">No active matching prospects found.</p>
                <p className="text-[10px] text-slate-500 mt-1">Matched leads will appear here based on location and budget.</p>
              </div>
            ) : (
              <div className="space-y-3.5 max-h-[350px] overflow-y-auto pr-1">
                {prospects.map((lead) => {
                  const state = sharingStates[lead.id] || 'idle'
                  const scoreColor =
                    lead.score >= 80
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : lead.score >= 60
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'

                  return (
                    <div key={lead.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-2.5">
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800 truncate">{lead.full_name}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5 truncate">{lead.location_preference || 'No area pref'}</p>
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${scoreColor}`}>
                          {lead.score}% Match
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          disabled={state.includes('loading')}
                          onClick={() => handleShareToLead(lead.id, 'whatsapp')}
                          className={`py-1.5 px-2 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all ${
                            state === 'whatsapp_success'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white border-slate-200 hover:bg-slate-100 text-slate-600'
                          }`}
                        >
                          {state === 'whatsapp_loading' ? (
                            <Loader2 className="w-3 h-3 animate-spin text-slate-400" />
                          ) : state === 'whatsapp_success' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <MessageSquare className="w-3 h-3 text-emerald-600 shrink-0" />
                          )}
                          <span>WhatsApp</span>
                        </button>

                        <button
                          disabled={state.includes('loading')}
                          onClick={() => handleShareToLead(lead.id, 'sms')}
                          className={`py-1.5 px-2 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all ${
                            state === 'sms_success'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white border-slate-200 hover:bg-slate-100 text-slate-600'
                          }`}
                        >
                          {state === 'sms_loading' ? (
                            <Loader2 className="w-3 h-3 animate-spin text-slate-400" />
                          ) : state === 'sms_success' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Send className="w-3 h-3 text-blue-600 shrink-0" />
                          )}
                          <span>SMS</span>
                        </button>

                        <button
                          disabled={state.includes('loading') || !lead.email}
                          onClick={() => handleShareToLead(lead.id, 'email')}
                          title={!lead.email ? 'No email address catalogued' : ''}
                          className={`py-1.5 px-2 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                            state === 'email_success'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white border-slate-200 hover:bg-slate-100 text-slate-600'
                          }`}
                        >
                          {state === 'email_loading' ? (
                            <Loader2 className="w-3 h-3 animate-spin text-slate-400" />
                          ) : state === 'email_success' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Mail className="w-3 h-3 text-rose-500 shrink-0" />
                          )}
                          <span>Email</span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}