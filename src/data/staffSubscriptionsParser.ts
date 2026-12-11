export type SubscriptionOverview = {
  generatedAt: string;
  totalSubscribers: number;
  activeByTier: Record<"free" | "plus" | "premium" | "elite", number>;
  activeMonthly: number;
  activeAnnual: number;
  payments: {
    succeeded: number;
    verifiedSucceeded: number;
    failed: number;
    pending: number;
    abandoned: number;
    refunded: number;
    partiallyRefunded: number;
  };
  revenue: {
    verifiedCollectedCents: number;
    currentMonthCents: number;
    monthlyPlanCollectedCents: number;
    annualPlanCollectedCents: number;
    netCollectedAvailable: boolean;
    refundsAvailable: boolean;
    mrrCents: number;
    arrCents: number;
  };
};

export type SubscriptionPlan = {
  id: string;
  slug: string;
  name: string;
  tier: string;
  billingInterval: string;
  amountCents: number;
  currency: string;
  paystackPlanCode: string | null;
  isActive: boolean;
};

export type SubscriberRow = {
  userId: string;
  displayName: string;
  planName: string;
  tier: string;
  status: string;
  billingInterval: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  source: string;
  cancelAtPeriodEnd: boolean;
  latestPayment: {
    amountCents: number;
    currency: string;
    completedAt: string | null;
  } | null;
};

export type PaymentRow = {
  id: string;
  userId: string;
  subscriptionId: string | null;
  planId: string | null;
  reference: string;
  amountCents: number;
  currency: string;
  status: string;
  provider: string;
  createdAt: string;
  completedAt: string | null;
  verified: boolean;
  investigation: {
    cancellationReason: string | null;
    verifiedBy: string | null;
    transactionType: string;
    requiresReview: boolean;
  };
  subscriberName: string;
  planName: string;
  tier: string | null;
  billingInterval: string | null;
};

export type SubscriptionPage<T> = {
  rows: T[];
  page: number;
  pageSize: number;
  total: number;
};

export type SubscriberDetail = {
  subscription: Record<string, unknown> & { displayName: string };
  payments: PaymentRow[];
  redeemedMemberships: Array<Record<string, unknown>>;
};

export type RevenueReport = SubscriptionOverview["revenue"] & {
  trend: Array<{ month: string; collectedCents: number }>;
};

export type BillingIssue = {
  id: string;
  type: string;
  userId: string;
  subscriberName: string;
  createdAt: string;
  status: string;
  reference?: string;
  amountCents?: number;
  currency?: string;
  periodEnd?: string | null;
  investigation?: PaymentRow["investigation"];
};

export type BillingIssuesPage = SubscriptionPage<BillingIssue> & {
  paymentVerificationFailures: number | null;
  paymentVerificationFailuresAvailable: boolean;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown, field: string): JsonRecord {
  if (!isRecord(value)) {
    throw new Error(`Subscription data is invalid: ${field}.`);
  }
  return value;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Subscription data is invalid: ${field}.`);
  }
  return value;
}

function nullableString(value: unknown, field: string): string | null {
  if (value === null) return null;
  return requiredString(value, field);
}

function requiredCount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Subscription data is invalid: ${field}.`);
  }
  return value;
}

function requiredBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Subscription data is invalid: ${field}.`);
  }
  return value;
}

function parseInvestigation(
  value: unknown,
  field: string,
): PaymentRow["investigation"] {
  const row = record(value, field);
  return {
    cancellationReason: nullableString(
      row.cancellationReason,
      `${field}.cancellationReason`,
    ),
    verifiedBy: nullableString(row.verifiedBy, `${field}.verifiedBy`),
    transactionType: requiredString(row.transactionType, `${field}.transactionType`),
    requiresReview: requiredBoolean(row.requiresReview, `${field}.requiresReview`),
  };
}

function parsePayment(
  value: unknown,
  field: string,
  includeSubscriber: boolean,
): PaymentRow {
  const row = record(value, field);
  return {
    id: requiredString(row.id, `${field}.id`),
    userId: requiredString(row.userId, `${field}.userId`),
    subscriptionId: nullableString(row.subscriptionId, `${field}.subscriptionId`),
    planId: nullableString(row.planId, `${field}.planId`),
    reference: requiredString(row.reference, `${field}.reference`),
    amountCents: requiredCount(row.amountCents, `${field}.amountCents`),
    currency: requiredString(row.currency, `${field}.currency`),
    status: requiredString(row.status, `${field}.status`),
    provider: requiredString(row.provider, `${field}.provider`),
    createdAt: requiredString(row.createdAt, `${field}.createdAt`),
    completedAt: nullableString(row.completedAt, `${field}.completedAt`),
    verified: requiredBoolean(row.verified, `${field}.verified`),
    investigation: parseInvestigation(row.investigation, `${field}.investigation`),
    subscriberName: includeSubscriber
      ? requiredString(row.subscriberName, `${field}.subscriberName`)
      : "",
    planName: includeSubscriber
      ? requiredString(row.planName, `${field}.planName`)
      : "",
    tier: includeSubscriber ? nullableString(row.tier, `${field}.tier`) : null,
    billingInterval: includeSubscriber
      ? nullableString(row.billingInterval, `${field}.billingInterval`)
      : null,
  };
}

function parseRevenueMetrics(
  value: unknown,
  field: string,
): SubscriptionOverview["revenue"] {
  const revenue = record(value, field);
  return {
    verifiedCollectedCents: requiredCount(
      revenue.verifiedCollectedCents,
      `${field}.verifiedCollectedCents`,
    ),
    currentMonthCents: requiredCount(
      revenue.currentMonthCents,
      `${field}.currentMonthCents`,
    ),
    monthlyPlanCollectedCents: requiredCount(
      revenue.monthlyPlanCollectedCents,
      `${field}.monthlyPlanCollectedCents`,
    ),
    annualPlanCollectedCents: requiredCount(
      revenue.annualPlanCollectedCents,
      `${field}.annualPlanCollectedCents`,
    ),
    netCollectedAvailable: requiredBoolean(
      revenue.netCollectedAvailable,
      `${field}.netCollectedAvailable`,
    ),
    refundsAvailable: requiredBoolean(
      revenue.refundsAvailable,
      `${field}.refundsAvailable`,
    ),
    mrrCents: requiredCount(revenue.mrrCents, `${field}.mrrCents`),
    arrCents: requiredCount(revenue.arrCents, `${field}.arrCents`),
  };
}

function parsePage<T>(
  value: unknown,
  field: string,
  parseRow: (row: unknown, index: number) => T,
): SubscriptionPage<T> {
  const page = record(value, field);
  if (!Array.isArray(page.rows)) {
    throw new Error(`Subscription data is invalid: ${field}.rows.`);
  }
  return {
    rows: page.rows.map((row, index) => parseRow(row, index)),
    page: requiredCount(page.page, `${field}.page`),
    pageSize: requiredCount(page.pageSize, `${field}.pageSize`),
    total: requiredCount(page.total, `${field}.total`),
  };
}

export function parseSubscriptionOverview(value: unknown): SubscriptionOverview {
  const row = record(value, "overview");
  const tiers = record(row.activeByTier, "activeByTier");
  const payments = record(row.payments, "payments");
  return {
    generatedAt: requiredString(row.generatedAt, "generatedAt"),
    totalSubscribers: requiredCount(row.totalSubscribers, "totalSubscribers"),
    activeByTier: {
      free: requiredCount(tiers.free, "activeByTier.free"),
      plus: requiredCount(tiers.plus, "activeByTier.plus"),
      premium: requiredCount(tiers.premium, "activeByTier.premium"),
      elite: requiredCount(tiers.elite, "activeByTier.elite"),
    },
    activeMonthly: requiredCount(row.activeMonthly, "activeMonthly"),
    activeAnnual: requiredCount(row.activeAnnual, "activeAnnual"),
    payments: {
      succeeded: requiredCount(payments.succeeded, "payments.succeeded"),
      verifiedSucceeded: requiredCount(
        payments.verifiedSucceeded,
        "payments.verifiedSucceeded",
      ),
      failed: requiredCount(payments.failed, "payments.failed"),
      pending: requiredCount(payments.pending, "payments.pending"),
      abandoned: requiredCount(payments.abandoned, "payments.abandoned"),
      refunded: requiredCount(payments.refunded, "payments.refunded"),
      partiallyRefunded: requiredCount(
        payments.partiallyRefunded,
        "payments.partiallyRefunded",
      ),
    },
    revenue: parseRevenueMetrics(row.revenue, "revenue"),
  };
}

export function parseSubscriptionPlans(value: unknown): SubscriptionPlan[] {
  if (!Array.isArray(value)) {
    throw new Error("Subscription plans returned an invalid response.");
  }
  return value.map((entry, index) => {
    const plan = record(entry, `plans[${index}]`);
    return {
      id: requiredString(plan.id, `plans[${index}].id`),
      slug: requiredString(plan.slug, `plans[${index}].slug`),
      name: requiredString(plan.name, `plans[${index}].name`),
      tier: requiredString(plan.tier, `plans[${index}].tier`),
      billingInterval: requiredString(
        plan.billing_interval,
        `plans[${index}].billing_interval`,
      ),
      amountCents: requiredCount(plan.amount_cents, `plans[${index}].amount_cents`),
      currency: requiredString(plan.currency, `plans[${index}].currency`),
      paystackPlanCode: nullableString(
        plan.paystack_plan_code,
        `plans[${index}].paystack_plan_code`,
      ),
      isActive: requiredBoolean(plan.is_active, `plans[${index}].is_active`),
    };
  });
}

export function parseSubscribers(
  value: unknown,
): SubscriptionPage<SubscriberRow> {
  return parsePage(value, "subscribers", (entry, index) => {
    const field = `subscribers.rows[${index}]`;
    const row = record(entry, field);
    const payment = row.latestPayment === null
      ? null
      : record(row.latestPayment, `${field}.latestPayment`);
    return {
      userId: requiredString(row.userId, `${field}.userId`),
      displayName: requiredString(row.displayName, `${field}.displayName`),
      planName: requiredString(row.planName, `${field}.planName`),
      tier: requiredString(row.tier, `${field}.tier`),
      status: requiredString(row.status, `${field}.status`),
      billingInterval: requiredString(row.billingInterval, `${field}.billingInterval`),
      currentPeriodStart: nullableString(
        row.currentPeriodStart,
        `${field}.currentPeriodStart`,
      ),
      currentPeriodEnd: nullableString(
        row.currentPeriodEnd,
        `${field}.currentPeriodEnd`,
      ),
      source: requiredString(row.source, `${field}.source`),
      cancelAtPeriodEnd: requiredBoolean(
        row.cancelAtPeriodEnd,
        `${field}.cancelAtPeriodEnd`,
      ),
      latestPayment: payment
        ? {
          amountCents: requiredCount(
            payment.amountCents,
            `${field}.latestPayment.amountCents`,
          ),
          currency: requiredString(payment.currency, `${field}.latestPayment.currency`),
          completedAt: nullableString(
            payment.completedAt,
            `${field}.latestPayment.completedAt`,
          ),
        }
        : null,
    };
  });
}

export function parseSubscriptionPayments(
  value: unknown,
): SubscriptionPage<PaymentRow> {
  return parsePage(value, "payments", (entry, index) =>
    parsePayment(entry, `payments.rows[${index}]`, true)
  );
}

export function parseSubscriberDetail(value: unknown): SubscriberDetail {
  const row = record(value, "subscriberDetail");
  if (!Array.isArray(row.payments) || !Array.isArray(row.redeemedMemberships)) {
    throw new Error("Subscriber details returned an invalid response.");
  }
  const subscription = record(row.subscription, "subscriberDetail.subscription");
  return {
    subscription: {
      ...subscription,
      displayName: requiredString(
        subscription.displayName,
        "subscriberDetail.subscription.displayName",
      ),
    },
    payments: row.payments.map((entry, index) =>
      parsePayment(entry, `subscriberDetail.payments[${index}]`, false)
    ),
    redeemedMemberships: row.redeemedMemberships.map((entry, index) =>
      record(entry, `subscriberDetail.redeemedMemberships[${index}]`)
    ),
  };
}

export function parseRevenueReport(value: unknown): RevenueReport {
  const row = record(value, "revenue");
  if (!Array.isArray(row.trend)) {
    throw new Error("Revenue trend returned an invalid response.");
  }
  return {
    ...parseRevenueMetrics(row, "revenue"),
    trend: row.trend.map((entry, index) => {
      const month = record(entry, `revenue.trend[${index}]`);
      return {
        month: requiredString(month.month, `revenue.trend[${index}].month`),
        collectedCents: requiredCount(
          month.collectedCents,
          `revenue.trend[${index}].collectedCents`,
        ),
      };
    }),
  };
}

export function parseBillingIssues(value: unknown): BillingIssuesPage {
  const row = record(value, "billingIssues");
  const page = parsePage(row, "billingIssues", (entry, index) => {
    const field = `billingIssues.rows[${index}]`;
    const issue = record(entry, field);
    const result: BillingIssue = {
      id: requiredString(issue.id, `${field}.id`),
      type: requiredString(issue.type, `${field}.type`),
      userId: requiredString(issue.userId, `${field}.userId`),
      subscriberName: requiredString(issue.subscriberName, `${field}.subscriberName`),
      createdAt: requiredString(issue.createdAt, `${field}.createdAt`),
      status: requiredString(issue.status, `${field}.status`),
    };
    if (typeof issue.reference === "string") result.reference = issue.reference;
    if (typeof issue.amountCents === "number") {
      result.amountCents = requiredCount(issue.amountCents, `${field}.amountCents`);
    }
    if (typeof issue.currency === "string") result.currency = issue.currency;
    if (issue.periodEnd === null || typeof issue.periodEnd === "string") {
      result.periodEnd = issue.periodEnd;
    }
    if (issue.investigation !== undefined && issue.investigation !== null) {
      result.investigation = parseInvestigation(
        issue.investigation,
        `${field}.investigation`,
      );
    }
    return result;
  });
  const verificationFailures = row.paymentVerificationFailures;
  if (
    verificationFailures !== null &&
    (typeof verificationFailures !== "number" ||
      !Number.isSafeInteger(verificationFailures) ||
      verificationFailures < 0)
  ) {
    throw new Error(
      "Subscription data is invalid: paymentVerificationFailures.",
    );
  }
  return {
    ...page,
    paymentVerificationFailures: verificationFailures,
    paymentVerificationFailuresAvailable: requiredBoolean(
      row.paymentVerificationFailuresAvailable,
      "paymentVerificationFailuresAvailable",
    ),
  };
}
