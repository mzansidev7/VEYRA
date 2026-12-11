import { supabaseClient } from "../lib/supabaseClient";
import type { SubscriptionPlan } from "./subscriptionPlans";

export type RedeemedMembershipHistoryItem = {
  id: string;
  planName: string;
  planTier: Exclude<SubscriptionPlan["tier"], "free">;
  durationMonths: number;
  status: "queued" | "active" | "expired";
  startsAt: string;
  endsAt: string;
  redeemedAt: string;
};

export type RedeemSubscriptionCodeResult = {
  status: "active" | "queued";
  planName: string;
  durationMonths: number;
  startsAt: string;
  endsAt: string;
};

export async function redeemSubscriptionCode(
  code: string,
): Promise<RedeemSubscriptionCodeResult> {
  if (!supabaseClient) {
    throw new Error("Redeem codes are not configured.");
  }
  if (!code.trim()) {
    throw new Error("Enter a redeem code.");
  }

  const { data, error } = await supabaseClient.rpc(
    "redeem_subscription_code",
    { p_code: code.trim() },
  );
  if (error) {
    throw new Error(`The redeem code could not be checked: ${error.message}`);
  }
  if (!isRecord(data) || typeof data.outcome !== "string") {
    throw new Error("The redeem code response was invalid.");
  }

  if (data.outcome !== "active" && data.outcome !== "queued") {
    throw new Error(getRedeemOutcomeMessage(data.outcome));
  }
  if (
    typeof data.planName !== "string" ||
    typeof data.durationMonths !== "number" ||
    !Number.isInteger(data.durationMonths) ||
    data.durationMonths < 1 ||
    !isDate(data.startsAt) ||
    !isDate(data.endsAt)
  ) {
    throw new Error("The redeemed membership details were invalid.");
  }

  return {
    status: data.outcome,
    planName: data.planName,
    durationMonths: data.durationMonths,
    startsAt: data.startsAt,
    endsAt: data.endsAt,
  };
}

export async function getMyRedeemedMembershipHistory():
  Promise<RedeemedMembershipHistoryItem[]> {
  if (!supabaseClient) {
    throw new Error("Redeem code history is not configured.");
  }

  const { data, error } = await supabaseClient.rpc(
    "get_my_redeemed_memberships",
  );
  if (error) {
    throw new Error(`Redeem code history could not be loaded: ${error.message}`);
  }
  if (!Array.isArray(data)) {
    throw new Error("The redeem code history response was invalid.");
  }

  return data.map(parseHistoryItem);
}

function parseHistoryItem(value: unknown): RedeemedMembershipHistoryItem {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.planName !== "string" ||
    !isPaidTier(value.planTier) ||
    typeof value.durationMonths !== "number" ||
    !Number.isInteger(value.durationMonths) ||
    value.durationMonths < 1 ||
    !isRedemptionStatus(value.status) ||
    !isDate(value.startsAt) ||
    !isDate(value.endsAt) ||
    !isDate(value.redeemedAt)
  ) {
    throw new Error("A redeem code history item was invalid.");
  }
  return {
    id: value.id,
    planName: value.planName,
    planTier: value.planTier,
    durationMonths: value.durationMonths,
    status: value.status,
    startsAt: value.startsAt,
    endsAt: value.endsAt,
    redeemedAt: value.redeemedAt,
  };
}

function getRedeemOutcomeMessage(outcome: string): string {
  switch (outcome) {
    case "invalid":
      return "That redeem code is not valid.";
    case "expired":
      return "That redeem code has expired.";
    case "used":
      return "That redeem code has already been used.";
    case "revoked":
      return "That redeem code is no longer active.";
    case "already_redeemed":
      return "You have already redeemed that code.";
    default:
      return "That redeem code could not be redeemed.";
  }
}

function isPaidTier(
  value: unknown,
): value is Exclude<SubscriptionPlan["tier"], "free"> {
  return value === "plus" || value === "premium" || value === "elite";
}

function isRedemptionStatus(
  value: unknown,
): value is RedeemedMembershipHistoryItem["status"] {
  return value === "queued" || value === "active" || value === "expired";
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
