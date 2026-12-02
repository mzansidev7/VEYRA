import { createClient } from "npm:@supabase/supabase-js@2";
import {
  isPaystackTestConfigured,
  isRecord,
  paystackRequest,
} from "../_shared/paystack.ts";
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

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REFERENCE_PATTERN = /^veyra_[0-9a-f]{32}$/i;
const CHECKOUT_URL_PATTERN = /^https:\/\/checkout\.paystack\.com\//;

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
    console.error("Paystack Test Mode is not configured for checkout.");
    return jsonResponse({ error: "Checkout is not available right now." }, 503);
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "The request body must be valid JSON." }, 400);
  }
  if (!isRecord(body)) {
    return jsonResponse({ error: "The checkout request is invalid." }, 400);
  }

  const adminClient = createClient<SubscriptionDatabase>(
    supabaseUrl,
    serviceRoleKey,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  if (body.action === "status") {
    return getCheckoutStatus(adminClient, user.id, body.reference);
  }
  if (
    body.action !== "initialize" ||
    typeof body.planSlug !== "string" ||
    !/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(body.planSlug) ||
    typeof body.idempotencyKey !== "string" ||
    !UUID_PATTERN.test(body.idempotencyKey)
  ) {
    return jsonResponse({ error: "The checkout request is invalid." }, 400);
  }
  if (!user.email) {
    return jsonResponse(
      { error: "Add an email address before starting checkout." },
      400,
    );
  }

  const { data: reservation, error: reserveError } = await adminClient.rpc(
    "reserve_paystack_checkout",
    {
      p_user_id: user.id,
      p_plan_slug: body.planSlug,
      p_idempotency_key: body.idempotencyKey,
    },
  );
  if (reserveError || !isRecord(reservation)) {
    console.error("Could not reserve a Paystack checkout.", reserveError);
    return jsonResponse({ error: "Checkout could not be started." }, 500);
  }

  if (reservation.outcome === "already_subscribed") {
    return jsonResponse(
      { error: "You already have an active paid membership." },
      409,
    );
  }
  if (reservation.outcome === "invalid_plan") {
    return jsonResponse({ error: "This plan is not available for checkout." }, 400);
  }
  if (reservation.outcome === "idempotency_conflict") {
    return jsonResponse(
      { error: "This checkout request was already used for another plan." },
      409,
    );
  }
  if (
    reservation.outcome === "existing" ||
    reservation.outcome === "checkout_pending"
  ) {
    if (
      reservation.outcome === "checkout_pending" &&
      reservation.planSlug !== body.planSlug
    ) {
      return jsonResponse(
        { error: "Another plan checkout is already pending." },
        409,
      );
    }
    if (typeof reservation.checkoutUrl === "string") {
      return jsonResponse(
        {
          reference: reservation.reference,
          checkoutUrl: reservation.checkoutUrl,
          status: reservation.status,
          planName: reservation.planName ?? null,
        },
        200,
      );
    }
    return jsonResponse(
      {
        reference: reservation.reference,
        status: reservation.status,
        planName: reservation.planName ?? null,
        message: "A checkout is already being prepared or is awaiting payment.",
      },
      202,
    );
  }
  if (
    reservation.outcome !== "created" ||
    typeof reservation.transactionId !== "string" ||
    typeof reservation.reference !== "string" ||
    !REFERENCE_PATTERN.test(reservation.reference) ||
    typeof reservation.amountCents !== "number" ||
    !Number.isInteger(reservation.amountCents) ||
    typeof reservation.planCode !== "string" ||
    typeof reservation.planName !== "string"
  ) {
    console.error("The checkout reservation response was invalid.");
    return jsonResponse({ error: "Checkout could not be started." }, 500);
  }

  const customerCode = await getOrCreateCustomer(
    adminClient,
    paystackSecret,
    user.id,
    user.email,
  );
  if (!customerCode) {
    await markCheckoutFailed(adminClient, reservation.reference);
    return jsonResponse(
      { error: "Paystack could not prepare your customer record." },
      502,
    );
  }

  const customerSave = await adminClient
    .from("paystack_customers")
    .upsert(
      { user_id: user.id, customer_code: customerCode },
      { onConflict: "user_id" },
    );
  if (customerSave.error) {
    console.error("Could not save the Paystack customer reference.", customerSave.error);
    await markCheckoutFailed(adminClient, reservation.reference);
    return jsonResponse({ error: "Checkout could not be started." }, 500);
  }

  const callbackUrl = new URL("/functions/v1/paystack-return", supabaseUrl);
  let paystackResponse: Awaited<ReturnType<typeof paystackRequest>>;
  try {
    paystackResponse = await paystackRequest(
      paystackSecret,
      "/transaction/initialize",
      {
        method: "POST",
        body: JSON.stringify({
          email: user.email,
          amount: reservation.amountCents,
          currency: reservation.currency,
          plan: reservation.planCode,
          reference: reservation.reference,
          callback_url: callbackUrl.toString(),
          metadata: {
            user_id: user.id,
            plan_slug: body.planSlug,
            transaction_id: reservation.transactionId,
          },
        }),
      },
    );
  } catch (error) {
    console.error("Paystack transaction initialization failed.", error);
    await markCheckoutFailed(adminClient, reservation.reference);
    return jsonResponse({ error: "Paystack checkout could not be started." }, 502);
  }

  const paystackData = paystackResponse.body?.data;
  const authorizationUrl = isRecord(paystackData)
    ? paystackData.authorization_url
    : null;
  const providerReference = isRecord(paystackData)
    ? paystackData.reference
    : null;
  if (
    !paystackResponse.response.ok ||
    paystackResponse.body?.status !== true ||
    typeof authorizationUrl !== "string" ||
    !CHECKOUT_URL_PATTERN.test(authorizationUrl) ||
    providerReference !== reservation.reference
  ) {
    console.error(
      "Paystack rejected transaction initialization.",
      paystackResponse.response.status,
    );
    await markCheckoutFailed(adminClient, reservation.reference);
    return jsonResponse({ error: "Paystack checkout could not be started." }, 502);
  }

  const { data: savedCheckoutUrl, error: saveUrlError } = await adminClient.rpc(
    "save_paystack_checkout_url",
    {
      p_reference: reservation.reference,
      p_checkout_url: authorizationUrl,
    },
  );
  if (saveUrlError || savedCheckoutUrl !== true) {
    console.error("Could not save the Paystack checkout URL.", saveUrlError);
    await markCheckoutFailed(adminClient, reservation.reference);
    return jsonResponse({ error: "Checkout could not be started." }, 500);
  }

  return jsonResponse(
    {
      reference: reservation.reference,
      checkoutUrl: authorizationUrl,
      planName: reservation.planName,
      status: "pending",
    },
    201,
  );
});

async function getOrCreateCustomer(
  adminClient: SubscriptionClient,
  secretKey: string,
  userId: string,
  email: string,
): Promise<string | null> {
  const { data: existingCustomer, error: lookupError } = await adminClient
    .from("paystack_customers")
    .select("customer_code")
    .eq("user_id", userId)
    .maybeSingle();
  if (lookupError) {
    console.error("Could not load the Paystack customer reference.", lookupError);
    return null;
  }
  if (typeof existingCustomer?.customer_code === "string") {
    return existingCustomer.customer_code;
  }

  let result: Awaited<ReturnType<typeof paystackRequest>>;
  try {
    result = await paystackRequest(secretKey, "/customer", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
    if (
      result.response.ok &&
      result.body?.status === true &&
      isRecord(result.body.data) &&
      typeof result.body.data.customer_code === "string"
    ) {
      return result.body.data.customer_code;
    }

    const message = result.body?.message;
    if (
      typeof message !== "string" ||
      !/already exists|already been taken/i.test(message)
    ) {
      console.error("Paystack customer initialization was rejected.", result.response.status);
      return null;
    }

    result = await paystackRequest(
      secretKey,
      `/customer/${encodeURIComponent(email)}`,
      { method: "GET" },
    );
  } catch (error) {
    console.error("Paystack customer initialization failed.", error);
    return null;
  }

  return result.response.ok &&
      result.body?.status === true &&
      isRecord(result.body.data) &&
      typeof result.body.data.customer_code === "string"
    ? result.body.data.customer_code
    : logCustomerLookupFailure(result.response.status);
}

function logCustomerLookupFailure(status: number): null {
  console.error("Paystack customer lookup failed.", status);
  return null;
}

async function markCheckoutFailed(
  adminClient: SubscriptionClient,
  reference: string,
): Promise<void> {
  const { error } = await adminClient.rpc("fail_paystack_checkout", {
    p_reference: reference,
  });
  if (error) {
    console.error("Could not mark the Paystack checkout as failed.", error);
  }
}

async function getCheckoutStatus(
  adminClient: SubscriptionClient,
  userId: string,
  reference: unknown,
): Promise<Response> {
  if (typeof reference !== "string" || !REFERENCE_PATTERN.test(reference)) {
    return jsonResponse({ error: "Choose a valid checkout." }, 400);
  }

  const { data: transaction, error } = await adminClient
    .from("payment_transactions")
    .select(
      "id, plan_id, status, amount_cents, currency, created_at, checkout_url, metadata",
    )
    .eq("provider", "paystack")
    .eq("provider_reference", reference)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("Could not load the checkout status.", error);
    return jsonResponse({ error: "Checkout status could not be loaded." }, 500);
  }
  if (!transaction) {
    return jsonResponse({ error: "Checkout was not found." }, 404);
  }

  let status = transaction.status;
  if (
    status === "pending" &&
    Date.now() - Date.parse(transaction.created_at) > 24 * 60 * 60 * 1000
  ) {
    const { data: expired, error: expireError } = await adminClient
      .from("payment_transactions")
      .update({
        status: "cancelled",
        completed_at: new Date().toISOString(),
        metadata: {
          ...(isRecord(transaction.metadata) ? transaction.metadata : {}),
          cancellation_reason: "checkout_expired",
        },
      })
      .eq("id", transaction.id)
      .eq("user_id", userId)
      .eq("status", "pending")
      .select("status")
      .maybeSingle();
    if (expireError) {
      console.error("Could not expire the abandoned checkout.", expireError);
      return jsonResponse({ error: "Checkout status could not be loaded." }, 500);
    }
    if (expired) {
      status = expired.status;
    } else {
      const { data: refreshed, error: refreshError } = await adminClient
        .from("payment_transactions")
        .select("status")
        .eq("id", transaction.id)
        .eq("user_id", userId)
        .maybeSingle();
      if (refreshError || !refreshed) {
        console.error("Could not refresh the checkout status.", refreshError);
        return jsonResponse({ error: "Checkout status could not be loaded." }, 500);
      }
      status = refreshed.status;
    }
  }

  let planName: string | null = null;
  if (typeof transaction.plan_id === "string") {
    const { data: plan, error: planError } = await adminClient
      .from("plans")
      .select("name")
      .eq("id", transaction.plan_id)
      .maybeSingle();
    if (planError) {
      console.error("Could not load the checkout plan.", planError);
      return jsonResponse({ error: "Checkout status could not be loaded." }, 500);
    }
    planName = typeof plan?.name === "string" ? plan.name : null;
  }

  return jsonResponse(
    {
      reference,
      status,
      planName,
      amountCents: transaction.amount_cents,
      currency: transaction.currency,
      checkoutUrl: status === "pending" ? transaction.checkout_url : null,
      requiresReview: isRecord(transaction.metadata) &&
        transaction.metadata.requires_review === true,
    },
    200,
  );
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
