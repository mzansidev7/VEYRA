export type DailyFiveReplacementSummary = {
  requestId: string;
  effectiveTier: "free" | "plus" | "premium" | "elite";
  dailyAllowance: number;
  used: number;
  remaining: number;
  replacementRecommendationId: string;
  usagePeriod: string;
  idempotentReplay: boolean;
  legacyRecovered: boolean;
  feedStatus: "available" | "unavailable";
  recoveryRequired: boolean;
};

export function normalizeDailyFiveReplacementSummary(
  value: unknown,
  requestId: string,
): DailyFiveReplacementSummary {
  if (
    !isRecord(value) ||
    value.success !== true ||
    typeof value.request_id !== "string" ||
    value.request_id.toLowerCase() !== requestId.toLowerCase() ||
    !isUuid(value.replacement_recommendation_id) ||
    !isTier(value.effective_tier) ||
    !isNonNegativeInteger(value.daily_allowance) ||
    !isNonNegativeInteger(value.used) ||
    !isNonNegativeInteger(value.remaining) ||
    value.remaining !== Math.max(0, value.daily_allowance - value.used) ||
    !isDateKey(value.usage_period) ||
    typeof value.idempotent_replay !== "boolean" ||
    typeof value.legacy_recovered !== "boolean" ||
    (value.feed_status !== "available" &&
      value.feed_status !== "unavailable") ||
    typeof value.recovery_required !== "boolean" ||
    value.recovery_required !== (value.feed_status === "unavailable")
  ) {
    throw new Error("The Daily 5 replacement response was invalid.");
  }

  return {
    requestId: value.request_id,
    effectiveTier: value.effective_tier,
    dailyAllowance: value.daily_allowance,
    used: value.used,
    remaining: value.remaining,
    replacementRecommendationId: value.replacement_recommendation_id,
    usagePeriod: value.usage_period,
    idempotentReplay: value.idempotent_replay,
    legacyRecovered: value.legacy_recovered,
    feedStatus: value.feed_status,
    recoveryRequired: value.recovery_required,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0;
}

function isTier(
  value: unknown,
): value is DailyFiveReplacementSummary["effectiveTier"] {
  return value === "free" ||
    value === "plus" ||
    value === "premium" ||
    value === "elite";
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(value);
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}
