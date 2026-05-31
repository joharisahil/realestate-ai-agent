export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          name: string
          slug: string
          plan: string
          logo_url: string | null
          settings: Json | null
          is_active: boolean
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          name: string
          slug: string
          plan?: string
          logo_url?: string | null
          settings?: Json | null
          is_active?: boolean
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          name?: string
          slug?: string
          plan?: string
          logo_url?: string | null
          settings?: Json | null
          is_active?: boolean
        }
      }
      profiles: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          full_name: string
          email: string
          phone: string | null
          role: string
          avatar_url: string | null
          is_available: boolean
          is_active: boolean
          last_assigned_at: string | null
        }
        Insert: {
          id: string
          created_at?: string
          updated_at?: string
          organization_id: string
          full_name: string
          email: string
          phone?: string | null
          role?: string
          avatar_url?: string | null
          is_available?: boolean
          is_active?: boolean
          last_assigned_at?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          full_name?: string
          email?: string
          phone?: string | null
          role?: string
          avatar_url?: string | null
          is_available?: boolean
          is_active?: boolean
          last_assigned_at?: string | null
        }
      }
      leads: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          full_name: string
          phone: string | null
          email: string | null
          source: string
          property_type: string | null
          budget_min: number | null
          budget_max: number | null
          preferred_location: string | null
          lead_status: string
          lead_temperature: string
          assigned_agent_id: string | null
          notes: string | null
          follow_up_at: string | null
          raw_payload: Json | null
          instagram_thread_id: string | null
          facebook_lead_id: string | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          full_name: string
          phone?: string | null
          email?: string | null
          source: string
          property_type?: string | null
          budget_min?: number | null
          budget_max?: number | null
          preferred_location?: string | null
          lead_status?: string
          lead_temperature?: string
          assigned_agent_id?: string | null
          notes?: string | null
          follow_up_at?: string | null
          raw_payload?: Json | null
          instagram_thread_id?: string | null
          facebook_lead_id?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          full_name?: string
          phone?: string | null
          email?: string | null
          source?: string
          property_type?: string | null
          budget_min?: number | null
          budget_max?: number | null
          preferred_location?: string | null
          lead_status?: string
          lead_temperature?: string
          assigned_agent_id?: string | null
          notes?: string | null
          follow_up_at?: string | null
          raw_payload?: Json | null
          instagram_thread_id?: string | null
          facebook_lead_id?: string | null
        }
      }
      properties: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          title: string
          location: string
          address: string | null
          type: string
          price: number
          bedrooms: number | null
          bathrooms: number | null
          furnishing_status: string | null
          availability_status: string
          amenities: Json | null
          owner_info: Json | null
          description: string | null
          is_featured: boolean
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          title: string
          location: string
          address?: string | null
          type: string
          price: number
          bedrooms?: number | null
          bathrooms?: number | null
          furnishing_status?: string | null
          availability_status?: string
          amenities?: Json | null
          owner_info?: Json | null
          description?: string | null
          is_featured?: boolean
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          title?: string
          location?: string
          address?: string | null
          type?: string
          price?: number
          bedrooms?: number | null
          bathrooms?: number | null
          furnishing_status?: string | null
          availability_status?: string
          amenities?: Json | null
          owner_info?: Json | null
          description?: string | null
          is_featured?: boolean
        }
      }
      calls: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          lead_id: string
          agent_id: string | null
          direction: string
          status: string
          duration: number | null
          recording_url: string | null
          twilio_sid: string | null
          twilio_conference_sid: string | null
          notes: string | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          lead_id: string
          agent_id?: string | null
          direction?: string
          status?: string
          duration?: number | null
          recording_url?: string | null
          twilio_sid?: string | null
          twilio_conference_sid?: string | null
          notes?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          lead_id?: string
          agent_id?: string | null
          direction?: string
          status?: string
          duration?: number | null
          recording_url?: string | null
          twilio_sid?: string | null
          twilio_conference_sid?: string | null
          notes?: string | null
        }
      }
      activities: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          lead_id: string | null
          user_id: string | null
          type: string
          title: string
          description: string | null
          metadata: Json | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          lead_id?: string | null
          user_id?: string | null
          type: string
          title: string
          description?: string | null
          metadata?: Json | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          lead_id?: string | null
          user_id?: string | null
          type?: string
          title?: string
          description?: string | null
          metadata?: Json | null
        }
      }
      followups: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          lead_id: string
          assigned_to: string | null
          due_at: string
          status: string
          type: string
          template: string | null
          notes: string | null
          snoozed_until: string | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          lead_id: string
          assigned_to?: string | null
          due_at: string
          status?: string
          type?: string
          template?: string | null
          notes?: string | null
          snoozed_until?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          lead_id?: string
          assigned_to?: string | null
          due_at?: string
          status?: string
          type?: string
          template?: string | null
          notes?: string | null
          snoozed_until?: string | null
        }
      }
      attendance: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          user_id: string
          check_in_at: string | null
          check_out_at: string | null
          check_in_lat: number | null
          check_in_lng: number | null
          check_out_lat: number | null
          check_out_lng: number | null
          selfie_url: string | null
          notes: string | null
          date: string
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          user_id: string
          check_in_at?: string | null
          check_out_at?: string | null
          check_in_lat?: number | null
          check_in_lng?: number | null
          check_out_lat?: number | null
          check_out_lng?: number | null
          selfie_url?: string | null
          notes?: string | null
          date: string
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          user_id?: string
          check_in_at?: string | null
          check_out_at?: string | null
          check_in_lat?: number | null
          check_in_lng?: number | null
          check_out_lat?: number | null
          check_out_lng?: number | null
          selfie_url?: string | null
          notes?: string | null
          date?: string
        }
      }
      notifications: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          user_id: string
          type: string
          title: string
          body: string | null
          read: boolean
          data: Json | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          user_id: string
          type: string
          title: string
          body?: string | null
          read?: boolean
          data?: Json | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          user_id?: string
          type?: string
          title?: string
          body?: string | null
          read?: boolean
          data?: Json | null
        }
      }
    }
  }
}
