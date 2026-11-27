'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Trash2, Edit, Share2, MapPin, Building, BedDouble, Bath, Compass, Hammer, Calendar, Phone, Mail, User, FileText, CheckCircle2, Download, Loader2, MessageSquare, Send, Check, Sparkles, UserCheck } from 'lucide-react'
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

  // Fetch matched prospects on mount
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

  // Outbound share trigger
  const handleShareToLead = async (leadId: string, channel: 'whatsapp' | 'sms' | 'email') => {
    setSharingStates((prev) => ({ ...prev, [leadId]: `${channel}_loading` }))
    try {
      const res = await sharePropertyAction(property.id, leadId, channel)
      if (res.success) {
        setSharingStates((prev) => ({ ...prev, [leadId]: `${channel}_success` }))
        alert(`Successfully shared property flyer via ${channel.toUpperCase()}!`)
        // Revert to idle after 2s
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
  
  // Format price in Indian style
  const formatINR = (num: number) => {
    if (num >= 10000000) {
      return `₹${(num / 10000000).toFixed(2)} Cr`
    }
    if (num >= 100000) {
      return `₹${(num / 100000).toFixed(1)} Lakh`
    }
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(num)
  }

  // Deletion logic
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

  // Sharing copy utility
  const handleShare = () => {
    const shareText = `*${property.title}*\n📍 Location: ${property.location}\n💰 Price: ${formatINR(property.price)}\n📐 Area: ${property.area_sqft || '—'} sqft\n📞 Contact Agent for details!`
    navigator.clipboard.writeText(shareText)
    alert('Listing details copied to clipboard!')
  }

  const hasImages = property.images && property.images.length > 0
  const activeImage = hasImages ? property.images![activeImageIdx].url : null

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* 1. Header navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/properties"
            className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-slate-500 hover:text-slate-700 transition-colors active:scale-95 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-slate-900 line-clamp-1">{property.title}</h1>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
              <MapPin className="w-3.5 h-3.5 text-slate-500" />
              <span>{property.location}</span>
            </div>
          </div>
        </div>

        {/* Action button panel */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleShare}
            className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 flex items-center justify-center text-slate-500 hover:text-slate-700 transition-all active:scale-95"
            title="Share property details"
          >
            <Share2 className="w-4 h-4" />
          </button>
          
          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="w-9 h-9 rounded-xl bg-red-950/20 border border-red-900/30 hover:border-red-900/50 flex items-center justify-center text-red-400 hover:text-red-300 transition-all active:scale-95"
            title="Delete property"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Delete confirmation modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="glass-card rounded-2xl p-6 border border-zinc-800 max-w-sm w-full space-y-4">
            <h3 className="text-base font-bold text-slate-900">Delete Property Listing?</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Are you sure you want to permanently delete this property listing? All linked images and documents will be cleared from Supabase Storage. This action is irreversible.
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                disabled={isDeleting}
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 border border-zinc-800 hover:border-zinc-700 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                disabled={isDeleting}
                onClick={handleDelete}
                className="px-4 py-2 bg-red-500 hover:bg-red-600 rounded-lg text-xs font-semibold text-white transition-all flex items-center gap-1.5 disabled:opacity-50"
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

      {/* 2. Media Section Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Large Media Stage */}
        <div className="lg:col-span-2 space-y-3">
          <div className="aspect-[16/9] bg-zinc-950 rounded-2xl overflow-hidden relative border border-zinc-900">
            {hasImages ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={activeImage!} alt={property.title} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-zinc-900 to-zinc-950 flex flex-col items-center justify-center gap-3">
                <div className="w-16 h-16 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                  <Building className="w-7 h-7" />
                </div>
                <p className="text-xs uppercase font-bold tracking-widest text-slate-500">No Image Uploaded</p>
              </div>
            )}

            {/* Overlays */}
            <div className="absolute top-4 left-4 right-4 flex justify-between items-center pointer-events-none">
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-zinc-950/80 backdrop-blur-md border border-zinc-800 text-slate-700">
                {property.type}
              </span>
              <span
                className={`status-badge border shadow-md px-3 py-1 ${
                  property.availability === 'available'
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                    : property.availability === 'rented'
                    ? 'bg-blue-500/10 border-blue-500/20 text-blue-400'
                    : 'bg-red-500/10 border-red-500/20 text-red-400'
                }`}
              >
                {property.availability}
              </span>
            </div>

            <div className="absolute bottom-4 left-4 px-4 py-2 rounded-xl bg-zinc-950/90 backdrop-blur-md border border-zinc-800/80 text-lg font-bold text-slate-900 shadow-2xl">
              {formatINR(property.price)}
            </div>
          </div>

          {/* Thumbnail Gallery switcher */}
          {hasImages && property.images!.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {property.images!.map((img, idx) => (
                <button
                  key={img.id}
                  onClick={() => setActiveImageIdx(idx)}
                  className={`w-20 aspect-[16/10] rounded-lg overflow-hidden border shrink-0 transition-all ${
                    activeImageIdx === idx ? 'border-rose-500 scale-95' : 'border-zinc-800 hover:border-zinc-600'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt="Thumbnail" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 3. Specs Summary Panel */}
        <div className="glass-card rounded-2xl p-5 border border-zinc-800/60 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-widest border-b border-zinc-800/40 pb-2">
              Property Blueprint
            </h3>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-zinc-900 flex items-center justify-center text-slate-500">
                  <BedDouble className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Bedrooms</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{property.bedrooms ? `${property.bedrooms} BHK` : '—'}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-zinc-900 flex items-center justify-center text-slate-500">
                  <Bath className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Bathrooms</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{property.bathrooms ? `${property.bathrooms}` : '—'}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-zinc-900 flex items-center justify-center text-slate-500">
                  <Compass className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Super Area</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{property.area_sqft ? `${property.area_sqft} sqft` : '—'}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-zinc-900 flex items-center justify-center text-slate-500">
                  <Hammer className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Furnishing</p>
                  <p className="text-sm font-bold text-slate-900 mt-1 capitalize">{property.furnishing?.replace('-', ' ') || '—'}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Info Box */}
          <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-900 space-y-2">
            <div className="flex justify-between text-xs text-slate-500">
              <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Listed On</span>
              <span className="font-semibold text-slate-700">
                {new Date(property.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}
              </span>
            </div>
            <div className="flex justify-between text-xs text-slate-500 pt-1.5 border-t border-zinc-900/60">
              <span className="flex items-center gap-1.5"><Building className="w-3.5 h-3.5" /> Property ID</span>
              <span className="font-mono text-slate-500 text-[10px] uppercase truncate max-w-[120px]" title={property.id}>
                {property.id.split('-')[0]}...
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Detailed Description, Amenities, Owner Details */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Description & Amenities (Left Span 2) */}
        <div className="md:col-span-2 space-y-6">
          {/* Detailed Description */}
          <div className="glass-card rounded-2xl p-6 border border-zinc-800/60 space-y-3">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-zinc-800/40 pb-2">
              Listing Description
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
              {property.description || 'No property description provided for this listing.'}
            </p>
          </div>

          {/* Amenities checklist */}
          <div className="glass-card rounded-2xl p-6 border border-zinc-800/60 space-y-4">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-zinc-800/40 pb-2">
              Amenities & Facilities
            </h3>
            {property.amenities.length === 0 ? (
              <p className="text-xs text-slate-500">No specific amenities catalogued for this listing.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {property.amenities.map((item) => (
                  <div key={item} className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 5. Documents & Owner Metadata (Right Span 1) */}
        <div className="space-y-6">
          {/* Documents attachments */}
          <div className="glass-card rounded-2xl p-5 border border-zinc-800/60 space-y-4">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-zinc-800/40 pb-2">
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
                    className="flex items-center justify-between p-3 rounded-xl bg-zinc-950 border border-zinc-900 hover:border-zinc-800 hover:bg-zinc-900/50 transition-all group min-w-0"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4.5 h-4.5 text-rose-400 shrink-0" />
                      <span className="text-xs font-semibold text-slate-700 group-hover:text-slate-700 truncate pr-2">
                        {doc.title}
                      </span>
                    </div>
                    <Download className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-700 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Owner details */}
          <div className="glass-card rounded-2xl p-5 border border-zinc-800/60 space-y-4">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-zinc-800/40 pb-2 flex items-center gap-1.5">
              <User className="w-4 h-4 text-rose-400" />
              Owner Contact Info
            </h3>
            
            <div className="space-y-3.5 text-xs">
              <div className="flex items-start gap-2.5 min-w-0">
                <User className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-500">Owner Name</p>
                  <p className="font-semibold text-slate-700 truncate mt-0.5">{property.owner_name || 'Not catalogued'}</p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 min-w-0">
                <Phone className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-500">Phone Number</p>
                  <p className="font-semibold text-slate-700 truncate mt-0.5">{property.owner_phone || 'Not catalogued'}</p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 min-w-0">
                <Mail className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-500">Email Address</p>
                  <p className="font-semibold text-slate-700 truncate mt-0.5">{property.owner_email || 'Not catalogued'}</p>
                </div>
              </div>
            </div>
            
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-900 text-[10px] text-slate-500 leading-relaxed">
              🔒 **CRM Privacy Notice**: Owner contact information is locked and only visible internally to logged-in agents of your organization.
            </div>
          </div>

          {/* AI Matching Prospects Panel */}
          <div className="glass-card rounded-2xl p-5 border border-zinc-800/60 space-y-4">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-widest border-b border-zinc-800/40 pb-2 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-400" />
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
                  
                  // Score formatting color
                  const scoreColor =
                    lead.score >= 80
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      : lead.score >= 60
                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      : 'bg-zinc-800 text-slate-500 border-zinc-700/30'

                  return (
                    <div
                      key={lead.id}
                      className="p-3 rounded-xl bg-zinc-950 border border-zinc-900 flex flex-col gap-2.5"
                    >
                      {/* Lead meta header */}
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-700 truncate">{lead.full_name}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5 truncate">{lead.location_preference || 'No area pref'}</p>
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${scoreColor}`}>
                          {lead.score}% Match
                        </span>
                      </div>

                      {/* Outbound Quick Share Actions */}
                      <div className="grid grid-cols-3 gap-1.5">
                        {/* WhatsApp sharing */}
                        <button
                          disabled={state.includes('loading')}
                          onClick={() => handleShareToLead(lead.id, 'whatsapp')}
                          className={`py-1.5 px-2 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all ${
                            state === 'whatsapp_success'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                              : 'bg-zinc-900 border-zinc-850 hover:bg-zinc-800/60 text-slate-500 hover:text-slate-700'
                          }`}
                        >
                          {state === 'whatsapp_loading' ? (
                            <Loader2 className="w-3 h-3 animate-spin text-slate-500" />
                          ) : state === 'whatsapp_success' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <MessageSquare className="w-3 h-3 text-emerald-500 shrink-0" />
                          )}
                          <span>WhatsApp</span>
                        </button>

                        {/* SMS sharing */}
                        <button
                          disabled={state.includes('loading')}
                          onClick={() => handleShareToLead(lead.id, 'sms')}
                          className={`py-1.5 px-2 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all ${
                            state === 'sms_success'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                              : 'bg-zinc-900 border-zinc-850 hover:bg-zinc-800/60 text-slate-500 hover:text-slate-700'
                          }`}
                        >
                          {state === 'sms_loading' ? (
                            <Loader2 className="w-3 h-3 animate-spin text-slate-500" />
                          ) : state === 'sms_success' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Send className="w-3 h-3 text-blue-400 shrink-0" />
                          )}
                          <span>SMS</span>
                        </button>

                        {/* Email sharing */}
                        <button
                          disabled={state.includes('loading') || !lead.email}
                          onClick={() => handleShareToLead(lead.id, 'email')}
                          title={!lead.email ? 'No email address catalogued' : ''}
                          className={`py-1.5 px-2 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                            state === 'email_success'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                              : 'bg-zinc-900 border-zinc-850 hover:bg-zinc-800/60 text-slate-500 hover:text-slate-700'
                          }`}
                        >
                          {state === 'email_loading' ? (
                            <Loader2 className="w-3 h-3 animate-spin text-slate-500" />
                          ) : state === 'email_success' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Mail className="w-3 h-3 text-rose-400 shrink-0" />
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
