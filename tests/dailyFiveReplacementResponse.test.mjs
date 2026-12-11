import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeDailyFiveReplacementSummary,
} from "../src/data/dailyFiveReplacementResponse.ts";
import {
  hasClientEntitlementOverride,
  withDailyFiveReplacementFeed,
} from "../supabase/functions/daily-discovery/replacementResponse.ts";

const requestId = "80000000-0000-4000-8000-000000000001";
const replacementId = "90000000-0000-4000-8000-000000000001";

function snapshot(overrides = {}) {
  return {
    success: true,
    request_id: requestId,
    effective_tier: "elite",
    daily_allowance: 20,
    used: 20,
    remaining: 0,
    replacement_recommendation_id: replacementId,
    usage_period: "2026-12-08",
    idempotent_replay: false,
    legacy_recovered: false,
    ...overrides,
  };
}

test("validates authoritative Elite replacement credits and zero remaining", () => {
  const response = withDailyFiveReplacementFeed(snapshot(), null);
  const summary = normalizeDailyFiveReplacementSummary(response, requestId);

  assert.equal(summary.effectiveTier, "elite");
  assert.equal(summary.dailyAllowance, 20);
  assert.equal(summary.used, 20);
  assert.equal(summary.remaining, 0);
  assert.equal(summary.feedStatus, "unavailable");
  assert.equal(summary.recoveryRequired, true);
});

test("validates an Elite replay without losing its original allowance", () => {
  const response = withDailyFiveReplacementFeed(
    snapshot({ idempotent_replay: true, used: 19, remaining: 1 }),
    { recommendations: [] },
  );
  const summary = normalizeDailyFiveReplacementSummary(response, requestId);

  assert.equal(summary.idempotentReplay, true);
  assert.equal(summary.effectiveTier, "elite");
  assert.equal(summary.dailyAllowance, 20);
  assert.equal(summary.used, 19);
  assert.equal(summary.remaining, 1);
  assert.equal(summary.feedStatus, "available");
});

test("rejects mismatched request IDs and inconsistent remaining credits", () => {
  assert.throws(
    () => normalizeDailyFiveReplacementSummary(
      snapshot({ request_id: "80000000-0000-4000-8000-000000000002" }),
      requestId,
    ),
    /response was invalid/,
  );
  assert.throws(
    () => normalizeDailyFiveReplacementSummary(
      snapshot({ remaining: 1 }),
      requestId,
    ),
    /response was invalid/,
  );
});

test("rejects client-supplied tier or allowance overrides", () => {
  const validRequest = { recommendationId: replacementId, requestId };
  assert.equal(hasClientEntitlementOverride(validRequest), false);
  for (const override of [
    { tier: "elite" },
    { dailyAllowance: 1000 },
    { replacement_credits: 1000 },
    { daily_limit: 1000 },
  ]) {
    assert.equal(
      hasClientEntitlementOverride({ ...validRequest, ...override }),
      true,
    );
  }
  assert.equal(
    hasClientEntitlementOverride({
      recommendationId: replacementId,
      requestId,
      effective_tier: "elite",
    }),
    true,
  );
});

test("post-commit feed failure preserves the committed replacement response", () => {
  const response = withDailyFiveReplacementFeed(snapshot(), null);

  assert.equal(response.success, true);
  assert.equal(response.replacement_recommendation_id, replacementId);
  assert.equal(response.daily_allowance, 20);
  assert.equal(response.used, 20);
  assert.equal(response.remaining, 0);
  assert.equal(response.feed, null);
  assert.equal(response.recovery_required, true);
});
