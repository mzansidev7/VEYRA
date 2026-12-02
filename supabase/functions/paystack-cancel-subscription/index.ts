import { createClient } from "npm:@supabase/supabase-js@2";
import {
  isPaystackTestConfigured,
  isRecord,
  paystackRequest,
} from "../_shared/paystack.ts";
import { parsePaystackSubscriptionDetails } from "../_shared/subscription.ts";
import {
  type SubscriptionClient,
  type SubscriptionDatabase,
} from "../_shared/subscription-database.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (
    !supabaseUrl ||
    !anonKey ||
    !serviceRoleKey ||
    !isPaystackTestConfigured(Deno.env.get("PAYSTACK_MODE"), paystackSecret)
  ) {
    console.error("Paystack Test Mode is not configured for cancellation.");
    return jsonResponse({ error: "Cancellation is not available right now." }, 503);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Authentication is required." }, 401);
  }

  const userClient = createClient<SubscriptionDatabase>(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();
  if (authError || !user) {
    return jsonResponse({ error: "Your session is invalid or expired." }, 401);
  }

  const adminClient = createClient<SubscriptionDatabase>(
    supabaseUrl,
    serviceRoleKey,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: subscription, error: subscriptionError } = await adminClient
    .from("subscriptions")
    .select("plan_id, status, current_period_end, cancel_at_period_end")
    .eq("user_id", user.id)
    .maybeSingle();
  if (subscriptionError) {
    console.error("Could not load the user's subscription.", subscriptionError);
    return jsonResponse({ error: "Membership status could not be loaded." }, 500);
  }
  if (!subscription || typeof subscription.plan_id !== "string") {
    return jsonResponse({ error: "An active paid membership was not found." }, 409);
  }

  const { data: plan, error: planError } = await adminClient
    .from("plans")
    .select("tier")
    .eq("id", subscription.plan_id)
    .maybeSingle();
  if (planError) {
    console.error("Could not load the user's subscription plan.", planError);
    return jsonResponse({ error: "Membership status could not be loaded." }, 500);
  }
  if (plan?.tier === "free") {
    return jsonResponse({ error: "An active paid membership was not found." }, 409);
  }

  if (
    typeof subscription.current_period_end !== "string" ||
    Date.parse(subscription.current_period_end) <= Date.now()
  ) {
    return jsonResponse({ error: "The paid membership period has ended." }, 409);
  }

  if (
    subscription.cancel_at_period_end === true ||
    subscription.status === "cancelled"
  ) {
    return jsonResponse({
      status: "scheduled",
      currentPeriodEnd: subscription.current_period_end,
    }, 200);
  }
  if (subscription.status !== "active" && subscription.status !== "past_due") {
    return jsonResponse({ error: "This membership cannot be cancelled." }, 409);
  }

  const credentialsResult = await loadSubscriptionCredentials(
    adminClient,
    paystackSecret,
    user.id,
    subscription.plan_id,
  );
  if (credentialsResult.errorResponse) return credentialsResult.errorResponse;
  const credentials = credentialsResult.credentials;
  if (!credentials) {
    return jsonResponse({
      error: "Paystack subscription details are unavailable. Contact VEYRA Support.",
    }, 409);
  }

  let providerSubscription: Awaited<ReturnType<typeof paystackRequest>>;
  try {
    providerSubscription = await paystackRequest(
      paystackSecret,
      `/subscription/${encodeURIComponent(credentials.subscription_code)}`,
      { method: "GET" },
    );
  } catch (error) {
    console.error("Could not verify the Paystack subscription status.", error);
    return jsonResponse({ error: "Paystack status is temporarily unavailable." }, 503);
  }

  const providerData = providerSubscription.body?.data;
  const providerStatus = isRecord(providerData) ? providerData.status : null;
  if (
    !providerSubscription.response.ok ||
    providerSubscription.body?.status !== true ||
    typeof providerStatus !== "string"
  ) {
    console.error(
      "Paystack did not return a verifiable subscription status.",
      providerSubscription.response.status,
    );
    return jsonResponse({ error: "Paystack status is temporarily unavailable." }, 503);
  }

  if (providerStatus === "non-renewing") {
    return markCancellationScheduled(
      adminClient,
      user.id,
      credentials.subscription_code,
      subscription.current_period_end,
    );
  }
  if (
    providerStatus === "cancelled" ||
    providerStatus === "complete" ||
    providerStatus === "completed"
  ) {
    const { error } = await adminClient.rpc("apply_paystack_subscription_event", {
      p_subscription_code: credentials.subscription_code,
      p_event_type: "subscription.disable",
      p_provider_status: providerStatus === "complete"
        ? "completed"
        : providerStatus,
      p_event_at: new Date().toISOString(),
    });
    if (error) {
      console.error("Could not synchronize the cancelled Paystack subscription.", error);
      return jsonResponse({ error: "Cancellation status could not be updated." }, 500);
    }
    return jsonResponse({
      status: "scheduled",
      currentPeriodEnd: subscription.current_period_end,
    }, 200);
  }
  if (providerStatus !== "active" && providerStatus !== "attention") {
    return jsonResponse({ error: "The Paystack subscription cannot be cancelled." }, 409);
  }

  let cancellation: Awaited<ReturnType<typeof paystackRequest>>;
  try {
    cancellation = await paystackRequest(paystackSecret, "/subscription/disable", {
      method: "POST",
      body: JSON.stringify({
        code: credentials.subscription_code,
        token: credentials.email_token,
      }),
    });
  } catch (error) {
    console.error("Paystack subscription cancellation failed.", error);
    return jsonResponse({ error: "Paystack cancellation could not be completed." }, 502);
  }
  if (
    !cancellation.response.ok ||
    cancellation.body?.status !== true
  ) {
    console.error(
      "Paystack rejected subscription cancellation.",
      cancellation.response.status,
    );
    return jsonResponse({ error: "Paystack cancellation could not be completed." }, 502);
  }

  return markCancellationScheduled(
    adminClient,
    user.id,
    credentials.subscription_code,
    subscription.current_period_end,
  );
});

async function markCancellationScheduled(
  adminClient: SubscriptionClient,
  userId: string,
  subscriptionCode: string,
  currentPeriodEnd: string,
): Promise<Response> {
  const { data, error } = await adminClient.rpc(
    "request_paystack_subscription_cancellation",
    {
      p_user_id: userId,
      p_subscription_code: subscriptionCode,
    },
  );
  if (error) {
    console.error("Could not record the Paystack cancellation request.", error);
    return jsonResponse({ error: "Cancellation status could not be updated." }, 500);
  }
  if (!isRecord(data) || data.outcome !== "scheduled") {
    console.error("The Paystack cancellation request requires review.", data);
    return jsonResponse({ error: "Cancellation status could not be updated." }, 409);
  }
  return jsonResponse({
    status: "scheduled",
    currentPeriodEnd,
  }, 200);
}

async function loadSubscriptionCredentials(
  adminClient: SubscriptionClient,
  paystackSecret: string,
  userId: string,
  planId: string,
): Promise<{
  credentials: { subscription_code: string; email_token: string } | null;
  errorResponse: Response | null;
}> {
  const { data: existing, error: lookupError } = await adminClient
    .from("paystack_subscription_credentials")
    .select("subscription_code, email_token")
    .eq("user_id", userId)
    .maybeSingle();
  if (lookupError) {
    console.error("Could not load Paystack subscription credentials.", lookupError);
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Cancellation could not be started." },
        500,
      ),
    };
  }
  if (
    typeof existing?.subscription_code === "string" &&
    typeof existing.email_token === "string"
  ) {
    return {
      credentials: existing,
      errorResponse: null,
    };
  }

  const { data: transaction, error: transactionError } = await adminClient
    .from("payment_transactions")
    .select("provider_reference, amount_cents, currency, metadata")
    .eq("user_id", userId)
    .eq("plan_id", planId)
    .eq("provider", "paystack")
    .eq("status", "succeeded")
    .order("completed_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (transactionError) {
    console.error("Could not load a verified Paystack payment.", transactionError);
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Cancellation could not be started." },
        500,
      ),
    };
  }
  if (
    !transaction ||
    typeof transaction.provider_reference !== "string" ||
    isRecord(transaction.metadata) &&
      transaction.metadata.requires_review === true
  ) {
    return { credentials: null, errorResponse: null };
  }

  const { data: localCustomer, error: customerError } = await adminClient
    .from("paystack_customers")
    .select("customer_code")
    .eq("user_id", userId)
    .maybeSingle();
  if (customerError) {
    console.error("Could not load the Paystack customer mapping.", customerError);
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Cancellation could not be started." },
        500,
      ),
    };
  }
  const { data: localPlan, error: planError } = await adminClient
    .from("plans")
    .select("paystack_plan_code")
    .eq("id", planId)
    .maybeSingle();
  if (planError) {
    console.error("Could not load the Paystack plan mapping.", planError);
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Cancellation could not be started." },
        500,
      ),
    };
  }
  if (
    typeof localCustomer?.customer_code !== "string" ||
    typeof localPlan?.paystack_plan_code !== "string"
  ) {
    return { credentials: null, errorResponse: null };
  }

  let verification: Awaited<ReturnType<typeof paystackRequest>>;
  try {
    verification = await paystackRequest(
      paystackSecret,
      `/transaction/verify/${encodeURIComponent(transaction.provider_reference)}`,
      { method: "GET" },
    );
  } catch (error) {
    console.error("Could not verify the stored Paystack payment.", error);
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Paystack status is temporarily unavailable." },
        503,
      ),
    };
  }
  const verified = verification.body?.data;
  if (
    !verification.response.ok ||
    verification.body?.status !== true ||
    !isRecord(verified) ||
    verified.status !== "success" ||
    verified.reference !== transaction.provider_reference ||
    verified.amount !== transaction.amount_cents ||
    verified.currency !== transaction.currency
  ) {
    console.error(
      "The stored Paystack payment could not be verified for cancellation.",
      verification.response.status,
    );
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Paystack status is temporarily unavailable." },
        503,
      ),
    };
  }

  const verifiedDetails = parsePaystackSubscriptionDetails(verified);
  const verifiedCustomerCode = isRecord(verified.customer)
    ? verified.customer.customer_code
    : null;
  if (
    !verifiedDetails ||
    typeof verifiedCustomerCode !== "string" ||
    verifiedCustomerCode !== localCustomer.customer_code ||
    !verifiedDetails.planCode ||
    verifiedDetails.planCode !== localPlan.paystack_plan_code
  ) {
    console.error("The verified Paystack subscription did not match VEYRA records.");
    return { credentials: null, errorResponse: null };
  }

  let providerSubscription: Awaited<ReturnType<typeof paystackRequest>>;
  try {
    providerSubscription = await paystackRequest(
      paystackSecret,
      `/subscription/${encodeURIComponent(verifiedDetails.subscriptionCode)}`,
      { method: "GET" },
    );
  } catch (error) {
    console.error("Could not load Paystack subscription credentials.", error);
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Paystack status is temporarily unavailable." },
        503,
      ),
    };
  }
  const subscriptionData = providerSubscription.body?.data;
  const subscriptionDetails = parsePaystackSubscriptionDetails(subscriptionData);
  if (
    !providerSubscription.response.ok ||
    providerSubscription.body?.status !== true ||
    !subscriptionDetails?.emailToken ||
    !subscriptionDetails.customerCode ||
    subscriptionDetails.customerCode !== localCustomer.customer_code ||
    !subscriptionDetails.planCode ||
    subscriptionDetails.planCode !== localPlan.paystack_plan_code ||
    !subscriptionDetails.status
  ) {
    console.error(
      "Paystack did not return matching subscription credentials.",
      providerSubscription.response.status,
    );
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Paystack status is temporarily unavailable." },
        503,
      ),
    };
  }

  const { data: recorded, error: recordError } = await adminClient.rpc(
    "record_paystack_subscription_credentials",
    {
      p_customer_code: subscriptionDetails.customerCode,
      p_subscription_code: subscriptionDetails.subscriptionCode,
      p_email_token: subscriptionDetails.emailToken,
      p_plan_code: subscriptionDetails.planCode,
      p_provider_status: subscriptionDetails.status,
    },
  );
  if (recordError) {
    console.error("Could not save verified Paystack subscription credentials.", recordError);
    return {
      credentials: null,
      errorResponse: jsonResponse(
        { error: "Cancellation could not be started." },
        500,
      ),
    };
  }
  if (!isRecord(recorded) || recorded.outcome !== "recorded") {
    console.error("Verified Paystack credentials could not be attached.", recorded);
    return { credentials: null, errorResponse: null };
  }

  return {
    credentials: {
      subscription_code: subscriptionDetails.subscriptionCode,
      email_token: subscriptionDetails.emailToken,
    },
    errorResponse: null,
  };
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
