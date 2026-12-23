export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type StaffRole = 'admin' | 'kitchen' | 'waiter' | 'billing';
export type TableSessionStatus = 'open' | 'billing' | 'closed';
export type TableSessionCloseReason = 'paid' | 'rejected';
export type OrderStatus =
  | 'pending_confirmation'
  | 'new'
  | 'cooking'
  | 'ready'
  | 'served'
  | 'cancelled';
export type PaymentMethod = 'cash' | 'online';
export type PaymentStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'refund_required'
  | 'refunded';
export type WebhookEventStatus = 'received' | 'processed' | 'ignored' | 'failed';

export interface Database {
  public: {
    Tables: {
      restaurants: {
        Row: {
          id: string;
          name: string;
          slug: string;
          currency: string;
          gst_rate_percent: number;
          gstin: string | null;
          legal_name: string | null;
          address: string | null;
          invoice_prefix: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          currency?: string;
          gst_rate_percent?: number;
          gstin?: string | null;
          legal_name?: string | null;
          address?: string | null;
          invoice_prefix?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          slug?: string;
          currency?: string;
          gst_rate_percent?: number;
          gstin?: string | null;
          legal_name?: string | null;
          address?: string | null;
          invoice_prefix?: string;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      staff: {
        Row: {
          id: string;
          restaurant_id: string;
          user_id: string;
          name: string;
          email: string;
          role: StaffRole;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          restaurant_id: string;
          user_id: string;
          name: string;
          email: string;
          role: StaffRole;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          name?: string;
          email?: string;
          role?: StaffRole;
          is_active?: boolean;
        };
        Relationships: [];
      };
      tables: {
        Row: {
          id: string;
          restaurant_id: string;
          label: string;
          capacity: number;
          qr_token: string;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          restaurant_id: string;
          label: string;
          capacity?: number;
          qr_token: string;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          label?: string;
          capacity?: number;
          qr_token?: string;
          is_active?: boolean;
        };
        Relationships: [];
      };
      table_sessions: {
        Row: {
          id: string;
          restaurant_id: string;
          table_id: string;
          status: TableSessionStatus;
          gst_rate_percent: number;
          confirmed_at: string | null;
          confirmed_by: string | null;
          billing_started_at: string | null;
          billing_started_by: string | null;
          close_reason: TableSessionCloseReason | null;
          opened_at: string;
          closed_at: string | null;
        };
        Insert: {
          id?: string;
          restaurant_id: string;
          table_id: string;
          status?: TableSessionStatus;
          gst_rate_percent: number;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          billing_started_at?: string | null;
          billing_started_by?: string | null;
          close_reason?: TableSessionCloseReason | null;
          opened_at?: string;
          closed_at?: string | null;
        };
        Update: {
          status?: TableSessionStatus;
          gst_rate_percent?: number;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          billing_started_at?: string | null;
          billing_started_by?: string | null;
          close_reason?: TableSessionCloseReason | null;
          closed_at?: string | null;
        };
        Relationships: [];
      };
      menu_items: {
        Row: {
          id: string;
          restaurant_id: string;
          category: string;
          name: string;
          description: string;
          price_paise: number;
          image_url: string | null;
          is_veg: boolean;
          is_available: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          restaurant_id: string;
          category: string;
          name: string;
          description?: string;
          price_paise: number;
          image_url?: string | null;
          is_veg?: boolean;
          is_available?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          category?: string;
          name?: string;
          description?: string;
          price_paise?: number;
          image_url?: string | null;
          is_veg?: boolean;
          is_available?: boolean;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          restaurant_id: string;
          table_session_id: string;
          table_id: string;
          order_number: number;
          idempotency_key: string;
          status: OrderStatus;
          customer_note: string | null;
          subtotal_paise: number;
          confirmed_at: string | null;
          cooking_at: string | null;
          ready_at: string | null;
          served_at: string | null;
          cancelled_at: string | null;
          cancellation_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          restaurant_id: string;
          table_session_id: string;
          table_id: string;
          order_number: number;
          idempotency_key: string;
          status: OrderStatus;
          customer_note?: string | null;
          subtotal_paise: number;
          confirmed_at?: string | null;
          cooking_at?: string | null;
          ready_at?: string | null;
          served_at?: string | null;
          cancelled_at?: string | null;
          cancellation_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: OrderStatus;
          customer_note?: string | null;
          subtotal_paise?: number;
          confirmed_at?: string | null;
          cooking_at?: string | null;
          ready_at?: string | null;
          served_at?: string | null;
          cancelled_at?: string | null;
          cancellation_reason?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          restaurant_id: string;
          order_id: string;
          menu_item_id: string;
          item_name: string;
          unit_price_paise: number;
          quantity: number;
          note: string | null;
          line_total_paise: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          restaurant_id: string;
          order_id: string;
          menu_item_id: string;
          item_name: string;
          unit_price_paise: number;
          quantity: number;
          note?: string | null;
          line_total_paise: number;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      payments: {
        Row: {
          id: string;
          restaurant_id: string;
          table_session_id: string;
          method: PaymentMethod;
          status: PaymentStatus;
          financial_year: string | null;
          invoice_number: string | null;
          restaurant_gstin: string | null;
          subtotal_paise: number;
          gst_rate_percent: number;
          cgst_rate_percent: number;
          sgst_rate_percent: number;
          cgst_paise: number;
          sgst_paise: number;
          gst_paise: number;
          total_paise: number;
          razorpay_order_id: string | null;
          razorpay_payment_id: string | null;
          needs_refund: boolean;
          refund_reason: string | null;
          failure_reason: string | null;
          marked_paid_by: string | null;
          paid_at: string | null;
          flagged_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          restaurant_id: string;
          table_session_id: string;
          method: PaymentMethod;
          status?: PaymentStatus;
          financial_year?: string | null;
          invoice_number?: string | null;
          restaurant_gstin?: string | null;
          subtotal_paise: number;
          gst_rate_percent: number;
          cgst_rate_percent: number;
          sgst_rate_percent: number;
          cgst_paise: number;
          sgst_paise: number;
          gst_paise: number;
          total_paise: number;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          needs_refund?: boolean;
          refund_reason?: string | null;
          failure_reason?: string | null;
          marked_paid_by?: string | null;
          paid_at?: string | null;
          flagged_at?: string | null;
          created_at?: string;
        };
        Update: {
          status?: PaymentStatus;
          financial_year?: string | null;
          invoice_number?: string | null;
          restaurant_gstin?: string | null;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          needs_refund?: boolean;
          refund_reason?: string | null;
          failure_reason?: string | null;
          marked_paid_by?: string | null;
          paid_at?: string | null;
          flagged_at?: string | null;
        };
        Relationships: [];
      };
      webhook_events: {
        Row: {
          id: string;
          provider: string;
          event_id: string;
          event_type: string;
          signature_verified: boolean;
          payload: Json;
          status: WebhookEventStatus;
          error_message: string | null;
          received_at: string;
          processed_at: string | null;
        };
        Insert: {
          id?: string;
          provider?: string;
          event_id: string;
          event_type: string;
          signature_verified: boolean;
          payload: Json;
          status?: WebhookEventStatus;
          error_message?: string | null;
          received_at?: string;
          processed_at?: string | null;
        };
        Update: {
          status?: WebhookEventStatus;
          error_message?: string | null;
          processed_at?: string | null;
        };
        Relationships: [];
      };
      invoice_sequences: {
        Row: {
          restaurant_id: string;
          financial_year: string;
          last_number: number;
        };
        Insert: {
          restaurant_id: string;
          financial_year: string;
          last_number?: number;
        };
        Update: {
          last_number?: number;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      current_staff_restaurant_id: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      current_staff_role: {
        Args: Record<string, never>;
        Returns: StaffRole | null;
      };
      confirm_table_session: {
        Args: { p_session_id: string };
        Returns: Json;
      };
      reject_pending_session: {
        Args: { p_session_id: string; p_reason: string };
        Returns: Json;
      };
      cancel_order: {
        Args: { p_order_id: string; p_reason: string };
        Returns: Json;
      };
      advance_order_status: {
        Args: { p_order_id: string; p_target_status: string };
        Returns: Json;
      };
      start_table_settlement: {
        Args: { p_session_id: string };
        Returns: Json;
      };
      reopen_table_session: {
        Args: { p_session_id: string; p_reason?: string | null };
        Returns: Json;
      };
      fail_payment_attempt: {
        Args: { p_payment_id: string; p_reason?: string | null };
        Returns: Json;
      };
      record_cash_payment: {
        Args: { p_session_id: string };
        Returns: Json;
      };
      place_customer_order: {
        Args: {
          p_qr_token: string;
          p_idempotency_key: string;
          p_customer_note: string;
          p_items: Json;
        };
        Returns: Json;
      };
      complete_razorpay_payment: {
        Args: {
          p_razorpay_order_id: string;
          p_razorpay_payment_id: string;
          p_amount_paise: number;
          p_currency: string;
          p_paid_at?: string | null;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
