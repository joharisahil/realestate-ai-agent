'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Plus, Search, MapPin, Building, BedDouble, Bath, Home, SlidersHorizontal, Info, Hammer, Compass, X } from 'lucide-react'
import type { Property, PropertyFilters } from '@/modules/properties/types'
import { AnimatePresence, motion } from 'framer-motion'

interface PropertiesListClientProps {
  initialProperties: Property[]
}

const propertyTypes = [
  { value: 'all', label: 'All Listings' },
  { value: 'apartment', label: 'Apartments' },
  { value: 'villa', label: 'Villas' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'plot', label: 'Plots' },
]

export default function PropertiesListClient({ initialProperties }: PropertiesListClientProps) {
  const [search, setSearch] = useState('')
  const [activeType, setActiveType] = useState<string>('all')
  const [showFilters, setShowFilters] = useState(false)
  
  // Advanced filters state
  const [filters, setFilters] = useState<PropertyFilters>({
    location: '',
    priceMin: 0,
    priceMax: 100000000, // 10 Cr default
    bedrooms: 0,
    furnishing: 'all',
    availability: 'all',
  })

  // Format currency in Indian Rupees (Lakhs/Crores standard)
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

  // Handle filter resets
  const resetFilters = () => {
    setFilters({
      location: '',
      priceMin: 0,
      priceMax: 100000000,
      bedrooms: 0,
      furnishing: 'all',
      availability: 'all',
    })
    setSearch('')
    setActiveType('all')
  }

  // Filter logic executed instantly on client
  const filteredProperties = initialProperties.filter((item) => {
    // Search keyword match (title, address, location)
    if (search) {
      const s = search.toLowerCase()
      const matchesSearch =
        item.title.toLowerCase().includes(s) ||
        (item.address && item.address.toLowerCase().includes(s)) ||
        item.location.toLowerCase().includes(s)
      if (!matchesSearch) return false
    }

    // Property Type tab match
    if (activeType !== 'all' && item.type !== activeType) {
      return false
    }

    // Advanced Filters
    if (filters.location) {
      const loc = filters.location.toLowerCase()
      if (!item.location.toLowerCase().includes(loc)) return false
    }

    if (filters.priceMin !== undefined && item.price < filters.priceMin) return false
    if (filters.priceMax !== undefined && item.price > filters.priceMax) return false

    if (filters.bedrooms && filters.bedrooms > 0) {
      if (item.bedrooms !== filters.bedrooms) return false
    }

    if (filters.furnishing && filters.furnishing !== 'all' && item.furnishing !== filters.furnishing) {
      return false
    }

    if (filters.availability && filters.availability !== 'all' && item.availability !== filters.availability) {
      return false
    }

    return true
  })

  return (
    <div className="space-y-6">
      {/* Top action header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            Property Inventory
            <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-400 text-xs font-semibold border border-rose-500/20">
              {filteredProperties.length} listed
            </span>
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage, filter, and share agency properties with matched prospects instantly.
          </p>
        </div>

        <Link
          href="/properties/new"
          className="gradient-brand hover:brightness-110 text-white px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 shadow-lg shadow-rose-500/15 transition-all duration-200 active:scale-95 shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Property
        </Link>
      </div>

      {/* Quick Search & Filtering Controls */}
      <div className="flex gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search by title, location, address..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-colors"
          />
        </div>

        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`px-4 py-2.5 border rounded-xl text-sm font-medium flex items-center gap-2 transition-all active:scale-95 ${
            showFilters
              ? 'bg-slate-50 border-slate-300 text-slate-700'
              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span className="hidden sm:inline">Filters</span>
        </button>
      </div>

      {/* Advanced Filters Drawer (Sliding animation) */}
      <AnimatePresence>
        {showFilters && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="glass-card rounded-2xl p-5 border border-zinc-800/60 grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {/* Location filter */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Location keyword</label>
                <input
                  type="text"
                  placeholder="e.g. Indiranagar"
                  value={filters.location}
                  onChange={(e) => setFilters({ ...filters, location: e.target.value })}
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-slate-900 placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
                />
              </div>

              {/* Price range */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Price ceiling</label>
                <input
                  type="range"
                  min="0"
                  max="100000000"
                  step="500000"
                  value={filters.priceMax}
                  onChange={(e) => setFilters({ ...filters, priceMax: Number(e.target.value) })}
                  className="w-full accent-rose-500 h-1 bg-zinc-800 rounded-lg cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Min (₹0)</span>
                  <span className="font-semibold text-rose-400">{formatINR(filters.priceMax ?? 100000000)}</span>
                </div>
              </div>

              {/* Bedrooms selection */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Bedrooms</label>
                <div className="flex gap-1.5">
                  {[0, 1, 2, 3, 4].map((num) => (
                    <button
                      key={num}
                      onClick={() => setFilters({ ...filters, bedrooms: num })}
                      className={`flex-1 py-1.5 text-xs font-semibold border rounded-lg transition-colors ${
                        filters.bedrooms === num
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                          : 'bg-zinc-950 border-zinc-800 text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {num === 0 ? 'Any' : `${num}BHK`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Furnishing type */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Furnishing</label>
                <select
                  value={filters.furnishing}
                  onChange={(e) => setFilters({ ...filters, furnishing: e.target.value as any })}
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-slate-700 focus:outline-none focus:border-rose-500/50"
                >
                  <option value="all">All types</option>
                  <option value="unfurnished">Unfurnished</option>
                  <option value="semi-furnished">Semi-Furnished</option>
                  <option value="fully-furnished">Fully Furnished</option>
                </select>
              </div>

              {/* Availability */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Availability</label>
                <select
                  value={filters.availability}
                  onChange={(e) => setFilters({ ...filters, availability: e.target.value as any })}
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-slate-700 focus:outline-none focus:border-rose-500/50"
                >
                  <option value="all">All statuses</option>
                  <option value="available">Available</option>
                  <option value="rented">Rented</option>
                  <option value="sold">Sold</option>
                </select>
              </div>

              {/* Clear button */}
              <div className="flex items-end justify-end md:col-span-3 lg:col-span-3">
                <button
                  onClick={resetFilters}
                  className="px-4 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-slate-500 hover:text-slate-700 text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                  Reset all filters
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Property Type Filtering Tabs */}
      <div className="flex border-b border-zinc-800/80 overflow-x-auto no-scrollbar">
        {propertyTypes.map((tab) => (
          <button
            key={tab.value}
            onClick={() => setActiveType(tab.value)}
            className={`px-4 py-3 text-sm font-medium transition-all relative shrink-0 ${
              activeType === tab.value ? 'text-rose-400' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {tab.label}
            {activeType === tab.value && (
              <motion.div
                layoutId="propertyTabUnderline"
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-rose-500 to-amber-500"
                transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              />
            )}
          </button>
        ))}
      </div>

      {/* Properties listings Grid */}
      {filteredProperties.length === 0 ? (
        <div className="glass-card rounded-2xl p-16 flex flex-col items-center justify-center text-center">
          <div className="w-14 h-14 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-slate-500 mb-4">
            <Building className="w-6 h-6" />
          </div>
          <p className="text-base font-semibold text-slate-700">No properties matched</p>
          <p className="text-sm text-slate-500 mt-1 max-w-md">
            Try adjusting your search terms, categories, or resetting the advanced filter criteria.
          </p>
          <button
            onClick={resetFilters}
            className="mt-4 px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800 text-slate-700 hover:text-slate-900 text-xs font-semibold transition-all"
          >
            Reset filter variables
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredProperties.map((prop) => {
            const hasImages = prop.images && prop.images.length > 0
            return (
              <Link
                key={prop.id}
                href={`/properties/${prop.id}`}
                className="glass-card rounded-2xl overflow-hidden hover:border-zinc-700/80 hover:bg-zinc-800/20 group flex flex-col transition-all duration-300"
              >
                {/* Property top banner - Image / Placeholder */}
                <div className="h-44 bg-zinc-900 relative overflow-hidden shrink-0 border-b border-zinc-800/40">
                  {hasImages ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={prop.images![0].url}
                      alt={prop.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-zinc-900 to-zinc-950 flex flex-col items-center justify-center gap-2 group-hover:scale-105 transition-transform duration-500">
                      <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                        <Building className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">
                        {prop.type}
                      </span>
                    </div>
                  )}

                  {/* Top bar overlays */}
                  <div className="absolute top-3 left-3 right-3 flex justify-between items-center z-10">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-zinc-950/80 backdrop-blur-md border border-zinc-800 text-slate-700">
                      {prop.type}
                    </span>

                    {/* Availability badges */}
                    <span
                      className={`status-badge border shadow-sm ${
                        prop.availability === 'available'
                          ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                          : prop.availability === 'rented'
                          ? 'bg-blue-500/10 border-blue-500/20 text-blue-400'
                          : 'bg-red-500/10 border-red-500/20 text-red-400'
                      }`}
                    >
                      {prop.availability}
                    </span>
                  </div>

                  {/* Price Banner overlay */}
                  <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-xl bg-zinc-950/90 backdrop-blur-md border border-zinc-800/80 text-sm font-bold text-slate-900 shadow-lg">
                    {formatINR(prop.price)}
                  </div>
                </div>

                {/* Property Card details */}
                <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 group-hover:text-slate-900 line-clamp-1 transition-colors">
                      {prop.title}
                    </h3>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                      <span className="truncate">{prop.location}</span>
                    </div>
                  </div>

                  {/* Core specifications grid */}
                  <div className="grid grid-cols-3 gap-2 py-3 border-y border-zinc-800/40 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5 justify-center">
                      <BedDouble className="w-3.5 h-3.5 text-slate-500" />
                      <span>{prop.bedrooms ? `${prop.bedrooms} BHK` : '—'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center border-x border-zinc-800/40">
                      <Bath className="w-3.5 h-3.5 text-slate-500" />
                      <span>{prop.bathrooms ? `${prop.bathrooms} Bath` : '—'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <Compass className="w-3.5 h-3.5 text-slate-500" />
                      <span>{prop.area_sqft ? `${prop.area_sqft} sqft` : '—'}</span>
                    </div>
                  </div>

                  {/* Footer details */}
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                    <div className="flex items-center gap-1 capitalize">
                      <Hammer className="w-3 h-3 text-slate-500" />
                      <span>{prop.furnishing?.replace('-', ' ') || 'Unspecified'}</span>
                    </div>
                    <span>
                      {prop.images?.length || 0} images • {prop.documents?.length || 0} docs
                    </span>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
