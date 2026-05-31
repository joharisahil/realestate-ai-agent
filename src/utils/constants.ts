// Application-wide constants

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'EstateFlow CRM'
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

// Pagination defaults
export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 100

// Lead assignment
export const MAX_ASSIGNMENT_RETRIES = 3
export const ASSIGNMENT_RETRY_DELAY_MS = 2000

// Twilio call settings
export const CALL_TIMEOUT_SECONDS = 30
export const MAX_CALL_RETRIES = 3
export const AGENT_CONFIRM_TIMEOUT_SECONDS = 20

// Follow-up
export const FOLLOWUP_REMINDER_MINUTES_BEFORE = 30

// File upload limits
export const MAX_IMAGE_SIZE_MB = 5
export const MAX_DOCUMENT_SIZE_MB = 20
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const ALLOWED_DOCUMENT_TYPES = ['application/pdf']

// Supabase storage buckets
export const STORAGE_BUCKET_PROPERTIES = 'property-images'
export const STORAGE_BUCKET_DOCUMENTS = 'property-documents'
export const STORAGE_BUCKET_AVATARS = 'avatars'
export const STORAGE_BUCKET_ATTENDANCE = 'attendance-selfies'

// Lead sources for display
export const LEAD_SOURCE_LABELS: Record<string, string> = {
  facebook: 'Facebook Lead Ads',
  instagram: 'Instagram DM',
  website: 'Website Form',
  whatsapp: 'WhatsApp',
  magicbricks: 'MagicBricks',
  housing: 'Housing.com',
  manual: 'Manual Entry',
  api: 'API / Webhook',
  zapier: 'Zapier',
  referral: 'Referral',
  other: 'Other',
}

// Lead status colors for UI badges
export const LEAD_STATUS_COLORS: Record<string, string> = {
  new: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  contacted: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  interested: 'bg-green-500/20 text-green-400 border-green-500/30',
  site_visit_scheduled: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
  site_visit_done: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30',
  negotiating: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
  won: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  lost: 'bg-red-500/20 text-red-400 border-red-500/30',
  not_interested: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
  junk: 'bg-rose-500/20 text-rose-400 border-rose-500/30',
}

// Lead temperature colors
export const TEMPERATURE_COLORS: Record<string, string> = {
  hot: 'text-red-400',
  warm: 'text-orange-400',
  cold: 'text-blue-400',
}

// Navigation items
export const BOTTOM_NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: 'LayoutDashboard' },
  { href: '/leads', label: 'Leads', icon: 'Users' },
  { href: '/properties', label: 'Properties', icon: 'Building2' },
  { href: '/followups', label: 'Follow-ups', icon: 'CalendarCheck' },
  { href: '/more', label: 'More', icon: 'MoreHorizontal' },
] as const
