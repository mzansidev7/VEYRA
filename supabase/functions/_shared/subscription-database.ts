import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type Table<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

export type SubscriptionDatabase = {
  public: {
    Tables: {
      paystack_customers: Table<{
        user_id: string;
        customer_code: string;
        created_at: string;
        updated_at: string;
      }>;
      paystack_subscription_credentials: Table<{
        user_id: string;
        subscription_code: string;
        email_token: string;
        provider_status: string;
        created_at: string;
        updated_at: string;
      }>;
      payment_transactions: Table<{
        id: string;
        user_id: string;
        subscription_id: string | null;
        provider: string;
        provider_reference: string | null;
        amount_cents: number;
        currency: string;
        status: string;
        plan_id: string | null;
        idempotency_key: string | null;
        checkout_url: string | null;
        metadata: Json;
        completed_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      plans: Table<{
        id: string;
        slug: string;
        name: string;
        tier: string;
        billing_interval: string;
        amount_cents: number;
        currency: string;
        description: string;
        paystack_plan_code: string | null;
        is_active: boolean;
        sort_order: number;
        created_at: string;
        updated_at: string;
      }>;
      subscriptions: Table<{
        id: string;
        user_id: string;
        plan_id: string;
        status: string;
        current_period_start: string | null;
        current_period_end: string | null;
        cancel_at_period_end: boolean;
        cancelled_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
    };
    Views: { [_ in never]: never };
    Functions: {
      apply_paystack_subscription_event: {
        Args: {
          p_subscription_code: string;
          p_event_type: string;
          p_provider_status: string;
          p_event_at: string | null;
        };
        Returns: Json;
      };
      complete_paystack_checkout: {
        Args: {
          p_reference: string;
          p_amount_cents: number;
          p_currency: string;
          p_paid_at: string;
        };
        Returns: Json;
      };
      complete_paystack_recurring_payment: {
        Args: {
          p_reference: string;
          p_amount_cents: number;
          p_currency: string;
          p_paid_at: string;
          p_next_payment_date: string;
          p_subscription_code: string;
          p_customer_code: string;
          p_plan_code: string;
        };
        Returns: Json;
      };
      fail_paystack_checkout: {
        Args: { p_reference: string };
        Returns: boolean;
      };
      record_paystack_subscription_credentials: {
        Args: {
          p_customer_code: string;
          p_subscription_code: string;
          p_email_token: string;
          p_plan_code: string;
          p_provider_status: string;
        };
        Returns: Json;
      };
      request_paystack_subscription_cancellation: {
        Args: { p_user_id: string; p_subscription_code: string };
        Returns: Json;
      };
      reserve_paystack_checkout: {
        Args: {
          p_user_id: string;
          p_plan_slug: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      save_paystack_checkout_url: {
        Args: { p_reference: string; p_checkout_url: string };
        Returns: boolean;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

export type SubscriptionClient = SupabaseClient<SubscriptionDatabase>;
