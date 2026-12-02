import { isRecord } from "./paystack.ts";

export type PaystackSubscriptionStatus =
  | "active"
  | "non-renewing"
  | "attention"
  | "completed"
  | "cancelled";

export type PaystackSubscriptionDetails = {
  subscriptionCode: string;
  emailToken: string | null;
  customerCode: string | null;
  planCode: string | null;
  status: PaystackSubscriptionStatus | null;
  nextPaymentDate: string | null;
};

const SUBSCRIPTION_CODE_PATTERN = /^SUB_[A-Za-z0-9]+$/;
const CUSTOMER_CODE_PATTERN = /^CUS_[A-Za-z0-9]+$/;

export function parsePaystackSubscriptionDetails(
  value: unknown,
): PaystackSubscriptionDetails | null {
  if (!isRecord(value)) return null;

  const subscription = isRecord(value.subscription)
    ? value.subscription
    : value;
  const customer = isRecord(value.customer) ? value.customer : null;
  const plan = isRecord(value.plan)
    ? value.plan
    : isRecord(subscription.plan)
    ? subscription.plan
    : null;
  const subscriptionCode = subscription.subscription_code;
  const status = normalizePaystackSubscriptionStatus(subscription.status);

  if (
    typeof subscriptionCode !== "string" ||
    !SUBSCRIPTION_CODE_PATTERN.test(subscriptionCode)
  ) {
    return null;
  }

  return {
    subscriptionCode,
    emailToken: typeof subscription.email_token === "string"
      ? subscription.email_token
      : null,
    customerCode: typeof customer?.customer_code === "string" &&
        CUSTOMER_CODE_PATTERN.test(customer.customer_code)
      ? customer.customer_code
      : null,
    planCode: typeof plan?.plan_code === "string" &&
        /^PLN_[A-Za-z0-9]+$/.test(plan.plan_code)
      ? plan.plan_code
      : null,
    status,
    nextPaymentDate: typeof subscription.next_payment_date === "string" &&
        !Number.isNaN(Date.parse(subscription.next_payment_date))
      ? subscription.next_payment_date
      : null,
  };
}

export function normalizePaystackSubscriptionStatus(
  value: unknown,
): PaystackSubscriptionStatus | null {
  if (
    value === "active" ||
    value === "non-renewing" ||
    value === "attention" ||
    value === "cancelled"
  ) {
    return value;
  }
  return value === "complete" || value === "completed" ? "completed" : null;
}
