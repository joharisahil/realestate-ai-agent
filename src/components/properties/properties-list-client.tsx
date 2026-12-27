'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Plus, Search, MapPin, Building, BedDouble, Bath, SlidersHorizontal, Hammer, Compass, X } from 'lucide-react'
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
  const [filters, setFilters] = useState<PropertyFilters>({
    location: '',
    priceMin: 0,
    priceMax: 100000000,
    bedrooms: 0,
    furnishing: 'all',
    availability: 'all',
  })

  const formatINR = (num: number) => {
    if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`
    if (num >= 100000) return `₹${(num / 100000).toFixed(1)} Lakh`
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(num)
  }

  const resetFilters = () => {
    setFilters({ location: '', priceMin: 0, priceMax: 100000000, bedrooms: 0, furnishing: 'all', availability: 'all' })
    setSearch('')
    setActiveType('all')
  }

  const filteredProperties = initialProperties.filter((item) => {
    if (search) {
      const s = search.toLowerCase()
      const matchesSearch =
        item.title.toLowerCase().includes(s) ||
        (item.address && item.address.toLowerCase().includes(s)) ||
        item.location.toLowerCase().includes(s)
      if (!matchesSearch) return false
    }
    if (activeType !== 'all' && item.type !== activeType) return false
    if (filters.location) {
      const loc = filters.location.toLowerCase()
      if (!item.location.toLowerCase().includes(loc)) return false
    }
    if (filters.priceMin !== undefined && item.price < filters.priceMin) return false
    if (filters.priceMax !== undefined && item.price > filters.priceMax) return false
    if (filters.bedrooms && filters.bedrooms > 0 && item.bedrooms !== filters.bedrooms) return false
    if (filters.furnishing && filters.furnishing !== 'all' && item.furnishing !== filters.furnishing) return false
    if (filters.availability && filters.availability !== 'all' && item.availability !== filters.availability) return false
    return true
  })

  return (
    <div className="space-y-6 w-full overflow-x-hidden">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            Property Inventory
            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-600 text-xs font-semibold border border-blue-200">
              {filteredProperties.length} listed
            </span>
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage, filter, and share agency properties with matched prospects instantly.
          </p>
        </div>

        <Link
          href="/properties/new"
          className="gradient-brand hover:brightness-110 text-white px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 shadow-lg shadow-blue-500/15 transition-all duration-200 active:scale-95 shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Property
        </Link>
      </div>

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

      <AnimatePresence>
        {showFilters && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="glass-card rounded-2xl p-5 border border-slate-200 grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-5">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Location keyword</label>
                <input
                  type="text"
                  placeholder="e.g. Indiranagar"
                  value={filters.location}
                  onChange={(e) => setFilters({ ...filters, location: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Price ceiling</label>
                <input
                  type="range"
                  min="0"
                  max="100000000"
                  step="500000"
                  value={filters.priceMax}
                  onChange={(e) => setFilters({ ...filters, priceMax: Number(e.target.value) })}
                  className="w-full accent-blue-600 h-1 bg-slate-200 rounded-lg cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Min (₹0)</span>
                  <span className="font-semibold text-blue-600">{formatINR(filters.priceMax ?? 100000000)}</span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Bedrooms</label>
                <div className="flex gap-1.5">
                  {[0, 1, 2, 3, 4].map((num) => (
                    <button
                      key={num}
                      onClick={() => setFilters({ ...filters, bedrooms: num })}
                      className={`flex-1 py-1.5 text-xs font-semibold border rounded-lg transition-colors ${
                        filters.bedrooms === num
                          ? 'bg-blue-50 border-blue-300 text-blue-600'
                          : 'bg-white border-slate-300 text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {num === 0 ? 'Any' : `${num}BHK`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Furnishing</label>
                <select
                  value={filters.furnishing}
                  onChange={(e) => setFilters({ ...filters, furnishing: e.target.value as any })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-700 focus:outline-none focus:border-blue-500"
                >
                  <option value="all">All types</option>
                  <option value="unfurnished">Unfurnished</option>
                  <option value="semi-furnished">Semi-Furnished</option>
                  <option value="fully-furnished">Fully Furnished</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-500">Availability</label>
                <select
                  value={filters.availability}
                  onChange={(e) => setFilters({ ...filters, availability: e.target.value as any })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-700 focus:outline-none focus:border-blue-500"
                >
                  <option value="all">All statuses</option>
                  <option value="available">Available</option>
                  <option value="rented">Rented</option>
                  <option value="sold">Sold</option>
                </select>
              </div>

              <div className="flex items-end justify-end md:col-span-3 lg:col-span-3">
                <button
                  onClick={resetFilters}
                  className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                  Reset all filters
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex border-b border-slate-200 overflow-x-auto no-scrollbar">
        {propertyTypes.map((tab) => (
          <button
            key={tab.value}
            onClick={() => setActiveType(tab.value)}
            className={`px-4 py-3 text-sm font-medium transition-all relative shrink-0 ${
              activeType === tab.value ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {tab.label}
            {activeType === tab.value && (
              <motion.div
                layoutId="propertyTabUnderline"
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600"
                transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              />
            )}
          </button>
        ))}
      </div>

      {filteredProperties.length === 0 ? (
        <div className="glass-card rounded-2xl p-16 flex flex-col items-center justify-center text-center">
          <div className="w-14 h-14 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 mb-4">
            <Building className="w-6 h-6" />
          </div>
          <p className="text-base font-semibold text-slate-700">No properties matched</p>
          <p className="text-sm text-slate-500 mt-1 max-w-md">
            Try adjusting your search terms, categories, or resetting the advanced filter criteria.
          </p>
          <button
            onClick={resetFilters}
            className="mt-4 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-all"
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
                className="glass-card rounded-2xl overflow-hidden hover:shadow-md group flex flex-col transition-all duration-300 border border-slate-200 bg-white"
              >
                <div className="h-44 bg-slate-100 relative overflow-hidden shrink-0 border-b border-slate-200">
                  {hasImages ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={prop.images![0].url}
                      alt={prop.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-100 to-slate-200 flex flex-col items-center justify-center gap-2 group-hover:scale-105 transition-transform duration-500">
                      <div className="w-12 h-12 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
                        <Building className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] uppercase font-bold tracking-widest text-slate-500">
                        {prop.type}
                      </span>
                    </div>
                  )}

                  <div className="absolute top-3 left-3 right-3 flex justify-between items-center z-10">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/90 backdrop-blur-md border border-slate-200 text-slate-700">
                      {prop.type}
                    </span>

                    <span
                      className={`status-badge border shadow-sm ${
                        prop.availability === 'available'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : prop.availability === 'rented'
                          ? 'bg-blue-50 border-blue-200 text-blue-700'
                          : 'bg-red-50 border-red-200 text-red-700'
                      }`}
                    >
                      {prop.availability}
                    </span>
                  </div>

                  <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200 text-sm font-bold text-slate-900 shadow-sm">
                    {formatINR(prop.price)}
                  </div>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 group-hover:text-blue-700 line-clamp-1 transition-colors">
                      {prop.title}
                    </h3>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{prop.location}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-200 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5 justify-center">
                      <BedDouble className="w-3.5 h-3.5 text-slate-400" />
                      <span>{prop.bedrooms ? `${prop.bedrooms} BHK` : '—'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center border-x border-slate-200">
                      <Bath className="w-3.5 h-3.5 text-slate-400" />
                      <span>{prop.bathrooms ? `${prop.bathrooms} Bath` : '—'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <Compass className="w-3.5 h-3.5 text-slate-400" />
                      <span>{prop.area_sqft ? `${prop.area_sqft} sqft` : '—'}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                    <div className="flex items-center gap-1 capitalize">
                      <Hammer className="w-3 h-3 text-slate-400" />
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