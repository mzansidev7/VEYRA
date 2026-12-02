import * as Crypto from "expo-crypto";
import { supabaseClient } from "../lib/supabaseClient";

export type SubscriptionCheckoutStatus =
  | "pending"
  | "succeeded"
  | "failed"
  | "cancelled";

export type SubscriptionCheckout = {
  reference: string;
  status: SubscriptionCheckoutStatus;
  checkoutUrl: string | null;
  planName: string | null;
  requiresReview: boolean;
};

const REFERENCE_PATTERN = /^veyra_[0-9a-f]{32}$/i;
const CHECKOUT_URL_PATTERN = /^https:\/\/checkout\.paystack\.com\//;

export async function initializeSubscriptionCheckout(
  planSlug: string,
): Promise<SubscriptionCheckout> {
  if (!supabaseClient) {
    throw new Error("Subscription checkout is not configured.");
  }
  const { data, error } = await supabaseClient.functions.invoke(
    "paystack-checkout",
    {
      body: {
        action: "initialize",
        planSlug,
        idempotencyKey: Crypto.randomUUID(),
      },
    },
  );
  if (error) {
    throw new Error(`Checkout could not be started: ${error.message}`);
  }
  return parseCheckout(data);
}

export async function getSubscriptionCheckoutStatus(
  reference: string,
): Promise<SubscriptionCheckout> {
  if (!supabaseClient) {
    throw new Error("Subscription checkout is not configured.");
  }
  if (!REFERENCE_PATTERN.test(reference)) {
    throw new Error("The checkout reference is invalid.");
  }
  const { data, error } = await supabaseClient.functions.invoke(
    "paystack-checkout",
    { body: { action: "status", reference } },
  );
  if (error) {
    throw new Error(`Payment status could not be checked: ${error.message}`);
  }
  return parseCheckout(data);
}

export async function scheduleSubscriptionCancellation(): Promise<string> {
  if (!supabaseClient) {
    throw new Error("Subscription cancellation is not configured.");
  }
  const { data, error } = await supabaseClient.functions.invoke(
    "paystack-cancel-subscription",
    { body: {} },
  );
  if (error) {
    throw new Error(`Subscription renewal could not be cancelled: ${error.message}`);
  }
  if (
    !isRecord(data) ||
    data.status !== "scheduled" ||
    typeof data.currentPeriodEnd !== "string" ||
    Number.isNaN(Date.parse(data.currentPeriodEnd))
  ) {
    throw new Error("The subscription cancellation response was invalid.");
  }
  return data.currentPeriodEnd;
}

function parseCheckout(value: unknown): SubscriptionCheckout {
  if (
    !isRecord(value) ||
    typeof value.reference !== "string" ||
    !REFERENCE_PATTERN.test(value.reference) ||
    !isCheckoutStatus(value.status) ||
    !(
      value.planName === undefined ||
      value.planName === null ||
      typeof value.planName === "string"
    ) ||
    !(
      value.checkoutUrl === undefined ||
      value.checkoutUrl === null ||
      typeof value.checkoutUrl === "string" &&
        CHECKOUT_URL_PATTERN.test(value.checkoutUrl)
    ) ||
    (value.status !== "pending" && typeof value.checkoutUrl === "string") ||
    (value.requiresReview !== undefined &&
      typeof value.requiresReview !== "boolean")
  ) {
    throw new Error("The checkout response was invalid.");
  }
  return {
    reference: value.reference,
    status: value.status,
    checkoutUrl: typeof value.checkoutUrl === "string" ? value.checkoutUrl : null,
    planName: typeof value.planName === "string" ? value.planName : null,
    requiresReview: value.requiresReview === true,
  };
}

function isCheckoutStatus(value: unknown): value is SubscriptionCheckoutStatus {
  return value === "pending" ||
    value === "succeeded" ||
    value === "failed" ||
    value === "cancelled";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
