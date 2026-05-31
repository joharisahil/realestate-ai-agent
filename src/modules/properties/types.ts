export interface Property {
  id: string
  organization_id: string
  title: string
  description: string | null
  location: string
  address: string | null
  type: 'apartment' | 'villa' | 'commercial' | 'plot' | 'other'
  price: number
  bedrooms: number | null
  bathrooms: number | null
  area_sqft: number | null
  furnishing: 'unfurnished' | 'semi-furnished' | 'fully-furnished' | null
  availability: 'available' | 'sold' | 'rented'
  amenities: string[]
  owner_name: string | null
  owner_phone: string | null
  owner_email: string | null
  created_at: string
  updated_at: string
  images?: PropertyImage[]
  documents?: PropertyDocument[]
}

export interface PropertyImage {
  id: string
  property_id: string
  url: string
  created_at: string
}

export interface PropertyDocument {
  id: string
  property_id: string
  title: string
  url: string
  created_at: string
}

export interface PropertyFilters {
  search?: string
  location?: string
  type?: 'apartment' | 'villa' | 'commercial' | 'plot' | 'other' | 'all'
  priceMin?: number
  priceMax?: number
  bedrooms?: number
  furnishing?: 'unfurnished' | 'semi-furnished' | 'fully-furnished' | 'all'
  availability?: 'available' | 'sold' | 'rented' | 'all'
}
