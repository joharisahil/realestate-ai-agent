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
      branches: {
        Row: {
          id: string
          organization_id: string
          name: string
          address: string | null
          phone: string | null
          map_url: string | null
          business_days: string[]
          business_hours: Json | null
          break_hours: Json | null
          meta_page_names: string[]
          is_default: boolean
          is_active: boolean
          assignment_mode: 'round_robin' | 'least_busy'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          name: string
          address?: string | null
          phone?: string | null
          map_url?: string | null
          business_days?: string[]
          business_hours?: Json | null
          break_hours?: Json | null
          meta_page_names?: string[]
          is_default?: boolean
          is_active?: boolean
          assignment_mode?: 'round_robin' | 'least_busy'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          name?: string
          address?: string | null
          phone?: string | null
          map_url?: string | null
          business_days?: string[]
          business_hours?: Json | null
          break_hours?: Json | null
          meta_page_names?: string[]
          is_default?: boolean
          is_active?: boolean
          assignment_mode?: 'round_robin' | 'least_busy'
          created_at?: string
          updated_at?: string
        }
      }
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
          branch_id: string | null
          full_name: string
          email: string
          phone: string | null
          role: string
          role_id: string | null
          avatar_url: string | null
          is_available: boolean
          is_active: boolean
          last_assigned_at: string | null
          routing_priority: number
        }
        Insert: {
          id: string
          created_at?: string
          updated_at?: string
          organization_id: string
          branch_id?: string | null
          full_name: string
          email: string
          phone?: string | null
          role?: string
          role_id?: string | null
          avatar_url?: string | null
          is_available?: boolean
          is_active?: boolean
          last_assigned_at?: string | null
          routing_priority?: number
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          branch_id?: string | null
          full_name?: string
          email?: string
          phone?: string | null
          role?: string
          role_id?: string | null
          avatar_url?: string | null
          is_available?: boolean
          is_active?: boolean
          last_assigned_at?: string | null
          routing_priority?: number
        }
      }
      roles: {
        Row: { id: string; organization_id: string; name: string; role_key: string; permissions: Json; created_at: string; updated_at: string }
        Insert: { id?: string; organization_id: string; name: string; role_key: string; permissions?: Json; created_at?: string; updated_at?: string }
        Update: { id?: string; organization_id?: string; name?: string; role_key?: string; permissions?: Json; created_at?: string; updated_at?: string }
      }
      leads: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          last_activity_at: string | null
          organization_id: string
          branch_id: string | null
          full_name: string
          phone: string | null
          email: string | null
          source: string
          interested_in: string | null
          property_type: string | null
          budget_min: number | null
          budget_max: number | null
          preferred_location: string | null
          lead_status: string
          lead_temperature: string
          assigned_agent_id: string | null
          assigned_to: string | null
          location_preference: string | null
          status: string
          priority: string
          metadata: Json | null
          notes: string | null
          follow_up_at: string | null
          next_follow_up: string | null
          raw_payload: Json | null
          instagram_thread_id: string | null
          facebook_lead_id: string | null
          referred_by_name: string | null
          referred_by_relation: string | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          last_activity_at?: string | null
          organization_id: string
          branch_id?: string | null
          full_name: string
          phone?: string | null
          email?: string | null
          source: string
          interested_in?: string | null
          property_type?: string | null
          budget_min?: number | null
          budget_max?: number | null
          preferred_location?: string | null
          lead_status?: string
          lead_temperature?: string
          assigned_agent_id?: string | null
          assigned_to?: string | null
          location_preference?: string | null
          status?: string
          priority?: string
          metadata?: Json | null
          notes?: string | null
          follow_up_at?: string | null
          next_follow_up?: string | null
          raw_payload?: Json | null
          instagram_thread_id?: string | null
          facebook_lead_id?: string | null
          referred_by_name?: string | null
          referred_by_relation?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          last_activity_at?: string | null
          organization_id?: string
          branch_id?: string | null
          full_name?: string
          phone?: string | null
          email?: string | null
          source?: string
          interested_in?: string | null
          property_type?: string | null
          budget_min?: number | null
          budget_max?: number | null
          preferred_location?: string | null
          lead_status?: string
          lead_temperature?: string
          assigned_agent_id?: string | null
          assigned_to?: string | null
          location_preference?: string | null
          status?: string
          priority?: string
          metadata?: Json | null
          notes?: string | null
          follow_up_at?: string | null
          next_follow_up?: string | null
          raw_payload?: Json | null
          instagram_thread_id?: string | null
          facebook_lead_id?: string | null
          referred_by_name?: string | null
          referred_by_relation?: string | null
        }
      }
      properties: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          branch_id: string | null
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
          latitude: number | null
          longitude: number | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          branch_id?: string | null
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
          latitude?: number | null
          longitude?: number | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          branch_id?: string | null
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
          latitude?: number | null
          longitude?: number | null
        }
      }
      property_routing_rules: {
        Row: {
          id: string
          organization_id: string
          property_id: string
          agent_id: string
          priority: number
          created_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          property_id: string
          agent_id: string
          priority?: number
          created_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          property_id?: string
          agent_id?: string
          priority?: number
          created_at?: string
        }
      }
      call_queue: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          priority: number
          status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled'
          scheduled_at: string
          attempts: number
          retry_chain_id: string | null
          excluded_agent_ids: string[]
          related_followup_id: string | null
          assigned_agent_id: string | null
          dispatch_attempts: number
          last_dispatch_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          lead_id: string
          priority?: number
          status?: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled'
          scheduled_at?: string
          attempts?: number
          retry_chain_id?: string | null
          excluded_agent_ids?: string[]
          related_followup_id?: string | null
          assigned_agent_id?: string | null
          dispatch_attempts?: number
          last_dispatch_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          lead_id?: string
          priority?: number
          status?: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled'
          scheduled_at?: string
          attempts?: number
          retry_chain_id?: string | null
          excluded_agent_ids?: string[]
          related_followup_id?: string | null
          assigned_agent_id?: string | null
          dispatch_attempts?: number
          last_dispatch_at?: string | null
          created_at?: string
        }
      }
      calls: {
        Row: {
          id: string
          created_at: string
          updated_at: string
          organization_id: string
          branch_id: string | null
          lead_id: string
          agent_id: string | null
          direction: string
          status: string
          duration: number | null
          recording_url: string | null
          ainvox_uuid: string | null
          notes: string | null
          transcript: string | null
          ai_insights: Json | null
          ai_approved: boolean
          requirements_override: Json | null
          followup_id: string | null
          referral: Json | null
          agent_attempts: number
          client_attempts: number
          agent_status: string | null
          client_status: string | null
          ringing_at: string | null
          answered_at: string | null
          ring_timeout_seconds: number | null
          agent_ringing_at: string | null
          agent_answered_at: string | null
          client_ringing_at: string | null
          client_answered_at: string | null
          wrap_up_status: 'pending' | 'completed' | 'skipped' | null
          wrap_up_agent_id: string | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          branch_id?: string | null
          lead_id: string
          agent_id?: string | null
          direction?: string
          status?: string
          duration?: number | null
          recording_url?: string | null
          ainvox_uuid?: string | null
          notes?: string | null
          transcript?: string | null
          ai_insights?: Json | null
          ai_approved?: boolean
          requirements_override?: Json | null
          followup_id?: string | null
          referral?: Json | null
          agent_attempts?: number
          client_attempts?: number
          agent_status?: string | null
          client_status?: string | null
          ringing_at?: string | null
          answered_at?: string | null
          ring_timeout_seconds?: number | null
          agent_ringing_at?: string | null
          agent_answered_at?: string | null
          client_ringing_at?: string | null
          client_answered_at?: string | null
          wrap_up_status?: 'pending' | 'completed' | 'skipped' | null
          wrap_up_agent_id?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          branch_id?: string | null
          lead_id?: string
          agent_id?: string | null
          direction?: string
          status?: string
          duration?: number | null
          recording_url?: string | null
          ainvox_uuid?: string | null
          notes?: string | null
          transcript?: string | null
          ai_insights?: Json | null
          ai_approved?: boolean
          requirements_override?: Json | null
          followup_id?: string | null
          referral?: Json | null
          agent_attempts?: number
          client_attempts?: number
          agent_status?: string | null
          client_status?: string | null
          ringing_at?: string | null
          answered_at?: string | null
          ring_timeout_seconds?: number | null
          agent_ringing_at?: string | null
          agent_answered_at?: string | null
          client_ringing_at?: string | null
          client_answered_at?: string | null
          wrap_up_status?: 'pending' | 'completed' | 'skipped' | null
          wrap_up_agent_id?: string | null
        }
      }
      property_shares: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          property_id: string
          sent_by: string | null
          message_id: string | null
          status: 'sent' | 'delivered' | 'read' | 'failed'
          created_at: string
          tracking_token: string
        }
        Insert: {
          id?: string
          organization_id: string
          lead_id: string
          property_id: string
          sent_by?: string | null
          message_id?: string | null
          status?: 'sent' | 'delivered' | 'read' | 'failed'
          created_at?: string
          tracking_token?: string
        }
        Update: {
          id?: string
          organization_id?: string
          lead_id?: string
          property_id?: string
          sent_by?: string | null
          message_id?: string | null
          status?: 'sent' | 'delivered' | 'read' | 'failed'
          created_at?: string
          tracking_token?: string
        }
      }
      property_views: {
        Row: {
          id: string
          organization_id: string
          lead_id: string
          property_id: string
          viewed_at: string
          ip_address: string | null
          user_agent: string | null
        }
        Insert: {
          id?: string
          organization_id: string
          lead_id: string
          property_id: string
          viewed_at?: string
          ip_address?: string | null
          user_agent?: string | null
        }
        Update: {
          id?: string
          organization_id?: string
          lead_id?: string
          property_id?: string
          viewed_at?: string
          ip_address?: string | null
          user_agent?: string | null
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
          branch_id: string | null
          lead_id: string
          assigned_to: string | null
          due_at: string
          status: string
          type: string
          template: string | null
          notes: string | null
          snoozed_until: string | null
          attempts: number
          last_attempt_at: string | null
          reminder_sent: boolean
          property_id: string | null
          missed_at: string | null
          missed_reason: string | null
          ai_suggested_action: string | null
          ai_suggestion_reason: string | null
          ai_suggestion_hash: string | null
          ai_suggestion_computed_at: string | null
        }
        Insert: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id: string
          branch_id?: string | null
          lead_id: string
          assigned_to?: string | null
          due_at: string
          status?: string
          type?: string
          template?: string | null
          notes?: string | null
          snoozed_until?: string | null
          attempts?: number
          last_attempt_at?: string | null
          reminder_sent?: boolean
          property_id?: string | null
          missed_at?: string | null
          missed_reason?: string | null
          ai_suggested_action?: string | null
          ai_suggestion_reason?: string | null
          ai_suggestion_hash?: string | null
          ai_suggestion_computed_at?: string | null
        }
        Update: {
          id?: string
          created_at?: string
          updated_at?: string
          organization_id?: string
          branch_id?: string | null
          lead_id?: string
          assigned_to?: string | null
          due_at?: string
          status?: string
          type?: string
          template?: string | null
          notes?: string | null
          snoozed_until?: string | null
          attempts?: number
          last_attempt_at?: string | null
          reminder_sent?: boolean
          property_id?: string | null
          missed_at?: string | null
          missed_reason?: string | null
          ai_suggested_action?: string | null
          ai_suggestion_reason?: string | null
          ai_suggestion_hash?: string | null
          ai_suggestion_computed_at?: string | null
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
