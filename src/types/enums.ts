// Roles in the system
export enum UserRole {
  ADMIN = 'admin',
  SALES_MANAGER = 'sales_manager',
  SALES_AGENT = 'sales_agent',
  FIELD_EXECUTIVE = 'field_executive',
  SOCIAL_MEDIA_MANAGER = 'social_media_manager',
}

// Lead source channels
export enum LeadSource {
  FACEBOOK = 'facebook',
  INSTAGRAM = 'instagram',
  WEBSITE = 'website',
  WHATSAPP = 'whatsapp',
  MAGICBRICKS = 'magicbricks',
  HOUSING = 'housing',
  MANUAL = 'manual',
  API = 'api',
  ZAPIER = 'zapier',
  REFERRAL = 'referral',
  OTHER = 'other',
}

// Lead lifecycle status
export enum LeadStatus {
  NEW = 'new',
  CONTACTED = 'contacted',
  INTERESTED = 'interested',
  SITE_VISIT_SCHEDULED = 'site_visit_scheduled',
  SITE_VISIT_DONE = 'site_visit_done',
  NEGOTIATING = 'negotiating',
  WON = 'won',
  LOST = 'lost',
  NOT_INTERESTED = 'not_interested',
  JUNK = 'junk',
}

// Lead temperature / priority
export enum LeadTemperature {
  HOT = 'hot',
  WARM = 'warm',
  COLD = 'cold',
}

// Property types
export enum PropertyType {
  APARTMENT = 'apartment',
  VILLA = 'villa',
  PLOT = 'plot',
  COMMERCIAL = 'commercial',
  OFFICE = 'office',
  SHOP = 'shop',
  PENTHOUSE = 'penthouse',
  STUDIO = 'studio',
  ROW_HOUSE = 'row_house',
  BUNGALOW = 'bungalow',
  OTHER = 'other',
}

// Property availability
export enum PropertyAvailability {
  AVAILABLE = 'available',
  SOLD = 'sold',
  RESERVED = 'reserved',
  UNDER_CONSTRUCTION = 'under_construction',
  RENTED = 'rented',
}

// Property furnishing status
export enum FurnishingStatus {
  FURNISHED = 'furnished',
  SEMI_FURNISHED = 'semi_furnished',
  UNFURNISHED = 'unfurnished',
}

// Call status
export enum CallStatus {
  INITIATED = 'initiated',
  RINGING = 'ringing',
  AGENT_CONFIRMED = 'agent_confirmed',
  BRIDGING = 'bridging',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  FAILED = 'failed',
  NO_ANSWER = 'no_answer',
  BUSY = 'busy',
  CANCELLED = 'cancelled',
}

// Call direction
export enum CallDirection {
  INBOUND = 'inbound',
  OUTBOUND = 'outbound',
  BRIDGE = 'bridge',
}

// Follow-up types
export enum FollowupType {
  CALL = 'call',
  WHATSAPP = 'whatsapp',
  SMS = 'sms',
  EMAIL = 'email',
  SITE_VISIT = 'site_visit',
  MEETING = 'meeting',
  OTHER = 'other',
}

// Follow-up status
export enum FollowupStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  SNOOZED = 'snoozed',
  OVERDUE = 'overdue',
  CANCELLED = 'cancelled',
}

// Activity types
export enum ActivityType {
  LEAD_CREATED = 'lead_created',
  LEAD_UPDATED = 'lead_updated',
  LEAD_ASSIGNED = 'lead_assigned',
  CALL_INITIATED = 'call_initiated',
  CALL_COMPLETED = 'call_completed',
  CALL_FAILED = 'call_failed',
  WHATSAPP_SENT = 'whatsapp_sent',
  SMS_SENT = 'sms_sent',
  EMAIL_SENT = 'email_sent',
  PROPERTY_SHARED = 'property_shared',
  NOTE_ADDED = 'note_added',
  FOLLOWUP_CREATED = 'followup_created',
  FOLLOWUP_COMPLETED = 'followup_completed',
  STATUS_CHANGED = 'status_changed',
  SITE_VISIT_SCHEDULED = 'site_visit_scheduled',
}

// Notification types
export enum NotificationType {
  NEW_LEAD = 'new_lead',
  MISSED_CALL = 'missed_call',
  FOLLOWUP_DUE = 'followup_due',
  PROPERTY_SHARED = 'property_shared',
  ATTENDANCE_ISSUE = 'attendance_issue',
  SITE_VISIT_SCHEDULED = 'site_visit_scheduled',
  AGENT_ASSIGNED = 'agent_assigned',
  SYSTEM = 'system',
}

// Assignment strategies
export enum AssignmentStrategy {
  ROUND_ROBIN = 'round_robin',
  LEAST_BUSY = 'least_busy',
  MANUAL = 'manual',
}

// Social media platforms
export enum SocialPlatform {
  INSTAGRAM = 'instagram',
  FACEBOOK = 'facebook',
  YOUTUBE = 'youtube',
  LINKEDIN = 'linkedin',
  TWITTER = 'twitter',
}

// Social post status
export enum SocialPostStatus {
  DRAFT = 'draft',
  SCHEDULED = 'scheduled',
  PUBLISHED = 'published',
  FAILED = 'failed',
}

// WhatsApp message providers
export enum WhatsAppProvider {
  META = 'meta',
  TWILIO = 'twilio',
}
