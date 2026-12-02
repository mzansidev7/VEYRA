import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizePaystackSubscriptionStatus,
  parsePaystackSubscriptionDetails,
} from "./subscription.ts";

test("parses a subscription event and its server-side identifiers", () => {
  assert.deepEqual(
    parsePaystackSubscriptionDetails({
      subscription_code: "SUB_test123",
      email_token: "token123",
      status: "non-renewing",
      next_payment_date: null,
      customer: { customer_code: "CUS_test123" },
      plan: { plan_code: "PLN_test123" },
    }),
    {
      subscriptionCode: "SUB_test123",
      emailToken: "token123",
      customerCode: "CUS_test123",
      planCode: "PLN_test123",
      status: "non-renewing",
      nextPaymentDate: null,
    },
  );
});

test("parses invoice events with a nested subscription object", () => {
  assert.deepEqual(
    parsePaystackSubscriptionDetails({
      subscription: {
        subscription_code: "SUB_test123",
        status: "active",
        next_payment_date: "2027-01-01T00:00:00.000Z",
      },
      customer: { customer_code: "CUS_test123" },
    }),
    {
      subscriptionCode: "SUB_test123",
      emailToken: null,
      customerCode: "CUS_test123",
      planCode: null,
      status: "active",
      nextPaymentDate: "2027-01-01T00:00:00.000Z",
    },
  );
});

test("normalizes the provider's completed subscription status", () => {
  assert.equal(normalizePaystackSubscriptionStatus("complete"), "completed");
  assert.equal(normalizePaystackSubscriptionStatus("completed"), "completed");
  assert.equal(normalizePaystackSubscriptionStatus("unknown"), null);
});

test("rejects malformed subscription identifiers and retains unknown statuses", () => {
  assert.equal(
    parsePaystackSubscriptionDetails({
      subscription_code: "not-a-subscription",
      status: "active",
    }),
    null,
  );
  assert.deepEqual(
    parsePaystackSubscriptionDetails({
      subscription_code: "SUB_test123",
      status: "unknown",
    }),
    {
      subscriptionCode: "SUB_test123",
      emailToken: null,
      customerCode: null,
      planCode: null,
      status: null,
      nextPaymentDate: null,
    },
  );
});
