import type { SubscriptionEntitlements } from "./subscriptionPlans";

type EntitlementAccessSource = Pick<
  SubscriptionEntitlements,
  "entitlements" | "usage"
> | null;

export function hasEntitlementFeature(
  source: EntitlementAccessSource,
  featureKey: string,
): boolean {
  const rule = source?.entitlements?.[featureKey];
  return rule?.status === "approved" &&
    rule.type === "boolean" &&
    rule.value === true;
}

export function getEntitlementLimit(
  source: EntitlementAccessSource,
  limitKey: string,
): number | null {
  const rule = source?.entitlements?.[limitKey];
  if (
    rule?.status !== "approved" ||
    !["limit", "limit_bonus", "retention"].includes(rule.type) ||
    typeof rule.value !== "number" ||
    !Number.isFinite(rule.value) ||
    rule.value < 0
  ) {
    return null;
  }
  return rule.value;
}

export function canUseEntitlement(
  source: EntitlementAccessSource,
  featureKey: string,
): boolean {
  const rule = source?.entitlements?.[featureKey];
  if (!rule || rule.status !== "approved") return false;
  if (rule.type === "boolean") return rule.value === true;

  if (
    ["limit", "limit_bonus", "retention"].includes(rule.type) &&
    typeof rule.value === "number"
  ) {
    if (rule.value <= 0) return false;
    const usage = source?.usage?.[featureKey];
    return !usage || usage.limit === null || usage.used < usage.limit;
  }

  return rule.value !== null;
}

