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
  effectiveTier: SubscriptionPlan["tier"] | null;
  source: "free" | "paystack" | "redeem_code";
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
  entitlementConfigVersion: number | null;
  entitlements: Record<string, EntitlementRule> | null;
  legacyRules: Record<string, LegacyEntitlementRule> | null;
  usage: Record<string, EntitlementUsage> | null;
};

export type EntitlementRule = {
  status: "approved" | "pending" | "not_included" | "existing";
  type: string;
  value: boolean | number | string | null;
  [key: string]: unknown;
};

export type LegacyEntitlementRule = {
  status: EntitlementRule["status"];
  type: string;
  value?: EntitlementRule["value"];
  limit?: number;
  [key: string]: unknown;
};

export type EntitlementUsage = {
  status: string;
  used: number;
  limit: number | null;
  period: string;
  reset_timezone: string;
  reset_at: string;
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
    !isSubscriptionSource(value.source) ||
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

  const entitlementMetadata = normalizeEntitlementMetadata(value);

  return {
    planSlug: value.planSlug,
    planName: value.planName,
    tier: value.tier,
    effectiveTier: entitlementMetadata?.effectiveTier ?? null,
    source: value.source,
    status: value.status,
    hasPaidAccess: value.hasPaidAccess,
    billingInterval: value.billingInterval,
    currentPeriodStart: value.currentPeriodStart,
    currentPeriodEnd: value.currentPeriodEnd,
    cancelAtPeriodEnd: value.cancelAtPeriodEnd,
    cancelledAt: value.cancelledAt,
    entitlementConfigVersion: entitlementMetadata?.version ?? null,
    entitlements: entitlementMetadata?.entitlements ?? null,
    legacyRules: entitlementMetadata?.legacyRules ?? null,
    usage: entitlementMetadata?.usage ?? null,
  };
}

function normalizeEntitlementMetadata(value: Record<string, unknown>): {
  effectiveTier: SubscriptionPlan["tier"] | null;
  version: number | null;
  entitlements: Record<string, EntitlementRule> | null;
  legacyRules: Record<string, LegacyEntitlementRule> | null;
  usage: Record<string, EntitlementUsage> | null;
} | null {
  const entitlementFields = [
    "effectiveTier",
    "entitlementConfigVersion",
    "entitlements",
    "legacyRules",
    "usage",
  ] as const;
  const hasEntitlementMetadata = entitlementFields.some((key) =>
    Object.prototype.hasOwnProperty.call(value, key)
  );
  if (!hasEntitlementMetadata) return null;

  const effectiveTier = value.effectiveTier;
  if (
    effectiveTier !== undefined &&
    effectiveTier !== null &&
    !isPlanTier(effectiveTier)
  ) {
    throw new Error("The subscription entitlement configuration was invalid.");
  }
  const version = value.entitlementConfigVersion;
  if (
    version !== undefined &&
    version !== null &&
    (typeof version !== "number" ||
      !Number.isInteger(version) ||
      version < 1)
  ) {
    throw new Error("The subscription entitlement configuration was invalid.");
  }

  const entitlements = normalizeOptionalEntitlementRuleMap(
    value.entitlements,
  );
  const legacyRules = normalizeOptionalLegacyRuleMap(value.legacyRules);
  const usage = normalizeOptionalEntitlementUsageMap(value.usage);

  return {
    effectiveTier: isPlanTier(effectiveTier) ? effectiveTier : null,
    version: typeof version === "number" ? version : null,
    entitlements,
    legacyRules,
    usage,
  };
}

function normalizeOptionalLegacyRuleMap(
  value: unknown,
): Record<string, LegacyEntitlementRule> | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value) || !isLegacyEntitlementRuleMap(value)) {
    throw new Error("The subscription entitlement configuration was invalid.");
  }
  return value;
}

function isLegacyEntitlementRuleMap(
  value: Record<string, unknown>,
): value is Record<string, LegacyEntitlementRule> {
  return Object.values(value).every((rule) =>
    isRecord(rule) &&
    (
      rule.status === "approved" ||
      rule.status === "pending" ||
      rule.status === "not_included" ||
      rule.status === "existing"
    ) &&
    typeof rule.type === "string" &&
    (
      isEntitlementRuleValue(rule.value) ||
      (
        typeof rule.limit === "number" &&
        Number.isInteger(rule.limit) &&
        rule.limit >= 0
      )
    )
  );
}

function isEntitlementRuleValue(
  value: unknown,
): value is EntitlementRule["value"] {
  return typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string" ||
    value === null;
}

function normalizeOptionalEntitlementRuleMap(
  value: unknown,
): Record<string, EntitlementRule> | null {
  if (value === undefined || value === null) return null;
  const normalized = normalizeEntitlementRuleMap(value);
  if (!normalized) {
    throw new Error("The subscription entitlement configuration was invalid.");
  }
  return normalized;
}

function normalizeOptionalEntitlementUsageMap(
  value: unknown,
): Record<string, EntitlementUsage> | null {
  if (value === undefined || value === null) return null;
  const normalized = normalizeEntitlementUsageMap(value);
  if (!normalized) {
    throw new Error("The subscription entitlement configuration was invalid.");
  }
  return normalized;
}

function isEntitlementRuleMap(
  value: unknown,
): value is Record<string, EntitlementRule> {
  return isRecord(value) && Object.values(value).every((rule) =>
    isRecord(rule) &&
    (
      rule.status === "approved" ||
      rule.status === "pending" ||
      rule.status === "not_included" ||
      rule.status === "existing"
    ) &&
    typeof rule.type === "string" &&
    (
      typeof rule.value === "boolean" ||
      typeof rule.value === "number" ||
      typeof rule.value === "string" ||
      rule.value === null
    )
  );
}

function normalizeEntitlementRuleMap(
  value: unknown,
): Record<string, EntitlementRule> | null {
  if (!isRecord(value) || !isEntitlementRuleMap(value)) return null;
  return value;
}

function isEntitlementUsageMap(
  value: unknown,
): value is Record<string, EntitlementUsage> {
  return isRecord(value) && Object.values(value).every((usage) =>
    isRecord(usage) &&
    typeof usage.status === "string" &&
    typeof usage.used === "number" &&
    Number.isInteger(usage.used) &&
    (usage.limit === null ||
      (typeof usage.limit === "number" &&
        Number.isInteger(usage.limit) &&
        usage.limit >= 0)) &&
    typeof usage.period === "string" &&
    typeof usage.reset_timezone === "string" &&
    typeof usage.reset_at === "string" &&
    !Number.isNaN(Date.parse(usage.reset_at))
  );
}

function normalizeEntitlementUsageMap(
  value: unknown,
): Record<string, EntitlementUsage> | null {
  if (!isRecord(value) || !isEntitlementUsageMap(value)) return null;
  return value;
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

function isSubscriptionSource(
  value: unknown,
): value is SubscriptionEntitlements["source"] {
  return value === "free" || value === "paystack" || value === "redeem_code";
}

function isBillingInterval(
  value: unknown,
): value is SubscriptionPlan["billingInterval"] {
  return value === "free" || value === "monthly" || value === "annually";
}
