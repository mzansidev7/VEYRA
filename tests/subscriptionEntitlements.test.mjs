import assert from "node:assert/strict";
import test from "node:test";
import {
  canUseEntitlement,
  getEntitlementLimit,
  hasEntitlementFeature,
} from "../src/data/entitlementAccess.ts";

function entitlement(rules, usage = {}) {
  return { entitlements: rules, usage };
}

test("configured incoming Likes access is evaluated per entitlement, not tier", () => {
  const free = entitlement({
    "likes.incoming": {
      status: "approved",
      type: "boolean",
      value: false,
    },
  });
  const plus = entitlement({
    "likes.incoming": {
      status: "approved",
      type: "boolean",
      value: true,
    },
  });
  const premium = entitlement(plus.entitlements);
  const elite = entitlement(plus.entitlements);

  assert.equal(hasEntitlementFeature(free, "likes.incoming"), false);
  for (const membership of [plus, premium, elite]) {
    assert.equal(hasEntitlementFeature(membership, "likes.incoming"), true);
  }
});

test("monthly and annual memberships with the same server rules behave identically", () => {
  const configuredRules = {
    "likes.incoming": {
      status: "approved",
      type: "boolean",
      value: true,
    },
  };
  const monthly = entitlement(configuredRules);
  const annual = entitlement(configuredRules);

  assert.equal(
    hasEntitlementFeature(monthly, "likes.incoming"),
    hasEntitlementFeature(annual, "likes.incoming"),
  );
});

test("pending and unconfigured entitlements fail closed", () => {
  const membership = entitlement({
    "likes.incoming": {
      status: "pending",
      type: "boolean",
      value: true,
    },
    "video.daily_opportunities": {
      status: "pending",
      type: "limit",
      value: null,
    },
  });

  assert.equal(hasEntitlementFeature(membership, "likes.incoming"), false);
  assert.equal(canUseEntitlement(membership, "video.daily_opportunities"), false);
  assert.equal(
    getEntitlementLimit(membership, "video.daily_opportunities"),
    null,
  );
});

test("configured limits account for usage without inventing pending values", () => {
  const membership = entitlement(
    {
      "likes.daily_bonus": {
        status: "approved",
        type: "limit_bonus",
        value: 5,
      },
      "profile.visitor_history_days": {
        status: "approved",
        type: "retention",
        value: 90,
      },
      "daily_five.refreshes": {
        status: "approved",
        type: "limit",
        value: 10,
      },
    },
    {
      "daily_five.refreshes": {
        status: "active",
        used: 10,
        limit: 10,
        period: "day",
        reset_timezone: "Africa/Johannesburg",
        reset_at: "2026-12-04T00:00:00.000Z",
      },
    },
  );

  assert.equal(getEntitlementLimit(membership, "likes.daily_bonus"), 5);
  assert.equal(
    getEntitlementLimit(membership, "profile.visitor_history_days"),
    90,
  );
  assert.equal(canUseEntitlement(membership, "daily_five.refreshes"), false);
});
