import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  calculateRevenueMetrics,
  hasVerificationMarker,
  isVerifiedCollection,
  isVerifiedPayment,
} from "./revenueMetrics.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PAGE_SIZE = 1000;
const MAX_ROWS = 50000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type JsonRecord = Record<string, unknown>;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Authentication is required." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Subscription management is not configured." }, 500);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user: staffUser },
    error: authError,
  } = await authClient.auth.getUser();
  if (authError || !staffUser) {
    return jsonResponse({ error: "Your session is invalid or expired." }, 401);
  }

  const body = await readRequestBody(request);
  if (!body || typeof body.action !== "string") {
    return jsonResponse({ error: "Choose a valid subscription view." }, 400);
  }

  const { data: permitted, error: permissionError } = await authClient.rpc(
    "staff_has_permission",
    { p_permission: "subscriptions.view" },
  );
  if (permissionError) {
    console.error("Could not verify subscription viewing permission.", permissionError);
    return jsonResponse({ error: "Staff permission could not be verified." }, 500);
  }
  if (permitted !== true) {
    return jsonResponse({ error: "subscriptions.view permission is required." }, 403);
  }

  const allowedActions = new Set([
    "overview",
    "plans",
    "subscribers",
    "subscriber-detail",
    "payments",
    "revenue",
    "billing-issues",
  ]);
  if (!allowedActions.has(body.action)) {
    return jsonResponse({ error: "Choose a valid subscription view." }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const auditDetails: JsonRecord = { view: body.action };
    if (
      body.action === "subscriber-detail" &&
      typeof body.userId === "string" &&
      UUID_PATTERN.test(body.userId)
    ) {
      auditDetails.target_user_id = body.userId;
    }
    const { error: auditError } = await adminClient
      .from("staff_audit_logs")
      .insert({
        actor_user_id: staffUser.id,
        target_user_id: body.action === "subscriber-detail" &&
            typeof body.userId === "string" && UUID_PATTERN.test(body.userId)
          ? body.userId
          : null,
        action: "subscription.workspace.viewed",
        details: auditDetails,
      });
    if (auditError) {
      console.error("Could not audit subscription workspace access.", auditError);
      return jsonResponse({ error: "Billing access could not be audited." }, 500);
    }

    switch (body.action) {
      case "overview":
        return jsonResponse(await getOverview(adminClient), 200);
      case "plans":
        return jsonResponse(await getPlans(adminClient), 200);
      case "subscribers":
        return jsonResponse(await getSubscribers(adminClient, body), 200);
      case "subscriber-detail":
        return await getSubscriberDetail(adminClient, body.userId);
      case "payments":
        return jsonResponse(await getPayments(adminClient, body), 200);
      case "revenue":
        return jsonResponse(await getRevenue(adminClient), 200);
      case "billing-issues":
        return jsonResponse(await getBillingIssues(adminClient, body), 200);
      default:
        return jsonResponse({ error: "Choose a valid subscription view." }, 400);
    }
  } catch (error) {
    console.error("Subscription workspace request failed.", error);
    return jsonResponse({
      error: "Subscription data could not be loaded.",
    }, 500);
  }
});

async function getOverview(client: ReturnType<typeof createClient>) {
  const [subscriptions, transactions, plans] = await Promise.all([
    getSubscriptions(client),
    getTransactions(client),
    getPlans(client),
  ]);
  return buildOverview(subscriptions, transactions, plans);
}

function buildOverview(
  subscriptions: SubscriptionRow[],
  transactions: TransactionRow[],
  plans: PlanRow[],
) {
  const now = Date.now();
  const active = subscriptions.filter((row) => isCurrentSubscription(row, now));
  const paidRecurring = active.filter((row) =>
    row.source === "paystack" &&
    row.status === "active" &&
    row.cancel_at_period_end !== true &&
    row.plan.tier !== "free"
  );
  const currentMonthStart = getCurrentJohannesburgMonthStart();
  const revenue = calculateRevenueMetrics(
    transactions,
    plans,
    currentMonthStart,
    now,
  );
  const recurringMonthlyRevenueCents = paidRecurring.reduce(
    (sum, row) =>
      sum + (row.plan.billing_interval === "annually"
        ? row.plan.amount_cents / 12
        : row.plan.billing_interval === "monthly"
          ? row.plan.amount_cents
          : 0),
    0,
  );

  return {
    generatedAt: new Date().toISOString(),
    totalSubscribers: subscriptions.length,
    activeByTier: {
      free: active.filter((row) => row.plan.tier === "free").length,
      plus: active.filter((row) => row.plan.tier === "plus").length,
      premium: active.filter((row) => row.plan.tier === "premium").length,
      elite: active.filter((row) => row.plan.tier === "elite").length,
    },
    activeMonthly: active.filter((row) =>
      row.plan.billing_interval === "monthly"
    ).length,
    activeAnnual: active.filter((row) =>
      row.plan.billing_interval === "annually"
    ).length,
    payments: {
      succeeded: transactions.filter((row) => row.status === "succeeded").length,
      verifiedSucceeded: revenue.verifiedSucceeded,
      failed: transactions.filter((row) => row.status === "failed").length,
      pending: transactions.filter((row) => row.status === "pending").length,
      abandoned: transactions.filter(isAbandoned).length,
      refunded: transactions.filter((row) => row.status === "refunded").length,
      partiallyRefunded: transactions.filter((row) =>
        row.status === "partially_refunded"
      ).length,
    },
    revenue: {
      verifiedCollectedCents: revenue.verifiedCollectedCents,
      currentMonthCents: revenue.currentMonthCents,
      monthlyPlanCollectedCents: revenue.monthlyPlanCollectedCents,
      annualPlanCollectedCents: revenue.annualPlanCollectedCents,
      netCollectedAvailable: revenue.netCollectedAvailable,
      refundsAvailable: revenue.refundsAvailable,
      mrrCents: Math.round(recurringMonthlyRevenueCents),
      arrCents: Math.round(recurringMonthlyRevenueCents * 12),
    },
  };
}

async function getPlans(client: ReturnType<typeof createClient>) {
  const { data, error } = await client
    .from("plans")
    .select(
      "id, slug, name, tier, billing_interval, amount_cents, currency, paystack_plan_code, is_active, sort_order",
    )
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`Plans could not be loaded: ${error.message}`);
  return data ?? [];
}

async function getSubscribers(
  client: ReturnType<typeof createClient>,
  body: JsonRecord,
) {
  const subscriptions = await getSubscriptions(client);
  const transactions = await getTransactions(client);
  const userIds = [...new Set(subscriptions.map((row) => row.user_id))];
  const profiles = await getProfiles(client, userIds);
  const profileById = new Map(
    profiles.map((profile) => [profile.user_id, profile.nickname]),
  );
  const latestPaymentById = new Map<string, TransactionRow>();
  for (const transaction of transactions
    .filter(isVerifiedPayment)
    .sort((a, b) => dateValue(b.completed_at) - dateValue(a.completed_at))) {
    if (!latestPaymentById.has(transaction.user_id)) {
      latestPaymentById.set(transaction.user_id, transaction);
    }
  }

  const search = readString(body.search).trim().toLowerCase();
  const tier = readString(body.tier);
  const billingInterval = readString(body.billingInterval);
  const status = readString(body.status);
  const rows = subscriptions
    .map((subscription) => {
      const latestPayment = latestPaymentById.get(subscription.user_id);
      return {
        userId: subscription.user_id,
        displayName: profileById.get(subscription.user_id) ?? "VEYRA member",
        planName: subscription.plan.name,
        tier: subscription.plan.tier,
        status: subscription.status,
        billingInterval: subscription.plan.billing_interval,
        currentPeriodStart: subscription.current_period_start,
        currentPeriodEnd: subscription.current_period_end,
        source: subscription.source,
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
        latestPayment: latestPayment
          ? {
            amountCents: latestPayment.amount_cents,
            currency: latestPayment.currency,
            completedAt: latestPayment.completed_at,
          }
          : null,
      };
    })
    .filter((row) => !tier || row.tier === tier)
    .filter((row) => !billingInterval || row.billingInterval === billingInterval)
    .filter((row) => !status || row.status === status)
    .filter((row) =>
      !search ||
      row.displayName.toLowerCase().includes(search) ||
      row.userId.toLowerCase().includes(search)
    )
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  return pageResult(rows, body);
}

async function getSubscriberDetail(
  client: ReturnType<typeof createClient>,
  rawUserId: unknown,
): Promise<Response> {
  if (typeof rawUserId !== "string" || !UUID_PATTERN.test(rawUserId)) {
    return jsonResponse({ error: "A valid subscriber ID is required." }, 400);
  }
  const { data: subscription, error: subscriptionError } = await client
    .from("subscriptions")
    .select(
      "id, user_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, cancelled_at, created_at, updated_at, source, plan:plans!subscriptions_plan_id_fkey(id, name, tier, billing_interval, amount_cents, currency)",
    )
    .eq("user_id", rawUserId)
    .maybeSingle();
  if (subscriptionError) {
    throw new Error(`Subscriber details could not be loaded: ${subscriptionError.message}`);
  }
  if (!subscription) return jsonResponse({ error: "Subscriber was not found." }, 404);

  const [profiles, transactionsResult, membershipsResult] = await Promise.all([
    getProfiles(client, [rawUserId]),
    client
      .from("payment_transactions")
      .select(
        "id, user_id, subscription_id, plan_id, provider, provider_reference, amount_cents, currency, status, metadata, completed_at, created_at",
      )
      .eq("user_id", rawUserId)
      .order("created_at", { ascending: false }),
    client
      .from("subscription_redeemed_memberships")
      .select(
        "id, duration_months, status, starts_at, ends_at, redeemed_at, activated_at, plan:plans!subscription_redeemed_memberships_plan_id_fkey(name, tier)",
      )
      .eq("user_id", rawUserId)
      .order("redeemed_at", { ascending: false }),
  ]);
  if (transactionsResult.error) {
    throw new Error(`Subscriber payments could not be loaded: ${transactionsResult.error.message}`);
  }
  if (membershipsResult.error) {
    throw new Error(`Redeemed memberships could not be loaded: ${membershipsResult.error.message}`);
  }

  return jsonResponse({
    subscription: {
      ...subscription,
      displayName: profiles[0]?.nickname ?? "VEYRA member",
    },
    payments: (transactionsResult.data ?? []).map(serializeTransaction),
    redeemedMemberships: membershipsResult.data ?? [],
  }, 200);
}

async function getPayments(
  client: ReturnType<typeof createClient>,
  body: JsonRecord,
) {
  const [transactions, plans] = await Promise.all([
    getTransactions(client),
    getPlans(client),
  ]);
  const profileById = new Map(
    (await getProfiles(client, [...new Set(transactions.map((row) => row.user_id))]))
      .map((profile) => [profile.user_id, profile.nickname]),
  );
  const planById = new Map(plans.map((plan) => [plan.id, plan]));
  const search = readString(body.search).trim().toLowerCase();
  const statusFilter = readString(body.status);
  const isMatchingStatus = (row: TransactionRow) =>
    !statusFilter ||
    (statusFilter === "abandoned"
      ? isAbandoned(row)
      : row.status === statusFilter);
  const rows = transactions
    .map((transaction) => {
      const plan = planById.get(transaction.plan_id ?? "");
      const profileName = profileById.get(transaction.user_id) ?? "VEYRA member";
      return {
        ...serializeTransaction(transaction),
        subscriberName: profileName,
        planName: plan?.name ?? "Plan unavailable",
        tier: plan?.tier ?? null,
        billingInterval: plan?.billing_interval ?? null,
      };
    })
    .filter(isMatchingStatus)
    .filter((row) =>
      !search ||
      row.reference.toLowerCase().includes(search) ||
      row.subscriberName.toLowerCase().includes(search) ||
      row.userId.toLowerCase().includes(search)
    )
    .sort((a, b) => dateValue(b.createdAt) - dateValue(a.createdAt));
  return pageResult(rows, body);
}

async function getRevenue(client: ReturnType<typeof createClient>) {
  const [subscriptions, transactions, plans] = await Promise.all([
    getSubscriptions(client),
    getTransactions(client),
    getPlans(client),
  ]);
  const overview = buildOverview(subscriptions, transactions, plans);
  const verified = transactions.filter(isVerifiedCollection);
  const currentMonthStart = getCurrentJohannesburgMonthStart();
  const monthlyTotals = new Map<string, number>();
  for (const transaction of verified) {
    if (!transaction.completed_at) continue;
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Johannesburg",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date(transaction.completed_at));
    const month = `${parts.find((part) => part.type === "year")?.value}-${
      parts.find((part) => part.type === "month")?.value
    }`;
    monthlyTotals.set(
      month,
      (monthlyTotals.get(month) ?? 0) + transaction.amount_cents,
    );
  }
  const [currentYear, currentMonthNumber] = currentMonthStart.slice(0, 7)
    .split("-")
    .map(Number);
  const trend = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(currentYear, currentMonthNumber - 1 - (11 - index), 1));
    const month = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    return { month, collectedCents: monthlyTotals.get(month) ?? 0 };
  });
  return { ...overview.revenue, trend };
}

async function getBillingIssues(
  client: ReturnType<typeof createClient>,
  body: JsonRecord,
) {
  const [transactions, subscriptions] = await Promise.all([
    getTransactions(client),
    getSubscriptions(client),
  ]);
  const failed = transactions.filter((row) => row.status === "failed");
  const abandoned = transactions.filter(isAbandoned);
  const oldPending = transactions.filter((row) =>
    row.status === "pending" &&
    Date.now() - dateValue(row.created_at) > 30 * 60 * 1000
  );
  const expired = subscriptions.filter((row) =>
    row.status === "expired" ||
    (row.status === "active" &&
      row.current_period_end !== null &&
      dateValue(row.current_period_end) <= Date.now())
  );
  const syncIssues = transactions.filter((row) =>
    row.status === "succeeded" &&
    (row.subscription_id === null ||
      !subscriptions.some((subscription) =>
        subscription.id === row.subscription_id &&
        subscription.user_id === row.user_id
      ))
  );
  const profileIds = new Set([
    ...[
      ...failed,
      ...abandoned,
      ...oldPending,
      ...syncIssues,
    ].map((row) => row.user_id),
    ...expired.map((row) => row.user_id),
  ]);
  const profiles = await getProfiles(client, [...profileIds]);
  const profileById = new Map(profiles.map((profile) => [profile.user_id, profile.nickname]));
  const rows = [
    ...failed.map((row) => billingPaymentIssue(row, "failed", profileById)),
    ...abandoned.map((row) => billingPaymentIssue(row, "abandoned", profileById)),
    ...oldPending.map((row) => billingPaymentIssue(row, "long_pending", profileById)),
    ...syncIssues.map((row) => billingPaymentIssue(row, "subscription_sync", profileById)),
    ...expired.map((row) => ({
      id: row.id,
      type: "expired_subscription",
      userId: row.user_id,
      subscriberName: profileById.get(row.user_id) ?? "VEYRA member",
      status: row.status,
      createdAt: row.current_period_end ?? row.updated_at,
      periodEnd: row.current_period_end,
      provider: row.source,
    })),
  ];
  const search = readString(body.search).trim().toLowerCase();
  const type = readString(body.type);
  const filtered = rows
    .filter((row) => !type || row.type === type)
    .filter((row) =>
      !search ||
      row.subscriberName.toLowerCase().includes(search) ||
      row.userId.toLowerCase().includes(search) ||
      ("reference" in row && row.reference.toLowerCase().includes(search))
    )
    .sort((a, b) => dateValue(b.createdAt) - dateValue(a.createdAt));
  return {
    ...pageResult(filtered, body),
    paymentVerificationFailures: null,
    paymentVerificationFailuresAvailable: false,
  };
}

function billingPaymentIssue(
  transaction: TransactionRow,
  type: string,
  profileById: Map<string, string>,
) {
  const serialized = serializeTransaction(transaction);
  return {
    id: transaction.id,
    type,
    userId: transaction.user_id,
    subscriberName: profileById.get(transaction.user_id) ?? "VEYRA member",
    reference: serialized.reference,
    status: transaction.status,
    createdAt: transaction.created_at,
    completedAt: transaction.completed_at,
    provider: transaction.provider,
    amountCents: transaction.amount_cents,
    currency: transaction.currency,
    investigation: serialized.investigation,
  };
}

function serializeTransaction(row: TransactionRow) {
  const metadata = isRecord(row.metadata) ? row.metadata : {};
  const allowedReasons = [
    "checkout_expired",
    "provider_failed",
    "verification_mismatch",
  ];
  const reason = typeof metadata.cancellation_reason === "string" &&
      allowedReasons.includes(metadata.cancellation_reason)
    ? metadata.cancellation_reason
    : null;
  return {
    id: row.id,
    userId: row.user_id,
    subscriptionId: row.subscription_id,
    planId: row.plan_id,
    reference: row.provider_reference ?? row.id,
    amountCents: row.amount_cents,
    currency: row.currency,
    status: row.status,
    provider: row.provider,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    verified: hasVerificationMarker(row),
    investigation: {
      cancellationReason: reason,
      verifiedBy: typeof metadata.verified_by === "string"
        ? metadata.verified_by
        : null,
      transactionType: typeof metadata.transaction_type === "string"
        ? metadata.transaction_type
        : "checkout",
      requiresReview: metadata.requires_review === true,
    },
  };
}

async function getSubscriptions(
  client: ReturnType<typeof createClient>,
): Promise<SubscriptionRow[]> {
  return await fetchAll(async (start, end) => {
    const { data, error } = await client
      .from("subscriptions")
      .select(
        "id, user_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, cancelled_at, created_at, updated_at, source, plan:plans!subscriptions_plan_id_fkey(id, name, tier, billing_interval, amount_cents, currency)",
      )
      .order("user_id", { ascending: true })
      .range(start, end);
    return { data, error };
  }, "subscriptions");
}

async function getTransactions(
  client: ReturnType<typeof createClient>,
): Promise<TransactionRow[]> {
  return await fetchAll(async (start, end) => {
    const { data, error } = await client
      .from("payment_transactions")
      .select(
        "id, user_id, subscription_id, plan_id, provider, provider_reference, amount_cents, currency, status, metadata, completed_at, created_at",
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(start, end);
    return { data, error };
  }, "payment transactions");
}

async function getProfiles(
  client: ReturnType<typeof createClient>,
  userIds: string[],
): Promise<Array<{ user_id: string; nickname: string }>> {
  const profiles: Array<{ user_id: string; nickname: string }> = [];
  if (!userIds.length) return profiles;
  for (let start = 0; start < userIds.length; start += 200) {
    const ids = userIds.slice(start, start + 200);
    const { data, error } = await client
      .from("dating_profiles")
      .select("user_id, profile")
      .in("user_id", ids);
    if (error) throw new Error(`Subscriber identities could not be loaded: ${error.message}`);
    for (const profile of data ?? []) {
      const root = isRecord(profile.profile) ? profile.profile : {};
      const details = isRecord(root.profile) ? root.profile : root;
      const nickname = typeof details.nickname === "string"
        ? details.nickname.trim()
        : "";
      profiles.push({
        user_id: profile.user_id,
        nickname: nickname || "VEYRA member",
      });
    }
  }
  return profiles;
}

async function fetchAll<T>(
  fetchPage: (
    start: number,
    end: number,
  ) => Promise<{ data: T[] | null; error: { message: string } | null }>,
  label: string,
): Promise<T[]> {
  const rows: T[] = [];
  for (let start = 0; start <= MAX_ROWS; start += PAGE_SIZE) {
    const { data, error } = await fetchPage(start, start + PAGE_SIZE - 1);
    if (error) throw new Error(`${label} could not be loaded: ${error.message}`);
    const page = data ?? [];
    if (start === MAX_ROWS && page.length) {
      throw new Error(`${label} exceeds the workspace safety limit.`);
    }
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
  throw new Error(`${label} exceeds the workspace safety limit.`);
}

function isCurrentSubscription(row: SubscriptionRow, now: number): boolean {
  return row.status === "active" &&
    (!row.current_period_start || dateValue(row.current_period_start) <= now) &&
    (!row.current_period_end || dateValue(row.current_period_end) > now);
}

function isAbandoned(row: TransactionRow): boolean {
  return row.status === "cancelled" &&
    isRecord(row.metadata) &&
    row.metadata.cancellation_reason === "checkout_expired";
}

function getCurrentJohannesburgMonthStart(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  if (!year || !month) throw new Error("The current billing month is unavailable.");
  return `${year}-${month}-01T00:00:00+02:00`;
}

function pageResult<T>(rows: T[], body: JsonRecord) {
  const pageSize = readInteger(body.pageSize, 25, 1, 100);
  const page = readInteger(body.page, 0, 0, 100000);
  return {
    rows: rows.slice(page * pageSize, (page + 1) * pageSize),
    page,
    pageSize,
    total: rows.length,
  };
}

function readInteger(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  return typeof value === "number" && Number.isInteger(value)
    ? Math.max(minimum, Math.min(value, maximum))
    : fallback;
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function dateValue(value: string | null): number {
  return value ? Date.parse(value) || 0 : 0;
}

async function readRequestBody(request: Request): Promise<JsonRecord | null> {
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return null;
  }
  return isRecord(value) ? value : null;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

type SubscriptionRow = {
  id: string;
  user_id: string;
  plan_id: string;
  status: string;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  source: string;
  plan: {
    id: string;
    name: string;
    tier: string;
    billing_interval: string;
    amount_cents: number;
    currency: string;
  };
};

type TransactionRow = {
  id: string;
  user_id: string;
  subscription_id: string | null;
  plan_id: string | null;
  provider: string;
  provider_reference: string | null;
  amount_cents: number;
  currency: string;
  status: string;
  metadata: unknown;
  completed_at: string | null;
  created_at: string;
};

type PlanRow = {
  id: string;
  name: string;
  tier: string;
  billing_interval: string;
  amount_cents: number;
  currency: string;
  slug?: string;
  paystack_plan_code?: string | null;
  is_active?: boolean;
  sort_order?: number;
};
