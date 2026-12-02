import { createClient } from "npm:@supabase/supabase-js@2";
import {
  isPaystackTestConfigured,
  isRecord,
  paystackRequest,
  verifyPaystackSignature,
} from "../_shared/paystack.ts";
import {
  parsePaystackSubscriptionDetails,
  type PaystackSubscriptionDetails,
} from "../_shared/subscription.ts";
import {
  type SubscriptionClient,
  type SubscriptionDatabase,
} from "../_shared/subscription-database.ts";

const REFERENCE_PATTERN = /^veyra_[0-9a-f]{32}$/i;
const SUBSCRIPTION_EVENTS = new Set([
  "invoice.payment_failed",
  "subscription.not_renew",
  "subscription.disable",
]);

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed.", { status: 405 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (
    !supabaseUrl ||
    !serviceRoleKey ||
    !isPaystackTestConfigured(Deno.env.get("PAYSTACK_MODE"), paystackSecret)
  ) {
    console.error("Paystack Test Mode is not configured for webhooks.");
    return new Response("Webhook is not configured.", { status: 503 });
  }

  const rawBody = await request.arrayBuffer();
  let signatureIsValid: boolean;
  try {
    signatureIsValid = await verifyPaystackSignature(
      paystackSecret,
      rawBody,
      request.headers.get("x-paystack-signature"),
    );
  } catch (error) {
    console.error("Could not verify the Paystack webhook signature.", error);
    return new Response("Webhook verification failed.", { status: 500 });
  }
  if (!signatureIsValid) {
    return new Response("Invalid webhook signature.", { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return new Response("Invalid webhook payload.", { status: 400 });
  }
  if (!isRecord(event) || typeof event.event !== "string") {
    return new Response("Invalid webhook payload.", { status: 400 });
  }

  const eventType = event.event;
  const eventData = event.data;
  const adminClient = createClient<SubscriptionDatabase>(
    supabaseUrl,
    serviceRoleKey,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  console.info("Paystack webhook accepted.", { event: eventType });

  if (eventType === "subscription.create") {
    if (!isRecord(eventData)) {
      return new Response("Invalid subscription event.", { status: 400 });
    }
    const details = parsePaystackSubscriptionDetails(eventData);
    if (
      !details?.emailToken ||
      !details.customerCode ||
      !details.planCode ||
      !details.status
    ) {
      console.error("Paystack subscription creation details were incomplete.");
      return new Response("Subscription details are incomplete.", { status: 422 });
    }
    return recordSubscriptionCredentials(
      adminClient,
      details,
      eventType,
    );
  }

  if (SUBSCRIPTION_EVENTS.has(eventType)) {
    if (!isRecord(eventData)) {
      return new Response("Invalid subscription event.", { status: 400 });
    }
    const details = parsePaystackSubscriptionDetails(eventData);
    if (!details) {
      console.error("Paystack subscription event details were invalid.", {
        event: eventType,
      });
      return new Response("Subscription details are invalid.", { status: 422 });
    }
    const providerStatus = eventType === "invoice.payment_failed"
      ? "attention"
      : details.status;
    if (!providerStatus) {
      return new Response("Subscription status is invalid.", { status: 422 });
    }
    const eventAt = getEventDate(eventData);
    const { data: result, error } = await adminClient.rpc(
      "apply_paystack_subscription_event",
      {
        p_subscription_code: details.subscriptionCode,
        p_event_type: eventType,
        p_provider_status: providerStatus,
        p_event_at: eventAt,
      },
    );
    if (error) {
      console.error("Could not apply the Paystack subscription event.", {
        event: eventType,
        error,
      });
      return new Response("Subscription status could not be updated.", {
        status: 500,
      });
    }
    const outcome = isRecord(result) ? result.outcome : null;
    console.info("Paystack subscription event processed.", {
      event: eventType,
      outcome,
    });
    return new Response("ok", { status: 200 });
  }

  if (eventType === "charge.failed") {
    const reference = isRecord(eventData) ? eventData.reference : null;
    if (typeof reference !== "string" || !REFERENCE_PATTERN.test(reference)) {
      console.info("Paystack failed charge was not a VEYRA checkout.");
      return new Response("ok", { status: 200 });
    }

    const { error } = await adminClient.rpc("fail_paystack_checkout", {
      p_reference: reference,
    });
    if (error) {
      console.error("Could not record a failed Paystack payment.", error);
      return new Response("Could not record payment status.", { status: 500 });
    }
    console.info("Paystack checkout failure recorded.", {
      event: eventType,
      reference,
    });
    return new Response("ok", { status: 200 });
  }

  if (eventType !== "charge.success" || !isRecord(eventData)) {
    console.info("Paystack webhook event ignored.", { event: eventType });
    return new Response("ok", { status: 200 });
  }

  const reference = eventData.reference;
  if (typeof reference !== "string") {
    console.warn("Paystack success event did not include a reference.");
    return new Response("ok", { status: 200 });
  }

  if (!REFERENCE_PATTERN.test(reference)) {
    const subscriptionDetails = parsePaystackSubscriptionDetails(eventData);
    if (!subscriptionDetails) {
      console.info("Paystack success event was not a subscription renewal.", {
        reference,
      });
      return new Response("ok", { status: 200 });
    }
  }

  if (REFERENCE_PATTERN.test(reference)) {
    return processCheckoutSuccess(
      adminClient,
      paystackSecret,
      reference,
      eventData,
    );
  }

  return processRecurringSuccess(
    adminClient,
    paystackSecret,
    reference,
    eventData,
  );
});

async function processCheckoutSuccess(
  adminClient: SubscriptionClient,
  paystackSecret: string,
  reference: string,
  eventData: Record<string, unknown>,
): Promise<Response> {
  const { data: transaction, error: transactionError } = await adminClient
    .from("payment_transactions")
    .select("amount_cents, currency, user_id")
    .eq("provider", "paystack")
    .eq("provider_reference", reference)
    .maybeSingle();
  if (transactionError) {
    console.error("Could not load the Paystack transaction.", transactionError);
    return new Response("Could not load transaction.", { status: 500 });
  }
  if (!transaction) {
    console.info("Paystack checkout reference was not found.", { reference });
    return new Response("ok", { status: 200 });
  }

  const verification = await verifyTransaction(paystackSecret, reference);
  if (verification instanceof Response) return verification;
  const verified = verification;
  if (verified.status !== "success") {
    if (verified.status === "failed") {
      const { error } = await adminClient.rpc("fail_paystack_checkout", {
        p_reference: reference,
      });
      if (error) {
        console.error("Could not record a failed Paystack payment.", error);
        return new Response("Could not record payment status.", { status: 500 });
      }
      console.info("Verified Paystack checkout failure recorded.", { reference });
      return new Response("ok", { status: 200 });
    }
    return new Response("Payment is not confirmed yet.", { status: 503 });
  }

  const paidAt = verified.paid_at;
  const verifiedCustomerCode = isRecord(verified.customer)
    ? verified.customer.customer_code
    : null;
  if (
    verified.reference !== reference ||
    verified.amount !== transaction.amount_cents ||
    verified.currency !== transaction.currency ||
    typeof verifiedCustomerCode !== "string" ||
    typeof paidAt !== "string" ||
    Number.isNaN(Date.parse(paidAt))
  ) {
    console.error("The verified Paystack transaction did not match its record.", {
      reference,
    });
    return new Response("Verified payment did not match.", { status: 422 });
  }

  const { data: customer, error: customerError } = await adminClient
    .from("paystack_customers")
    .select("customer_code")
    .eq("user_id", transaction.user_id)
    .maybeSingle();
  if (customerError) {
    console.error("Could not validate the Paystack customer.", {
      reference,
      error: customerError,
    });
    return new Response("Payment customer could not be validated.", {
      status: 500,
    });
  }
  if (customer?.customer_code !== verifiedCustomerCode) {
    console.error("The verified Paystack customer did not match the checkout.", {
      reference,
    });
    return new Response("Verified payment did not match.", { status: 422 });
  }

  const { data: completion, error: completionError } = await adminClient.rpc(
    "complete_paystack_checkout",
    {
      p_reference: reference,
      p_amount_cents: verified.amount,
      p_currency: verified.currency,
      p_paid_at: paidAt,
    },
  );
  if (completionError) {
    console.error("Could not apply the verified Paystack payment.", {
      reference,
      error: completionError,
    });
    return new Response("Could not apply verified payment.", { status: 500 });
  }
  if (
    !isRecord(completion) ||
    !["completed", "already_completed", "requires_review"].includes(
      String(completion.outcome),
    )
  ) {
    console.error("The verified Paystack payment could not be applied.", {
      reference,
      completion,
    });
    return new Response("Verified payment did not match.", { status: 422 });
  }

  const subscriptionDetails = parsePaystackSubscriptionDetails(eventData);
  if (
    subscriptionDetails?.emailToken &&
    subscriptionDetails.customerCode &&
    subscriptionDetails.planCode &&
    subscriptionDetails.status
  ) {
    const credentialResponse = await recordSubscriptionCredentials(
      adminClient,
      subscriptionDetails,
      "charge.success",
      false,
    );
    if (credentialResponse.status >= 500) return credentialResponse;
  }

  console.info("Verified Paystack checkout processed.", {
    event: "charge.success",
    reference,
    outcome: completion.outcome,
  });
  return new Response("ok", { status: 200 });
}

async function processRecurringSuccess(
  adminClient: SubscriptionClient,
  paystackSecret: string,
  reference: string,
  eventData: Record<string, unknown>,
): Promise<Response> {
  const verification = await verifyTransaction(paystackSecret, reference);
  if (verification instanceof Response) return verification;
  const verified = verification;
  if (verified.status !== "success") {
    return new Response("Payment is not confirmed yet.", { status: 503 });
  }

  const paidAt = verified.paid_at;
  const verifiedDetails = parsePaystackSubscriptionDetails(verified);
  const eventDetails = parsePaystackSubscriptionDetails(eventData);
  const details = {
    subscriptionCode: verifiedDetails?.subscriptionCode ??
      eventDetails?.subscriptionCode,
    customerCode: verifiedDetails?.customerCode ?? eventDetails?.customerCode,
    planCode: verifiedDetails?.planCode ?? eventDetails?.planCode,
    nextPaymentDate: verifiedDetails?.nextPaymentDate ??
      eventDetails?.nextPaymentDate,
  };
  const verifiedCustomerCode = isRecord(verified.customer)
    ? verified.customer.customer_code
    : null;
  if (
    verified.reference !== reference ||
    typeof verified.amount !== "number" ||
    !Number.isInteger(verified.amount) ||
    typeof verified.currency !== "string" ||
    typeof paidAt !== "string" ||
    Number.isNaN(Date.parse(paidAt)) ||
    typeof verifiedCustomerCode !== "string" ||
    !details.subscriptionCode ||
    details.customerCode !== verifiedCustomerCode ||
    !details.planCode ||
    !details.nextPaymentDate
  ) {
    console.error("Verified Paystack renewal details were incomplete.", {
      reference,
    });
    return new Response("Verified renewal details are incomplete.", {
      status: 422,
    });
  }

  const { data: completion, error } = await adminClient.rpc(
    "complete_paystack_recurring_payment",
    {
      p_reference: reference,
      p_amount_cents: verified.amount,
      p_currency: verified.currency,
      p_paid_at: paidAt,
      p_next_payment_date: details.nextPaymentDate,
      p_subscription_code: details.subscriptionCode,
      p_customer_code: verifiedCustomerCode,
      p_plan_code: details.planCode,
    },
  );
  if (error) {
    console.error("Could not apply the verified Paystack renewal.", {
      reference,
      error,
    });
    return new Response("Could not apply verified renewal.", { status: 500 });
  }

  const outcome = isRecord(completion) ? completion.outcome : null;
  if (outcome === "unmatched") {
    console.warn("Verified Paystack renewal did not match a VEYRA subscription.", {
      reference,
    });
    return new Response("ok", { status: 200 });
  }
  if (outcome !== "completed" && outcome !== "already_completed") {
    console.error("Verified Paystack renewal requires review.", {
      reference,
      outcome,
    });
    return new Response("Verified renewal did not match.", { status: 422 });
  }

  console.info("Verified Paystack renewal processed.", {
    event: "charge.success",
    reference,
    outcome,
  });
  return new Response("ok", { status: 200 });
}

async function verifyTransaction(
  paystackSecret: string,
  reference: string,
): Promise<Record<string, unknown> | Response> {
  let verification: Awaited<ReturnType<typeof paystackRequest>>;
  try {
    verification = await paystackRequest(
      paystackSecret,
      `/transaction/verify/${encodeURIComponent(reference)}`,
      { method: "GET" },
    );
  } catch (error) {
    console.error("Paystack transaction verification failed.", { error });
    return new Response("Payment verification is unavailable.", { status: 503 });
  }

  const verified = verification.body?.data;
  if (
    !verification.response.ok ||
    verification.body?.status !== true ||
    !isRecord(verified)
  ) {
    console.error(
      "Paystack did not return a verifiable transaction.",
      verification.response.status,
    );
    return new Response("Payment verification is unavailable.", { status: 503 });
  }
  return verified;
}

async function recordSubscriptionCredentials(
  adminClient: SubscriptionClient,
  details: PaystackSubscriptionDetails,
  eventType: string,
  returnErrorResponse = true,
): Promise<Response> {
  if (
    !details.emailToken ||
    !details.customerCode ||
    !details.planCode ||
    !details.status
  ) {
    return returnErrorResponse
      ? new Response("Subscription details are incomplete.", { status: 422 })
      : new Response("ok", { status: 200 });
  }

  const { data: result, error } = await adminClient.rpc(
    "record_paystack_subscription_credentials",
    {
      p_customer_code: details.customerCode,
      p_subscription_code: details.subscriptionCode,
      p_email_token: details.emailToken,
      p_plan_code: details.planCode,
      p_provider_status: details.status,
    },
  );
  if (error) {
    console.error("Could not record Paystack subscription credentials.", {
      event: eventType,
      error,
    });
    return new Response("Subscription credentials could not be recorded.", {
      status: 500,
    });
  }

  const outcome = isRecord(result) ? result.outcome : null;
  console.info("Paystack subscription credentials processed.", {
    event: eventType,
    outcome,
  });
  if (outcome !== "recorded") {
    console.warn("Paystack subscription credentials were not attached.", {
      event: eventType,
      outcome,
    });
  }
  return new Response("ok", { status: 200 });
}

function getEventDate(data: Record<string, unknown>): string | null {
  return typeof data.created_at === "string" &&
      !Number.isNaN(Date.parse(data.created_at))
    ? data.created_at
    : null;
}
