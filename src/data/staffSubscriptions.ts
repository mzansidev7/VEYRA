import { supabaseClient } from "../lib/supabaseClient";
import * as Crypto from "expo-crypto";
import {
  parseBillingIssues,
  parseRevenueReport,
  parseSubscriberDetail,
  parseSubscribers,
  parseSubscriptionOverview,
  parseSubscriptionPayments,
  parseSubscriptionPlans,
  type BillingIssuesPage,
  type RevenueReport,
  type SubscriberDetail,
  type SubscriberRow,
  type SubscriptionOverview,
  type SubscriptionPage,
  type SubscriptionPlan,
  type PaymentRow,
} from "./staffSubscriptionsParser";

type JsonRecord = Record<string, unknown>;

export type RedeemCodePlanTier = "plus" | "premium" | "elite";
export type RedeemCodeCampaignType =
  | "promotional"
  | "influencer"
  | "partnership"
  | "giveaway"
  | "gift"
  | "compensation";
export type RedeemCodeStatus = "active" | "redeemed" | "revoked" | "expired";

export type RedeemCodeBatch = {
  id: string;
  campaignType: RedeemCodeCampaignType;
  label: string | null;
  planName: string;
  planTier: RedeemCodePlanTier;
  durationMonths: number;
  expiresAt: string | null;
  status: "active" | "expired" | "revoked";
  createdBy: string;
  createdByName: string | null;
  createdByEmail: string | null;
  createdAt: string;
  revokedBy: string | null;
  revokedByName: string | null;
  revokedByEmail: string | null;
  revokedAt: string | null;
  codes: Array<{
    id: string;
    suffix: string;
    status: RedeemCodeStatus;
    createdBy: string;
    createdByName: string | null;
    createdByEmail: string | null;
    redeemedBy: string | null;
    redeemedByName: string | null;
    redeemedAt: string | null;
    revokedBy: string | null;
    revokedByName: string | null;
    revokedByEmail: string | null;
    revokedAt: string | null;
    createdAt: string;
  }>;
};

function getClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff subscriptions.");
  }
  return supabaseClient;
}

async function invoke(action: string, values: JsonRecord = {}): Promise<unknown> {
  const { data, error } = await getClient().functions.invoke(
    "subscription-management",
    { body: { action, ...values } },
  );
  if (error) {
    throw new Error(
      `Subscription data could not be loaded: ${error.message || "The server request failed."}`,
    );
  }
  return data;
}

export async function getSubscriptionOverview(): Promise<SubscriptionOverview> {
  return parseSubscriptionOverview(await invoke("overview"));
}

export async function getSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  return parseSubscriptionPlans(await invoke("plans"));
}

export async function getSubscribers(input: {
  search: string;
  tier: string;
  status: string;
  billingInterval: string;
  page: number;
  pageSize: number;
}): Promise<SubscriptionPage<SubscriberRow>> {
  return parseSubscribers(await invoke("subscribers", input));
}

export async function getSubscriptionPayments(input: {
  search: string;
  status: string;
  page: number;
  pageSize: number;
}): Promise<SubscriptionPage<PaymentRow>> {
  return parseSubscriptionPayments(await invoke("payments", input));
}

export async function getSubscriberDetail(userId: string): Promise<SubscriberDetail> {
  return parseSubscriberDetail(await invoke("subscriber-detail", { userId }));
}

export async function getRevenueReport(): Promise<RevenueReport> {
  return parseRevenueReport(await invoke("revenue"));
}

export async function getBillingIssues(input: {
  search: string;
  type: string;
  page: number;
  pageSize: number;
}): Promise<BillingIssuesPage> {
  return parseBillingIssues(await invoke("billing-issues", input));
}

export async function getRedeemCodeBatches(): Promise<RedeemCodeBatch[]> {
  const { data, error } = await getClient().rpc(
    "get_subscription_redeem_code_batches",
  );
  if (error) {
    throw new Error(`Redeem code batches could not be loaded: ${error.message}`);
  }
  if (!Array.isArray(data)) {
    throw new Error("Redeem code batches returned an invalid response.");
  }
  return data.map(parseBatch);
}

export async function createRedeemCodeBatch(input: {
  planTier: RedeemCodePlanTier;
  durationMonths: number;
  campaignType: RedeemCodeCampaignType;
  label: string;
  expiresOn: string;
  quantity: number;
}): Promise<{ batchId: string; codes: string[] }> {
  const codes = Array.from({ length: input.quantity }, generateRedeemCode);
  const entries = await Promise.all(
    codes.map(async (code) => ({
      hash: await hashRedeemCode(code),
      suffix: code.slice(-5),
    })),
  );
  const { data, error } = await getClient().rpc(
    "create_subscription_redeem_code_batch",
    {
      p_plan_tier: input.planTier,
      p_duration_months: input.durationMonths,
      p_campaign_type: input.campaignType,
      p_label: input.label.trim() || null,
      p_expires_at: input.expiresOn
        ? new Date(`${input.expiresOn}T23:59:59.999`).toISOString()
        : null,
      p_codes: entries,
    },
  );
  if (error) {
    throw new Error(`Redeem code batch could not be created: ${error.message}`);
  }
  if (
    !isRecord(data) ||
    typeof data.batchId !== "string" ||
    data.codeCount !== codes.length
  ) {
    throw new Error("Redeem code batch creation returned an invalid response.");
  }
  return { batchId: data.batchId, codes };
}

export async function revokeRedeemCode(codeId: string): Promise<boolean> {
  const { data, error } = await getClient().rpc(
    "revoke_subscription_redeem_code",
    { p_code_id: codeId },
  );
  if (error) {
    throw new Error(`Redeem code could not be revoked: ${error.message}`);
  }
  if (typeof data !== "boolean") {
    throw new Error("Redeem code revocation returned an invalid response.");
  }
  return data;
}

export async function revokeRedeemCodeBatch(batchId: string): Promise<number> {
  const { data, error } = await getClient().rpc(
    "revoke_subscription_redeem_code_batch",
    { p_batch_id: batchId },
  );
  if (error) {
    throw new Error(`Redeem code batch could not be revoked: ${error.message}`);
  }
  if (typeof data !== "number" || !Number.isSafeInteger(data) || data < 0) {
    throw new Error("Redeem code batch revocation returned an invalid response.");
  }
  return data;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateRedeemCode(): string {
  const characters = Array.from(
    Crypto.getRandomBytes(20),
    (byte) => CODE_ALPHABET[byte & 31],
  ).join("");
  const groups = characters.match(/.{5}/g);
  if (!groups) throw new Error("Secure redeem codes could not be generated.");
  return `VEYRA-${groups.join("-")}`;
}

async function hashRedeemCode(code: string): Promise<string> {
  const normalized = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    normalized,
    { encoding: Crypto.CryptoEncoding.HEX },
  );
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isTier(value: unknown): value is RedeemCodePlanTier {
  return value === "plus" || value === "premium" || value === "elite";
}

function isCampaignType(value: unknown): value is RedeemCodeCampaignType {
  return value === "promotional" ||
    value === "influencer" ||
    value === "partnership" ||
    value === "giveaway" ||
    value === "gift" ||
    value === "compensation";
}

function parseNullableString(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (!isNullableString(value)) {
    throw new Error(`Redeem code data is invalid: ${field}.`);
  }
  return value;
}

function parseBatch(value: unknown): RedeemCodeBatch {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !isCampaignType(value.campaignType) ||
    !isNullableString(value.label) ||
    typeof value.planName !== "string" ||
    !isTier(value.planTier) ||
    typeof value.durationMonths !== "number" ||
    !Number.isSafeInteger(value.durationMonths) ||
    value.durationMonths < 1 ||
    !(value.expiresAt === null || isDate(value.expiresAt)) ||
    (value.status !== "active" && value.status !== "expired" &&
      value.status !== "revoked") ||
    typeof value.createdBy !== "string" ||
    !isDate(value.createdAt) ||
    !isNullableString(value.revokedBy) ||
    !(value.revokedAt === null || isDate(value.revokedAt)) ||
    !Array.isArray(value.codes)
  ) {
    throw new Error("A redeem code batch was invalid.");
  }
  return {
    id: value.id,
    campaignType: value.campaignType,
    label: value.label,
    planName: value.planName,
    planTier: value.planTier,
    durationMonths: value.durationMonths,
    expiresAt: value.expiresAt,
    status: value.status,
    createdBy: value.createdBy,
    createdByName: parseNullableString(value.createdByName, "createdByName"),
    createdByEmail: parseNullableString(value.createdByEmail, "createdByEmail"),
    createdAt: value.createdAt,
    revokedBy: value.revokedBy,
    revokedByName: parseNullableString(value.revokedByName, "revokedByName"),
    revokedByEmail: parseNullableString(value.revokedByEmail, "revokedByEmail"),
    revokedAt: value.revokedAt,
    codes: value.codes.map(parseCode),
  };
}

function parseCode(value: unknown): RedeemCodeBatch["codes"][number] {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.suffix !== "string" ||
    (value.status !== "active" && value.status !== "redeemed" &&
      value.status !== "revoked" && value.status !== "expired") ||
    typeof value.createdBy !== "string" ||
    !isNullableString(value.redeemedBy) ||
    !isNullableString(value.redeemedByName) ||
    !(value.redeemedAt === null || isDate(value.redeemedAt)) ||
    !isNullableString(value.revokedBy) ||
    !isNullableString(value.revokedByName) ||
    !isNullableString(value.revokedByEmail) ||
    !(value.revokedAt === null || isDate(value.revokedAt)) ||
    !isDate(value.createdAt)
  ) {
    throw new Error("A redeem code record was invalid.");
  }
  return {
    id: value.id,
    suffix: value.suffix,
    status: value.status,
    createdBy: value.createdBy,
    createdByName: parseNullableString(value.createdByName, "createdByName"),
    createdByEmail: parseNullableString(value.createdByEmail, "createdByEmail"),
    redeemedBy: value.redeemedBy,
    redeemedByName: value.redeemedByName,
    redeemedAt: value.redeemedAt,
    revokedBy: value.revokedBy,
    revokedByName: value.revokedByName,
    revokedByEmail: value.revokedByEmail,
    revokedAt: value.revokedAt,
    createdAt: value.createdAt,
  };
}
