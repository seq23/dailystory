export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      access_code_redemptions: {
        Row: {
          access_code_id: string
          code: string
          completed_at: string | null
          created_at: string
          expires_at: string | null
          id: string
          status: string
          stripe_customer_id: string | null
          stripe_session_id: string | null
          stripe_subscription_id: string | null
          trial_days: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_code_id: string
          code: string
          completed_at?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_session_id?: string | null
          stripe_subscription_id?: string | null
          trial_days: number
          user_id: string
        }
        Update: {
          access_code_id?: string
          code?: string
          completed_at?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_session_id?: string | null
          stripe_subscription_id?: string | null
          trial_days?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "access_code_redemptions_access_code_id_fkey"
            columns: ["access_code_id"]
            isOneToOne: false
            referencedRelation: "access_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      access_codes: {
        Row: {
          active: boolean
          code: string
          created_at: string
          id: string
          label: string | null
          trial_days: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          id?: string
          label?: string | null
          trial_days: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          id?: string
          label?: string | null
          trial_days?: number
        }
        Relationships: []
      }
      ai_prompt_debug_log: {
        Row: {
          api_response: NonNullable<Json>
          attempt: number
          bundle_data: NonNullable<Json>
          created_at: string
          details: Json | null
          id: string
          model: string
          page_number: number
          session_id: string
          success: boolean
          system_prompt: string
          token_limit: number
          user_id: string | null
          user_prompt: string
        }
        ComputedFields: never
        Insert: {
          api_response?: NonNullable<Json>
          attempt?: number
          bundle_data?: NonNullable<Json>
          created_at?: string
          details?: Json | null
          id?: string
          model?: string
          page_number?: number
          session_id: string
          success?: boolean
          system_prompt: string
          token_limit?: number
          user_id?: string | null
          user_prompt: string
        }
        Update: {
          api_response?: NonNullable<Json>
          attempt?: number
          bundle_data?: NonNullable<Json>
          created_at?: string
          details?: Json | null
          id?: string
          model?: string
          page_number?: number
          session_id?: string
          success?: boolean
          system_prompt?: string
          token_limit?: number
          user_id?: string | null
          user_prompt?: string
        }
        Relationships: []
      }
      analytics_sessions: {
        Row: {
          created_at: string
          ended_at: string | null
          id: string
          images_generated: number
          is_active: boolean
          is_premium: boolean
          pages_viewed: number
          session_id: string
          started_at: string
          stories_generated: number
          total_cost: number
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ended_at?: string | null
          id?: string
          images_generated?: number
          is_active?: boolean
          is_premium?: boolean
          pages_viewed?: number
          session_id: string
          started_at?: string
          stories_generated?: number
          total_cost?: number
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          ended_at?: string | null
          id?: string
          images_generated?: number
          is_active?: boolean
          is_premium?: boolean
          pages_viewed?: number
          session_id?: string
          started_at?: string
          stories_generated?: number
          total_cost?: number
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      api_rate_limits: {
        Row: {
          created_at: string
          endpoint: string
          id: string
          identifier: string
          request_count: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          endpoint: string
          id?: string
          identifier: string
          request_count?: number
          window_start?: string
        }
        Update: {
          created_at?: string
          endpoint?: string
          id?: string
          identifier?: string
          request_count?: number
          window_start?: string
        }
        Relationships: []
      }
      character_consistency_cache: {
        Row: {
          character_data: NonNullable<Json>
          character_key: string
          created_at: string | null
          session_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          character_data: NonNullable<Json>
          character_key: string
          created_at?: string | null
          session_id: string
          updated_at?: string | null
        }
        Update: {
          character_data?: NonNullable<Json>
          character_key?: string
          created_at?: string | null
          session_id?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      character_traits: {
        Row: {
          character_name: string
          created_at: string
          id: string
          updated_at: string
          user_id: string
          visual_traits: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          character_name: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
          visual_traits?: NonNullable<Json>
        }
        Update: {
          character_name?: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
          visual_traits?: NonNullable<Json>
        }
        Relationships: []
      }
      child_profiles: {
        Row: {
          avatar: Json | null
          birth_month: number | null
          birth_year: number | null
          created_at: string
          display_name: string
          favorite_animal: string | null
          favorite_color: string | null
          favorite_food: string | null
          grade_level: string | null
          hobbies: string | null
          id: string
          parent_email: string | null
          parent_user_id: string
          reading_grade: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar?: Json | null
          birth_month?: number | null
          birth_year?: number | null
          created_at?: string
          display_name: string
          favorite_animal?: string | null
          favorite_color?: string | null
          favorite_food?: string | null
          grade_level?: string | null
          hobbies?: string | null
          id?: string
          parent_email?: string | null
          parent_user_id: string
          reading_grade?: string | null
          updated_at?: string
        }
        Update: {
          avatar?: Json | null
          birth_month?: number | null
          birth_year?: number | null
          created_at?: string
          display_name?: string
          favorite_animal?: string | null
          favorite_color?: string | null
          favorite_food?: string | null
          grade_level?: string | null
          hobbies?: string | null
          id?: string
          parent_email?: string | null
          parent_user_id?: string
          reading_grade?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      client_boot_errors: {
        Row: {
          build: string | null
          created_at: string
          id: number
          kind: string
          message: string | null
          path: string | null
          source: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          build?: string | null
          created_at?: string
          id?: number
          kind: string
          message?: string | null
          path?: string | null
          source?: string | null
          user_agent?: string | null
        }
        Update: {
          build?: string | null
          created_at?: string
          id?: number
          kind?: string
          message?: string | null
          path?: string | null
          source?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      consent_records: {
        Row: {
          consent_given: boolean
          consent_text: string | null
          consent_type: string
          created_at: string
          given_at: string
          id: string
          ip_address: unknown
          user_agent: string | null
          user_id: string
          withdrawn_at: string | null
        }
        ComputedFields: never
        Insert: {
          consent_given?: boolean
          consent_text?: string | null
          consent_type: string
          created_at?: string
          given_at?: string
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id: string
          withdrawn_at?: string | null
        }
        Update: {
          consent_given?: boolean
          consent_text?: string | null
          consent_type?: string
          created_at?: string
          given_at?: string
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string
          withdrawn_at?: string | null
        }
        Relationships: []
      }
      cost_tracking: {
        Row: {
          api_endpoint: string | null
          cost: number
          created_at: string
          id: string
          input_tokens: number
          model_used: string
          operation_type: string
          output_tokens: number
          pricing_model: string | null
          provider: string | null
          quantity_used: number | null
          session_id: string
          timestamp: string
          unit_cost: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          api_endpoint?: string | null
          cost?: number
          created_at?: string
          id?: string
          input_tokens?: number
          model_used: string
          operation_type?: string
          output_tokens?: number
          pricing_model?: string | null
          provider?: string | null
          quantity_used?: number | null
          session_id: string
          timestamp?: string
          unit_cost?: number | null
          user_id?: string | null
        }
        Update: {
          api_endpoint?: string | null
          cost?: number
          created_at?: string
          id?: string
          input_tokens?: number
          model_used?: string
          operation_type?: string
          output_tokens?: number
          pricing_model?: string | null
          provider?: string | null
          quantity_used?: number | null
          session_id?: string
          timestamp?: string
          unit_cost?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      daily_country_stats: {
        Row: {
          city: string | null
          country: string
          created_at: string
          id: string
          region: string | null
          request_count: number
          stat_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country?: string
          created_at?: string
          id?: string
          region?: string | null
          request_count?: number
          stat_date?: string
          updated_at?: string
        }
        Update: {
          city?: string | null
          country?: string
          created_at?: string
          id?: string
          region?: string | null
          request_count?: number
          stat_date?: string
          updated_at?: string
        }
        Relationships: []
      }
      daily_usage_stats: {
        Row: {
          call_count: number
          created_at: string
          estimated_cost: number
          id: string
          operation_type: string
          provider: string | null
          stat_date: string
          total_input_tokens: number
          total_output_tokens: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          call_count?: number
          created_at?: string
          estimated_cost?: number
          id?: string
          operation_type?: string
          provider?: string | null
          stat_date?: string
          total_input_tokens?: number
          total_output_tokens?: number
          updated_at?: string
        }
        Update: {
          call_count?: number
          created_at?: string
          estimated_cost?: number
          id?: string
          operation_type?: string
          provider?: string | null
          stat_date?: string
          total_input_tokens?: number
          total_output_tokens?: number
          updated_at?: string
        }
        Relationships: []
      }
      data_breach_log: {
        Row: {
          breach_description: string
          created_at: string
          data_types_affected: string[]
          detected_at: string
          id: string
          incident_key: string | null
          logged_by: string | null
          remediation_steps: string | null
          reported_to_authority_at: string | null
          severity: string
          status: string
          updated_at: string
          users_affected_count: number | null
          users_notified_at: string | null
        }
        ComputedFields: never
        Insert: {
          breach_description: string
          created_at?: string
          data_types_affected?: string[]
          detected_at?: string
          id?: string
          incident_key?: string | null
          logged_by?: string | null
          remediation_steps?: string | null
          reported_to_authority_at?: string | null
          severity?: string
          status?: string
          updated_at?: string
          users_affected_count?: number | null
          users_notified_at?: string | null
        }
        Update: {
          breach_description?: string
          created_at?: string
          data_types_affected?: string[]
          detected_at?: string
          id?: string
          incident_key?: string | null
          logged_by?: string | null
          remediation_steps?: string | null
          reported_to_authority_at?: string | null
          severity?: string
          status?: string
          updated_at?: string
          users_affected_count?: number | null
          users_notified_at?: string | null
        }
        Relationships: []
      }
      discount_code_redemptions: {
        Row: {
          code: string
          discount_code_id: string
          id: string
          premium_until: string
          redeemed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          discount_code_id: string
          id?: string
          premium_until: string
          redeemed_at?: string
          user_id: string
        }
        Update: {
          code?: string
          discount_code_id?: string
          id?: string
          premium_until?: string
          redeemed_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "discount_code_redemptions_discount_code_id_fkey"
            columns: ["discount_code_id"]
            isOneToOne: false
            referencedRelation: "discount_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      discount_codes: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          current_uses: number
          description: string
          duration_days: number
          id: string
          max_uses: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          current_uses?: number
          description: string
          duration_days?: number
          id?: string
          max_uses?: number | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          current_uses?: number
          description?: string
          duration_days?: number
          id?: string
          max_uses?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      feedback: {
        Row: {
          category: string
          created_at: string
          id: string
          message: string
          page_url: string | null
          rating: number | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          id?: string
          message: string
          page_url?: string | null
          rating?: number | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          message?: string
          page_url?: string | null
          rating?: number | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      game_sessions: {
        Row: {
          child_profile_id: string | null
          created_at: string
          details: NonNullable<Json>
          duration_seconds: number | null
          game_type: string
          id: string
          language: string
          max_score: number
          score: number
          story_id: string | null
          story_title: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          child_profile_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          duration_seconds?: number | null
          game_type: string
          id?: string
          language?: string
          max_score?: number
          score?: number
          story_id?: string | null
          story_title?: string | null
          user_id: string
        }
        Update: {
          child_profile_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          duration_seconds?: number | null
          game_type?: string
          id?: string
          language?: string
          max_score?: number
          score?: number
          story_id?: string | null
          story_title?: string | null
          user_id?: string
        }
        Relationships: []
      }
      image_generation_debug: {
        Row: {
          api_response: Json | null
          context: Json | null
          created_at: string
          edge_function: string
          failure_reason: string | null
          id: string
          image_url: string | null
          negative_prompt: string | null
          page_number: number | null
          positive_prompt: string | null
          processing_time_ms: number | null
          session_id: string
          status: string
          success: boolean | null
          template_complexity: string | null
          tier: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          api_response?: Json | null
          context?: Json | null
          created_at?: string
          edge_function: string
          failure_reason?: string | null
          id?: string
          image_url?: string | null
          negative_prompt?: string | null
          page_number?: number | null
          positive_prompt?: string | null
          processing_time_ms?: number | null
          session_id: string
          status: string
          success?: boolean | null
          template_complexity?: string | null
          tier: string
          user_id?: string
        }
        Update: {
          api_response?: Json | null
          context?: Json | null
          created_at?: string
          edge_function?: string
          failure_reason?: string | null
          id?: string
          image_url?: string | null
          negative_prompt?: string | null
          page_number?: number | null
          positive_prompt?: string | null
          processing_time_ms?: number | null
          session_id?: string
          status?: string
          success?: boolean | null
          template_complexity?: string | null
          tier?: string
          user_id?: string
        }
        Relationships: []
      }
      incident_notice_versions: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          incident_id: string
          notice_version: string
          version_no: number
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          incident_id: string
          notice_version: string
          version_no: number
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          incident_id?: string
          notice_version?: string
          version_no?: number
        }
        Relationships: []
      }
      incident_notices: {
        Row: {
          attempts: number
          created_at: string
          incident_id: string
          last_error: string | null
          notice_version: string
          parent_user_id: string
          provider_id: string | null
          send_key: number
          send_key_at: string
          sent_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          incident_id: string
          last_error?: string | null
          notice_version: string
          parent_user_id: string
          provider_id?: string | null
          send_key?: number
          send_key_at?: string
          sent_at?: string | null
          status: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          incident_id?: string
          last_error?: string | null
          notice_version?: string
          parent_user_id?: string
          provider_id?: string | null
          send_key?: number
          send_key_at?: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      institution_app_links: {
        Row: {
          child_profile_id: string
          linked_at: string
          linked_by: string | null
          school_id: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          child_profile_id: string
          linked_at?: string
          linked_by?: string | null
          school_id: string
          student_id: string
        }
        Update: {
          child_profile_id?: string
          linked_at?: string
          linked_by?: string | null
          school_id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "institution_app_links_child_profile_id_fkey"
            columns: ["child_profile_id"]
            isOneToOne: true
            referencedRelation: "child_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "institution_app_links_student_id_school_id_fkey"
            columns: ["student_id", "school_id"]
            isOneToOne: false
            referencedRelation: "institution_students"
            referencedColumns: ["id", "school_id"]
          },
        ]
      }
      institution_assessments: {
        Row: {
          app_ref: string | null
          assessed_on: string
          class_id: string
          id: string
          reading_grade: string | null
          recorded_at: string
          recorded_by: string | null
          school_grade: string | null
          school_id: string
          source: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          app_ref?: string | null
          assessed_on: string
          class_id: string
          id?: string
          reading_grade?: string | null
          recorded_at?: string
          recorded_by?: string | null
          school_grade?: string | null
          school_id: string
          source?: string
          student_id: string
        }
        Update: {
          app_ref?: string | null
          assessed_on?: string
          class_id?: string
          id?: string
          reading_grade?: string | null
          recorded_at?: string
          recorded_by?: string | null
          school_grade?: string | null
          school_id?: string
          source?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "institution_assessments_class_id_student_id_school_id_fkey"
            columns: ["class_id", "student_id", "school_id"]
            isOneToOne: false
            referencedRelation: "institution_enrollments"
            referencedColumns: ["class_id", "student_id", "school_id"]
          },
        ]
      }
      institution_classes: {
        Row: {
          id: string
          name: string
          school_id: string
          teacher_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
          school_id: string
          teacher_user_id?: string | null
        }
        Update: {
          id?: string
          name?: string
          school_id?: string
          teacher_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "institution_classes_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "institution_schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "institution_classes_school_id_teacher_user_id_fkey"
            columns: ["school_id", "teacher_user_id"]
            isOneToOne: false
            referencedRelation: "institution_members"
            referencedColumns: ["school_id", "user_id"]
          },
        ]
      }
      institution_enrollments: {
        Row: {
          class_id: string
          school_id: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          class_id: string
          school_id: string
          student_id: string
        }
        Update: {
          class_id?: string
          school_id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "institution_enrollments_class_id_school_id_fkey"
            columns: ["class_id", "school_id"]
            isOneToOne: false
            referencedRelation: "institution_classes"
            referencedColumns: ["id", "school_id"]
          },
          {
            foreignKeyName: "institution_enrollments_student_id_school_id_fkey"
            columns: ["student_id", "school_id"]
            isOneToOne: false
            referencedRelation: "institution_students"
            referencedColumns: ["id", "school_id"]
          },
        ]
      }
      institution_members: {
        Row: {
          role: string
          school_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          role: string
          school_id: string
          user_id: string
        }
        Update: {
          role?: string
          school_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "institution_members_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "institution_schools"
            referencedColumns: ["id"]
          },
        ]
      }
      institution_quiz_results: {
        Row: {
          assessment_id: string
          correct: number
          skill: string
          total: number
        }
        ComputedFields: never
        Insert: {
          assessment_id: string
          correct: number
          skill: string
          total: number
        }
        Update: {
          assessment_id?: string
          correct?: number
          skill?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "institution_quiz_results_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "institution_assessments"
            referencedColumns: ["id"]
          },
        ]
      }
      institution_readings: {
        Row: {
          app_ref: string | null
          class_id: string
          completed: boolean
          id: string
          minutes: number
          read_at: string
          recorded_at: string
          recorded_by: string | null
          school_id: string
          source: string
          story_title: string
          student_id: string
          words_read: number | null
        }
        ComputedFields: never
        Insert: {
          app_ref?: string | null
          class_id: string
          completed?: boolean
          id?: string
          minutes: number
          read_at: string
          recorded_at?: string
          recorded_by?: string | null
          school_id: string
          source?: string
          story_title: string
          student_id: string
          words_read?: number | null
        }
        Update: {
          app_ref?: string | null
          class_id?: string
          completed?: boolean
          id?: string
          minutes?: number
          read_at?: string
          recorded_at?: string
          recorded_by?: string | null
          school_id?: string
          source?: string
          story_title?: string
          student_id?: string
          words_read?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "institution_readings_class_id_student_id_school_id_fkey"
            columns: ["class_id", "student_id", "school_id"]
            isOneToOne: false
            referencedRelation: "institution_enrollments"
            referencedColumns: ["class_id", "student_id", "school_id"]
          },
        ]
      }
      institution_schools: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      institution_students: {
        Row: {
          created_at: string
          display_name: string
          external_id: string
          id: string
          reading_grade: string | null
          school_grade: string | null
          school_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          external_id: string
          id?: string
          reading_grade?: string | null
          school_grade?: string | null
          school_id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          external_id?: string
          id?: string
          reading_grade?: string | null
          school_grade?: string | null
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "institution_students_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "institution_schools"
            referencedColumns: ["id"]
          },
        ]
      }
      lifecycle_email_log: {
        Row: {
          email_kind: string
          period_key: string
          provider_id: string | null
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          email_kind: string
          period_key?: string
          provider_id?: string | null
          sent_at?: string
          user_id: string
        }
        Update: {
          email_kind?: string
          period_key?: string
          provider_id?: string | null
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      lifecycle_email_prefs: {
        Row: {
          created_at: string
          is_test: boolean
          opted_out_at: string | null
          unsubscribe_token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_test?: boolean
          opted_out_at?: string | null
          unsubscribe_token?: string
          user_id: string
        }
        Update: {
          created_at?: string
          is_test?: boolean
          opted_out_at?: string | null
          unsubscribe_token?: string
          user_id?: string
        }
        Relationships: []
      }
      lifecycle_email_settings: {
        Row: {
          id: number
          paused: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id: number
          paused?: boolean
          updated_at?: string
        }
        Update: {
          id?: number
          paused?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      paid_call_rate: {
        Row: {
          bucket: string
          hits: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          hits?: number
          window_start: string
        }
        Update: {
          bucket?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      parental_consents: {
        Row: {
          child_profile_id: string | null
          consent_status: string
          consent_token: string | null
          created_at: string
          id: string
          ip_address: unknown
          parent_email: string
          revoked_at: string | null
          token_expires_at: string | null
          updated_at: string
          user_agent: string | null
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          child_profile_id?: string | null
          consent_status?: string
          consent_token?: string | null
          created_at?: string
          id?: string
          ip_address?: unknown
          parent_email: string
          revoked_at?: string | null
          token_expires_at?: string | null
          updated_at?: string
          user_agent?: string | null
          verified_at?: string | null
        }
        Update: {
          child_profile_id?: string | null
          consent_status?: string
          consent_token?: string | null
          created_at?: string
          id?: string
          ip_address?: unknown
          parent_email?: string
          revoked_at?: string | null
          token_expires_at?: string | null
          updated_at?: string
          user_agent?: string | null
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "parental_consents_child_profile_id_fkey"
            columns: ["child_profile_id"]
            isOneToOne: false
            referencedRelation: "child_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_info_incidents: {
        Row: {
          child_profile_id: string | null
          context_field: string
          created_at: string
          detected_content: string
          email_notification_sent: boolean
          email_notification_status: string | null
          id: string
          ip_address: unknown
          parent_notified_at: string | null
          updated_at: string
          user_agent: string | null
          user_id: string
          violation_type: string
        }
        ComputedFields: never
        Insert: {
          child_profile_id?: string | null
          context_field: string
          created_at?: string
          detected_content: string
          email_notification_sent?: boolean
          email_notification_status?: string | null
          id?: string
          ip_address?: unknown
          parent_notified_at?: string | null
          updated_at?: string
          user_agent?: string | null
          user_id: string
          violation_type: string
        }
        Update: {
          child_profile_id?: string | null
          context_field?: string
          created_at?: string
          detected_content?: string
          email_notification_sent?: boolean
          email_notification_status?: string | null
          id?: string
          ip_address?: unknown
          parent_notified_at?: string | null
          updated_at?: string
          user_agent?: string | null
          user_id?: string
          violation_type?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          account_restricted_at: string | null
          account_restriction_reason: string | null
          account_status: string
          avatar: Json | null
          created_at: string
          date_of_birth: string | null
          difficulty_level: string | null
          display_name: string | null
          favorite_animal: string | null
          favorite_color: string | null
          favorite_food: string | null
          grade_level: string | null
          hobbies: string | null
          id: string
          interests: string[] | null
          native_language: string | null
          reading_grade: string | null
          reading_level: string | null
          special_request: string | null
          story_language_preference: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_restricted_at?: string | null
          account_restriction_reason?: string | null
          account_status?: string
          avatar?: Json | null
          created_at?: string
          date_of_birth?: string | null
          difficulty_level?: string | null
          display_name?: string | null
          favorite_animal?: string | null
          favorite_color?: string | null
          favorite_food?: string | null
          grade_level?: string | null
          hobbies?: string | null
          id?: string
          interests?: string[] | null
          native_language?: string | null
          reading_grade?: string | null
          reading_level?: string | null
          special_request?: string | null
          story_language_preference?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          account_restricted_at?: string | null
          account_restriction_reason?: string | null
          account_status?: string
          avatar?: Json | null
          created_at?: string
          date_of_birth?: string | null
          difficulty_level?: string | null
          display_name?: string | null
          favorite_animal?: string | null
          favorite_color?: string | null
          favorite_food?: string | null
          grade_level?: string | null
          hobbies?: string | null
          id?: string
          interests?: string[] | null
          native_language?: string | null
          reading_grade?: string | null
          reading_level?: string | null
          special_request?: string | null
          story_language_preference?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      quiz_attempts: {
        Row: {
          child_profile_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: string
          language: string
          mode: string
          score: number
          story_id: string | null
          story_signature: string | null
          story_title: string | null
          total_questions: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          child_profile_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          language?: string
          mode?: string
          score?: number
          story_id?: string | null
          story_signature?: string | null
          story_title?: string | null
          total_questions?: number
          user_id: string
        }
        Update: {
          child_profile_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          language?: string
          mode?: string
          score?: number
          story_id?: string | null
          story_signature?: string | null
          story_title?: string | null
          total_questions?: number
          user_id?: string
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          action: string
          count: number
          created_at: string
          id: string
          identifier: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          action: string
          count?: number
          created_at?: string
          id?: string
          identifier: string
          window_start?: string
        }
        Update: {
          action?: string
          count?: number
          created_at?: string
          id?: string
          identifier?: string
          window_start?: string
        }
        Relationships: []
      }
      read_aloud_practice: {
        Row: {
          clips: number
          day: string
          sentence_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          clips?: number
          day: string
          sentence_key: string
          user_id: string
        }
        Update: {
          clips?: number
          day?: string
          sentence_key?: string
          user_id?: string
        }
        Relationships: []
      }
      read_aloud_time_zone: {
        Row: {
          changed_at: string
          time_zone: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          time_zone: string
          user_id: string
        }
        Update: {
          changed_at?: string
          time_zone?: string
          user_id?: string
        }
        Relationships: []
      }
      reading_sessions: {
        Row: {
          child_profile_id: string | null
          completed_at: string | null
          comprehension_score: number | null
          created_at: string
          difficulty_rating: number | null
          id: string
          pages_read: number | null
          started_at: string
          story_id: string | null
          time_spent: number | null
          user_id: string
          words_read: number | null
        }
        ComputedFields: never
        Insert: {
          child_profile_id?: string | null
          completed_at?: string | null
          comprehension_score?: number | null
          created_at?: string
          difficulty_rating?: number | null
          id?: string
          pages_read?: number | null
          started_at?: string
          story_id?: string | null
          time_spent?: number | null
          user_id: string
          words_read?: number | null
        }
        Update: {
          child_profile_id?: string | null
          completed_at?: string | null
          comprehension_score?: number | null
          created_at?: string
          difficulty_rating?: number | null
          id?: string
          pages_read?: number | null
          started_at?: string
          story_id?: string | null
          time_spent?: number | null
          user_id?: string
          words_read?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_reading_sessions_child"
            columns: ["child_profile_id"]
            isOneToOne: false
            referencedRelation: "child_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reading_sessions_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_stories: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          difficulty: string
          estimated_reading_time: number | null
          id: string
          image_cache_metadata: NonNullable<Json>
          is_favorite: boolean | null
          reading_grade: string | null
          tags: string[] | null
          title: string
          updated_at: string
          user_id: string
          user_preferences: Json | null
          word_count: number | null
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          difficulty: string
          estimated_reading_time?: number | null
          id?: string
          image_cache_metadata?: NonNullable<Json>
          is_favorite?: boolean | null
          reading_grade?: string | null
          tags?: string[] | null
          title: string
          updated_at?: string
          user_id: string
          user_preferences?: Json | null
          word_count?: number | null
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          difficulty?: string
          estimated_reading_time?: number | null
          id?: string
          image_cache_metadata?: NonNullable<Json>
          is_favorite?: boolean | null
          reading_grade?: string | null
          tags?: string[] | null
          title?: string
          updated_at?: string
          user_id?: string
          user_preferences?: Json | null
          word_count?: number | null
        }
        Relationships: []
      }
      security_audit_log: {
        Row: {
          created_at: string | null
          details: Json | null
          event_type: string
          id: string
          ip_address: unknown
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          details?: Json | null
          event_type: string
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          details?: Json | null
          event_type?: string
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      security_monitoring: {
        Row: {
          created_at: string
          details: Json | null
          event_type: string
          id: string
          ip_address: unknown
          operation: string | null
          risk_level: string | null
          sensitive_data_accessed: boolean | null
          table_name: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: Json | null
          event_type: string
          id?: string
          ip_address?: unknown
          operation?: string | null
          risk_level?: string | null
          sensitive_data_accessed?: boolean | null
          table_name?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          details?: Json | null
          event_type?: string
          id?: string
          ip_address?: unknown
          operation?: string | null
          risk_level?: string | null
          sensitive_data_accessed?: boolean | null
          table_name?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      stories: {
        Row: {
          age_group: string
          author_style: string | null
          comprehension_questions: Json | null
          content: string
          created_at: string
          id: string
          image_urls: string[] | null
          page_count: number | null
          reading_level: string
          theme: string | null
          title: string
          vocabulary_words: string[] | null
          word_count: number | null
        }
        ComputedFields: never
        Insert: {
          age_group: string
          author_style?: string | null
          comprehension_questions?: Json | null
          content: string
          created_at?: string
          id?: string
          image_urls?: string[] | null
          page_count?: number | null
          reading_level: string
          theme?: string | null
          title: string
          vocabulary_words?: string[] | null
          word_count?: number | null
        }
        Update: {
          age_group?: string
          author_style?: string | null
          comprehension_questions?: Json | null
          content?: string
          created_at?: string
          id?: string
          image_urls?: string[] | null
          page_count?: number | null
          reading_level?: string
          theme?: string | null
          title?: string
          vocabulary_words?: string[] | null
          word_count?: number | null
        }
        Relationships: []
      }
      story_collections: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_default: boolean | null
          name: string
          story_ids: string[] | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_default?: boolean | null
          name: string
          story_ids?: string[] | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_default?: boolean | null
          name?: string
          story_ids?: string[] | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      story_generation_failures: {
        Row: {
          build: string | null
          created_at: string
          error_type: string | null
          id: number
          message: string | null
          page_number: number | null
          path: string | null
          provider_attempts: Json | null
          session_id: string | null
          stage: string
        }
        ComputedFields: never
        Insert: {
          build?: string | null
          created_at?: string
          error_type?: string | null
          id?: number
          message?: string | null
          page_number?: number | null
          path?: string | null
          provider_attempts?: Json | null
          session_id?: string | null
          stage: string
        }
        Update: {
          build?: string | null
          created_at?: string
          error_type?: string | null
          id?: number
          message?: string | null
          page_number?: number | null
          path?: string | null
          provider_attempts?: Json | null
          session_id?: string | null
          stage?: string
        }
        Relationships: []
      }
      story_grade_word_shares: {
        Row: {
          created_at: string
          floor: number | null
          id: number
          min_share: number | null
          page_number: number | null
          pages: Json | null
          reads_at: string | null
          rewritten: boolean
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          floor?: number | null
          id?: number
          min_share?: number | null
          page_number?: number | null
          pages?: Json | null
          reads_at?: string | null
          rewritten?: boolean
          session_id?: string | null
        }
        Update: {
          created_at?: string
          floor?: number | null
          id?: number
          min_share?: number | null
          page_number?: number | null
          pages?: Json | null
          reads_at?: string | null
          rewritten?: boolean
          session_id?: string | null
        }
        Relationships: []
      }
      subscribers: {
        Row: {
          cancel_at_period_end: boolean
          cancelled_at: string | null
          created_at: string
          discount_activated: boolean | null
          discount_activated_at: string | null
          discount_code_pending: string | null
          email: string
          id: string
          override_end: string | null
          override_premium: boolean
          override_reason: string | null
          override_set_by: string | null
          override_tier: string | null
          stripe_customer_id: string | null
          stripe_livemode: boolean | null
          subscribed: boolean
          subscription_end: string | null
          subscription_tier: string | null
          trial_end: string | null
          trial_start: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          created_at?: string
          discount_activated?: boolean | null
          discount_activated_at?: string | null
          discount_code_pending?: string | null
          email: string
          id?: string
          override_end?: string | null
          override_premium?: boolean
          override_reason?: string | null
          override_set_by?: string | null
          override_tier?: string | null
          stripe_customer_id?: string | null
          stripe_livemode?: boolean | null
          subscribed?: boolean
          subscription_end?: string | null
          subscription_tier?: string | null
          trial_end?: string | null
          trial_start?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          created_at?: string
          discount_activated?: boolean | null
          discount_activated_at?: string | null
          discount_code_pending?: string | null
          email?: string
          id?: string
          override_end?: string | null
          override_premium?: boolean
          override_reason?: string | null
          override_set_by?: string | null
          override_tier?: string | null
          stripe_customer_id?: string | null
          stripe_livemode?: boolean | null
          subscribed?: boolean
          subscription_end?: string | null
          subscription_tier?: string | null
          trial_end?: string | null
          trial_start?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_content_signatures: {
        Row: {
          content_signature: string
          content_type: string
          created_at: string
          id: string
          story_session_number: number
          updated_at: string
          user_identifier: string
        }
        ComputedFields: never
        Insert: {
          content_signature: string
          content_type?: string
          created_at?: string
          id?: string
          story_session_number?: number
          updated_at?: string
          user_identifier: string
        }
        Update: {
          content_signature?: string
          content_type?: string
          created_at?: string
          id?: string
          story_session_number?: number
          updated_at?: string
          user_identifier?: string
        }
        Relationships: []
      }
      user_preferences: {
        Row: {
          active_child_id: string | null
          age: number | null
          avatar_skin_tone: string | null
          avatar_type: string | null
          created_at: string
          display_name: string | null
          favorite_animal: string | null
          favorite_color: string | null
          favorite_food: string | null
          grade_level: string | null
          hobbies: string | null
          id: string
          is_premium: boolean | null
          learning_goal: string | null
          native_language: string | null
          reading_preferences: Json | null
          story_preferences: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_child_id?: string | null
          age?: number | null
          avatar_skin_tone?: string | null
          avatar_type?: string | null
          created_at?: string
          display_name?: string | null
          favorite_animal?: string | null
          favorite_color?: string | null
          favorite_food?: string | null
          grade_level?: string | null
          hobbies?: string | null
          id?: string
          is_premium?: boolean | null
          learning_goal?: string | null
          native_language?: string | null
          reading_preferences?: Json | null
          story_preferences?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          active_child_id?: string | null
          age?: number | null
          avatar_skin_tone?: string | null
          avatar_type?: string | null
          created_at?: string
          display_name?: string | null
          favorite_animal?: string | null
          favorite_color?: string | null
          favorite_food?: string | null
          grade_level?: string | null
          hobbies?: string | null
          id?: string
          is_premium?: boolean | null
          learning_goal?: string | null
          native_language?: string | null
          reading_preferences?: Json | null
          story_preferences?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_active_child"
            columns: ["active_child_id"]
            isOneToOne: false
            referencedRelation: "child_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          ip_address: unknown
          is_active: boolean
          last_activity: string
          session_token_hash: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          ip_address?: unknown
          is_active?: boolean
          last_activity?: string
          session_token_hash: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          ip_address?: unknown
          is_active?: boolean
          last_activity?: string
          session_token_hash?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      visual_details: {
        Row: {
          character_name: string
          generated_at: string
          id: string
          image_url: string
          page_number: number
          session_id: string
          user_id: string
          visual_elements: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          character_name: string
          generated_at?: string
          id?: string
          image_url: string
          page_number?: number
          session_id: string
          user_id: string
          visual_elements?: NonNullable<Json>
        }
        Update: {
          character_name?: string
          generated_at?: string
          id?: string
          image_url?: string
          page_number?: number
          session_id?: string
          user_id?: string
          visual_elements?: NonNullable<Json>
        }
        Relationships: []
      }
      visual_details_cache: {
        Row: {
          character_name: string
          created_at: string
          detail_key: string
          detail_type: string
          detail_value: string
          id: string
          page_first_seen: number
          page_last_seen: number
          session_id: string
          updated_at: string
          visual_elements: Json | null
        }
        ComputedFields: never
        Insert: {
          character_name: string
          created_at?: string
          detail_key: string
          detail_type: string
          detail_value: string
          id?: string
          page_first_seen: number
          page_last_seen: number
          session_id: string
          updated_at?: string
          visual_elements?: Json | null
        }
        Update: {
          character_name?: string
          created_at?: string
          detail_key?: string
          detail_type?: string
          detail_value?: string
          id?: string
          page_first_seen?: number
          page_last_seen?: number
          session_id?: string
          updated_at?: string
          visual_elements?: Json | null
        }
        Relationships: []
      }
      vocabulary_progress: {
        Row: {
          definition: string | null
          first_encountered_at: string
          id: string
          last_reviewed_at: string | null
          mastery_level: number | null
          times_encountered: number | null
          user_id: string
          word: string
        }
        ComputedFields: never
        Insert: {
          definition?: string | null
          first_encountered_at?: string
          id?: string
          last_reviewed_at?: string | null
          mastery_level?: number | null
          times_encountered?: number | null
          user_id: string
          word: string
        }
        Update: {
          definition?: string | null
          first_encountered_at?: string
          id?: string
          last_reviewed_at?: string | null
          mastery_level?: number | null
          times_encountered?: number | null
          user_id?: string
          word?: string
        }
        Relationships: []
      }
      voice_overrides: {
        Row: {
          accent_note: string | null
          created_at: string
          display_name: string
          language_code: string
          model_id: string
          updated_at: string
          updated_by: string | null
          voice_id: string
        }
        ComputedFields: never
        Insert: {
          accent_note?: string | null
          created_at?: string
          display_name: string
          language_code: string
          model_id?: string
          updated_at?: string
          updated_by?: string | null
          voice_id: string
        }
        Update: {
          accent_note?: string | null
          created_at?: string
          display_name?: string
          language_code?: string
          model_id?: string
          updated_at?: string
          updated_by?: string | null
          voice_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      access_code_signups: {
        Row: {
          active: boolean | null
          checkouts_started: number | null
          code: string | null
          label: string | null
          signups: number | null
          trial_days: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      subscription_status_view: {
        Row: {
          created_at: string | null
          override_end: string | null
          override_premium: boolean | null
          subscribed: boolean | null
          subscription_end: string | null
          subscription_tier: string | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          override_end?: string | null
          override_premium?: boolean | null
          subscribed?: boolean | null
          subscription_end?: string | null
          subscription_tier?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          override_end?: string | null
          override_premium?: boolean | null
          subscribed?: boolean | null
          subscription_end?: string | null
          subscription_tier?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      anonymize_old_user_data: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      archive_legacy_character_tables: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_expired_sessions: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_image_generation_debug_logs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_old_debug_logs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_security_audit_log: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      comprehensive_security_cleanup: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      detect_subscription_access_anomalies: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      detect_suspicious_patterns: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      get_security_dashboard: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_user_subscription_status: {
        Args: { target_user_id?: string }
        Returns: {
          created_at: string
          override_end: string
          override_premium: boolean
          subscribed: boolean
          subscription_end: string
          subscription_tier: string
          updated_at: string
          user_id: string
        }[]
      }
      incident_notice_claim: {
        Args: {
          p_incident: string
          p_parent: string
          p_resend_unsure?: boolean
          p_version: string
        }
        Returns: Json
      }
      incident_notice_version: {
        Args: { p_content: Json; p_incident: string; p_version: string }
        Returns: number
      }
      institution_ai_lane: {
        Args: { p_child: string; p_user: string }
        Returns: string
      }
      institution_assign_teacher: {
        Args: { p_school: string; p_user: string }
        Returns: undefined
      }
      institution_delete_student: {
        Args: { p_student: string }
        Returns: undefined
      }
      institution_import_roster: {
        Args: { p_class: string; p_rows: Json }
        Returns: number
      }
      institution_link_app_profile: {
        Args: { p_child_profile: string; p_student: string }
        Returns: undefined
      }
      institution_record_assessment: {
        Args: {
          p_class: string
          p_date: string
          p_reading_grade: string
          p_school_grade: string
          p_scores: Json
          p_student: string
        }
        Returns: string
      }
      institution_unlink_app_profile: {
        Args: { p_child_profile: string }
        Returns: undefined
      }
      log_enhanced_security_event: {
        Args: {
          details_param?: Json
          event_type_param: string
          operation_param?: string
          risk_level_param?: string
          sensitive_data_param?: boolean
          table_name_param?: string
          user_id_param?: string
        }
        Returns: undefined
      }
      log_security_enhancement_completion: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      log_security_event: {
        Args: { details?: Json; event_type: string; user_id_param?: string }
        Returns: undefined
      }
      log_story_access_attempt: {
        Args: { access_granted: boolean; story_id: string; user_id: string }
        Returns: undefined
      }
      migrate_character_traits_to_cache: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      migrate_visual_details_to_cache: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      paid_call_hit: {
        Args: { p_buckets: string[]; p_limits: number[]; p_windows: number[] }
        Returns: string
      }
      purge_old_incidents: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      read_aloud_practice_hit: {
        Args: {
          p_clips: number
          p_sentence: string
          p_sentences: number
          p_time_zone: string
          p_user: string
          p_zone_days: number
        }
        Returns: Json
      }
      redeem_discount_code: {
        Args: { p_code: string; p_user_id: string }
        Returns: {
          code: string
          description: string
          duration_days: number
          premium_until: string
          status: string
        }[]
      }
      validate_password_strength: {
        Args: { password: string }
        Returns: boolean
      }
      validate_subscriber_access: {
        Args: { target_user_id: string }
        Returns: boolean
      }
      validate_subscription_view_access: {
        Args: { target_user_id?: string }
        Returns: boolean
      }
      validate_subscription_view_security: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      verify_phase3_security_completion: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      verify_subscription_view_security: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
