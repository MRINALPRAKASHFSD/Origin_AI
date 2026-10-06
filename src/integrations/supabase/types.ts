export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type FileAsset = {
  id: string;
  user_id: string | null;
  guest_token_hash: string | null;
  storage_bucket: string;
  storage_key: string;
  original_filename: string;
  asset_kind: string;
  claimed_mime_type: string;
  verified_mime_type: string | null;
  file_size: number | null;
  upload_status: string;
  processing_status: string;
  client_request_id: string;
  failure_code: string | null;
  failure_message: string | null;
  created_at: string;
  upload_authorized_until: string;
  expires_at: string;
  updated_at: string;
};

type FileAssetInsert = {
  id?: string;
  user_id?: string | null;
  guest_token_hash?: string | null;
  storage_bucket?: string;
  storage_key: string;
  original_filename: string;
  asset_kind: string;
  claimed_mime_type: string;
  verified_mime_type?: string | null;
  file_size?: number | null;
  upload_status?: string;
  processing_status?: string;
  client_request_id: string;
  failure_code?: string | null;
  failure_message?: string | null;
  created_at?: string;
  upload_authorized_until: string;
  expires_at: string;
  updated_at?: string;
};

type FileAssetUpdate = Partial<FileAssetInsert>;

type AnalysisJob = {
  id: string;
  asset_id: string;
  idempotency_key: string;
  status: string;
  attempt_count: number;
  max_attempts: number;
  locked_at: string | null;
  locked_by: string | null;
  next_attempt_at: string;
  failure_code: string | null;
  failure_message: string | null;
  created_at: string;
  updated_at: string;
};

type AnalysisJobInsert = {
  id?: string;
  asset_id: string;
  idempotency_key: string;
  status?: string;
  attempt_count?: number;
  max_attempts?: number;
  locked_at?: string | null;
  locked_by?: string | null;
  next_attempt_at?: string;
  failure_code?: string | null;
  failure_message?: string | null;
  created_at?: string;
  updated_at?: string;
};

type AnalysisJobUpdate = Partial<AnalysisJobInsert>;

type FileUploadQuotaClaim = {
  id: string;
  ip_hash: string;
  user_id: string | null;
  is_guest: boolean;
  file_size: number;
  status: string;
  created_at: string;
};

type FileUploadQuotaClaimInsert = {
  id?: string;
  ip_hash: string;
  user_id?: string | null;
  is_guest: boolean;
  file_size: number;
  status?: string;
  created_at?: string;
};

type FileUploadQuotaClaimUpdate = Partial<FileUploadQuotaClaimInsert>;

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      scans: {
        Row: {
          ai_likelihood: number | null;
          confidence: string | null;
          created_at: string;
          guest_token_hash: string | null;
          id: string;
          input_text: string;
          ip_hash: string | null;
          model: string;
          result: Json;
          title: string;
          user_id: string | null;
          verdict: string;
        };
        Insert: {
          ai_likelihood?: number | null;
          confidence?: string | null;
          created_at?: string;
          guest_token_hash?: string | null;
          id?: string;
          input_text: string;
          ip_hash?: string | null;
          model: string;
          result: Json;
          title?: string;
          user_id?: string | null;
          verdict: string;
        };
        Update: {
          ai_likelihood?: number | null;
          confidence?: string | null;
          created_at?: string;
          guest_token_hash?: string | null;
          id?: string;
          input_text?: string;
          ip_hash?: string | null;
          model?: string;
          result?: Json;
          title?: string;
          user_id?: string | null;
          verdict?: string;
        };
        Relationships: [];
      };
      file_assets: {
        Row: FileAsset;
        Insert: FileAssetInsert;
        Update: FileAssetUpdate;
        Relationships: [];
      };
      analysis_jobs: {
        Row: AnalysisJob;
        Insert: AnalysisJobInsert;
        Update: AnalysisJobUpdate;
        Relationships: [];
      };
      file_upload_quota_claims: {
        Row: FileUploadQuotaClaim;
        Insert: FileUploadQuotaClaimInsert;
        Update: FileUploadQuotaClaimUpdate;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      claim_scan_quota: {
        Args: {
          p_guest: boolean;
          p_ip_hash: string;
          p_now?: string;
          p_user_id: string | null;
        };
        Returns: string | null;
      };
      consume_scan_quota: {
        Args: {
          p_claim_id: string;
        };
        Returns: undefined;
      };
      release_scan_quota: {
        Args: {
          p_claim_id: string;
        };
        Returns: undefined;
      };
      claim_file_upload_quota: {
        Args: {
          p_file_size: number;
          p_guest: boolean;
          p_ip_hash: string;
          p_now?: string;
          p_user_id: string | null;
        };
        Returns: string | null;
      };
      consume_file_upload_quota: {
        Args: {
          p_claim_id: string;
        };
        Returns: undefined;
      };
      release_file_upload_quota: {
        Args: {
          p_claim_id: string;
        };
        Returns: undefined;
      };
      transition_analysis_job: {
        Args: {
          p_failure_code?: string | null;
          p_failure_message?: string | null;
          p_job_id: string;
          p_locked_by?: string | null;
          p_status: string;
        };
        Returns: boolean;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
