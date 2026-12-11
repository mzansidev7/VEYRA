import assert from "node:assert/strict";
import test from "node:test";
import {
  parseBillingIssues,
  parseRevenueReport,
  parseSubscribers,
  parseSubscriptionOverview,
  parseSubscriptionPlans,
} from "../src/data/staffSubscriptionsParser.ts";

const overview = {
  generatedAt: "2026-12-10T10:00:00.000Z",
  totalSubscribers: 15,
  activeByTier: { free: 8, plus: 2, premium: 3, elite: 1 },
  activeMonthly: 4,
  activeAnnual: 2,
  payments: {
    succeeded: 9,
    verifiedSucceeded: 8,
    failed: 1,
    pending: 2,
    abandoned: 3,
    refunded: 0,
    partiallyRefunded: 0,
  },
  revenue: {
    verifiedCollectedCents: 50000,
    currentMonthCents: 10000,
    monthlyPlanCollectedCents: 20000,
    annualPlanCollectedCents: 30000,
    netCollectedAvailable: false,
    refundsAvailable: false,
    mrrCents: 5000,
    arrCents: 60000,
  },
};

test("parses subscription overview and preserves revenue availability flags", () => {
  const result = parseSubscriptionOverview(overview);
  assert.equal(result.activeByTier.premium, 3);
  assert.equal(result.payments.verifiedSucceeded, 8);
  assert.equal(result.revenue.netCollectedAvailable, false);
  assert.equal(result.revenue.arrCents, 60000);
});

test("rejects malformed or negative subscription aggregates", () => {
  assert.throws(
    () => parseSubscriptionOverview({
      ...overview,
      payments: { ...overview.payments, failed: -1 },
    }),
    /payments\.failed/,
  );
  assert.throws(
    () => parseSubscriptionOverview({
      ...overview,
      revenue: { ...overview.revenue, mrrCents: "unknown" },
    }),
    /revenue\.mrrCents/,
  );
});

test("parses plans and subscriber pages using the existing backend response shape", () => {
  const plans = parseSubscriptionPlans([{
    id: "plan-1",
    slug: "premium-monthly",
    name: "Premium",
    tier: "premium",
    billing_interval: "monthly",
    amount_cents: 12900,
    currency: "ZAR",
    paystack_plan_code: "PLN_test",
    is_active: true,
  }]);
  assert.equal(plans[0].billingInterval, "monthly");
  assert.equal(plans[0].amountCents, 12900);

  const subscribers = parseSubscribers({
    rows: [{
      userId: "member-1",
      displayName: "Member One",
      planName: "Premium",
      tier: "premium",
      status: "active",
      billingInterval: "monthly",
      currentPeriodStart: "2026-12-01T00:00:00Z",
      currentPeriodEnd: "2027-01-01T00:00:00Z",
      source: "paystack",
      cancelAtPeriodEnd: false,
      latestPayment: {
        amountCents: 12900,
        currency: "ZAR",
        completedAt: "2026-12-01T00:00:00Z",
      },
    }],
    page: 0,
    pageSize: 20,
    total: 1,
  });
  assert.equal(subscribers.rows[0].displayName, "Member One");
  assert.equal(subscribers.rows[0].latestPayment?.amountCents, 12900);
});

test("parses billing issue pages and monthly revenue trends", () => {
  const issues = parseBillingIssues({
    rows: [{
      id: "sub-1",
      type: "expired_subscription",
      userId: "member-1",
      subscriberName: "Member One",
      createdAt: "2026-11-30T00:00:00Z",
      status: "expired",
      periodEnd: "2026-11-29T00:00:00Z",
    }],
    page: 0,
    pageSize: 20,
    total: 1,
    paymentVerificationFailures: null,
    paymentVerificationFailuresAvailable: false,
  });
  assert.equal(issues.rows[0].type, "expired_subscription");
  assert.equal(issues.paymentVerificationFailuresAvailable, false);

  const report = parseRevenueReport({
    ...overview.revenue,
    trend: [{ month: "2026-12", collectedCents: 10000 }],
  });
  assert.equal(report.trend[0].collectedCents, 10000);
});
