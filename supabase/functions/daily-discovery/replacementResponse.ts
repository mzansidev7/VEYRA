const entitlementOverrideKeys = [
  "tier",
  "effectiveTier",
  "effective_tier",
  "allowance",
  "dailyAllowance",
  "daily_allowance",
  "limit",
  "dailyLimit",
  "daily_limit",
  "subscriptionTier",
  "replacementCredits",
  "replacement_credits",
];

export function hasClientEntitlementOverride(
  body: Record<string, unknown>,
): boolean {
  return entitlementOverrideKeys.some((key) =>
    Object.prototype.hasOwnProperty.call(body, key)
  );
}

export function withDailyFiveReplacementFeed(
  snapshot: Record<string, unknown>,
  feed: unknown | null,
): Record<string, unknown> {
  if (snapshot.success !== true) {
    throw new Error("The replacement RPC response was invalid.");
  }
  return {
    ...snapshot,
    feed,
    feed_status: feed === null ? "unavailable" : "available",
    recovery_required: feed === null,
  };
}
