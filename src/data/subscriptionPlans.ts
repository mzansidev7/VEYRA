import { supabaseClient } from "../lib/supabaseClient";

export type SubscriptionPlan = {
  slug: string;
  name: string;
  tier: "free" | "plus" | "premium" | "elite";
  billingInterval: "free" | "monthly" | "annually";
  amountCents: number;
  description: string;
  sortOrder: number;
};

export type SubscriptionEntitlements = {
  planSlug: string;
  planName: string;
  tier: SubscriptionPlan["tier"];
  status:
    | "active"
    | "pending"
    | "past_due"
    | "cancelled"
    | "expired"
    | "incomplete";
  hasPaidAccess: boolean;
  billingInterval: SubscriptionPlan["billingInterval"];
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  cancelledAt: string | null;
};

export async function getSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  if (!supabaseClient) {
    throw new Error("Subscription plans are not configured.");
  }

  const { data, error } = await supabaseClient
    .from("plans")
    .select(
      "slug, name, tier, billing_interval, amount_cents, description, sort_order",
    )
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error) {
    throw new Error(`Could not load subscription plans: ${error.message}`);
  }
  if (!Array.isArray(data)) {
    throw new Error("The subscription plans response was invalid.");
  }

  return data.map((value) => {
    if (
      !isRecord(value) ||
      typeof value.slug !== "string" ||
      typeof value.name !== "string" ||
      !isPlanTier(value.tier) ||
      !isBillingInterval(value.billing_interval) ||
      typeof value.amount_cents !== "number" ||
      !Number.isInteger(value.amount_cents) ||
      value.amount_cents < 0 ||
      typeof value.description !== "string" ||
      typeof value.sort_order !== "number" ||
      !Number.isInteger(value.sort_order)
    ) {
      throw new Error("A subscription plan response was invalid.");
    }

    return {
      slug: value.slug,
      name: value.name,
      tier: value.tier,
      billingInterval: value.billing_interval,
      amountCents: value.amount_cents,
      description: value.description,
      sortOrder: value.sort_order,
    };
  });
}

export async function getMySubscriptionEntitlements(): Promise<SubscriptionEntitlements> {
  if (!supabaseClient) {
    throw new Error("Subscription membership is not configured.");
  }

  const { data, error } = await supabaseClient.rpc(
    "get_my_subscription_entitlements",
  );
  if (error) {
    throw new Error(`Could not load subscription membership: ${error.message}`);
  }
  if (!isRecord(data)) {
    throw new Error("The subscription membership response was invalid.");
  }

  const value = data;
  if (
    typeof value.planSlug !== "string" ||
    typeof value.planName !== "string" ||
    !isPlanTier(value.tier) ||
    !isSubscriptionStatus(value.status) ||
    typeof value.hasPaidAccess !== "boolean" ||
    !isBillingInterval(value.billingInterval) ||
    !isNullableDate(value.currentPeriodStart) ||
    !isNullableDate(value.currentPeriodEnd) ||
    typeof value.cancelAtPeriodEnd !== "boolean" ||
    !isNullableDate(value.cancelledAt)
  ) {
    throw new Error("The subscription membership response was invalid.");
  }

  return {
    planSlug: value.planSlug,
    planName: value.planName,
    tier: value.tier,
    status: value.status,
    hasPaidAccess: value.hasPaidAccess,
    billingInterval: value.billingInterval,
    currentPeriodStart: value.currentPeriodStart,
    currentPeriodEnd: value.currentPeriodEnd,
    cancelAtPeriodEnd: value.cancelAtPeriodEnd,
    cancelledAt: value.cancelledAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableDate(value: unknown): value is string | null {
  return value === null ||
    (typeof value === "string" && !Number.isNaN(Date.parse(value)));
}

function isPlanTier(
  value: unknown,
): value is SubscriptionPlan["tier"] {
  return (
    value === "free" ||
    value === "plus" ||
    value === "premium" ||
    value === "elite"
  );
}

function isSubscriptionStatus(
  value: unknown,
): value is SubscriptionEntitlements["status"] {
  return (
    value === "active" ||
    value === "pending" ||
    value === "past_due" ||
    value === "cancelled" ||
    value === "expired" ||
    value === "incomplete"
  );
}

function isBillingInterval(
  value: unknown,
): value is SubscriptionPlan["billingInterval"] {
  return value === "free" || value === "monthly" || value === "annually";
}
