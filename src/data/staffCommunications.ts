import { supabaseClient } from "../lib/supabaseClient";

export type NotificationCampaignStatus =
  | "draft"
  | "scheduled"
  | "queued"
  | "dispatching"
  | "sent"
  | "partial"
  | "failed"
  | "cancelled";
export type NotificationCampaignType = "announcement" | "promotion";
export type NotificationPlatform = "android" | "ios";
export type NotificationAudience = {
  filters: {
    accountStatus: "all" | "active" | "suspended";
    verificationStatus: "all" | "verified" | "pending" | "rejected" | "not_started";
    activity: "all" | "active_30d" | "inactive_30d";
  };
};
export type NotificationCampaignInput = {
  name: string;
  title: string;
  body: string;
  campaignType: NotificationCampaignType;
  audience: NotificationAudience;
  includeInApp: boolean;
  includePush: boolean;
  platforms: NotificationPlatform[];
};
export type NotificationCampaignSummary = {
  id: string;
  name: string;
  title: string;
  campaignType: NotificationCampaignType;
  status: NotificationCampaignStatus;
  audienceSize: number;
  eligibleRecipients: number;
  scheduledFor: string | null;
  createdAt: string;
};
export type NotificationTemplate = {
  id: string;
  name: string;
  title: string;
  body: string;
  campaignType: NotificationCampaignType;
  archivedAt: string | null;
};
export type NotificationCampaignDashboard = {
  campaignsTotal: number;
  providerAcceptances: number;
  receiptSuccesses: number;
  failedAttempts: number;
  pendingAttempts: number;
  scheduledCampaigns: number;
  runningCampaigns: number;
  recent: NotificationCampaignSummary[];
};
export type NotificationAudienceEstimate = {
  matchedAudience: number;
  eligibleRecipients: number;
  eligibleDevices: number;
};
export type NotificationCampaignMetrics = {
  inAppCreated: number;
  inAppFailed: number;
  pushPending: number;
  pushAccepted: number;
  pushReceiptOk: number;
  pushReceiptUnavailable: number;
  pushFailed: number;
  pushSkipped: number;
  pushAttempts: number;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCampaignType(value: unknown): value is NotificationCampaignType {
  return value === "announcement" || value === "promotion";
}

function isCampaignStatus(value: unknown): value is NotificationCampaignStatus {
  return (
    value === "draft" ||
    value === "scheduled" ||
    value === "queued" ||
    value === "dispatching" ||
    value === "sent" ||
    value === "partial" ||
    value === "failed" ||
    value === "cancelled"
  );
}

function count(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Notification service returned an invalid ${label}.`);
  }
  return value;
}

function parseCampaign(value: unknown): NotificationCampaignSummary {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    (value.title !== undefined && typeof value.title !== "string") ||
    !isCampaignType(value.campaign_type) ||
    !isCampaignStatus(value.status) ||
    typeof value.created_at !== "string" ||
    (value.scheduled_for !== undefined &&
      value.scheduled_for !== null &&
      typeof value.scheduled_for !== "string")
  ) {
    throw new Error("Notification service returned an invalid campaign.");
  }
  return {
    id: value.id,
    name: value.name,
    title: typeof value.title === "string" ? value.title : value.name,
    campaignType: value.campaign_type,
    status: value.status,
    audienceSize: count(value.audience_size, "audience size"),
    eligibleRecipients: count(value.eligible_recipients, "eligible recipient count"),
    scheduledFor:
      typeof value.scheduled_for === "string" ? value.scheduled_for : null,
    createdAt: value.created_at,
  };
}

function getClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff communications.");
  }
  return supabaseClient;
}

async function call(
  operation: string,
  input: JsonRecord = {},
): Promise<JsonRecord> {
  const { data, error } = await getClient().functions.invoke(
    "notification-management",
    { body: { operation, ...input } },
  );
  if (error) {
    let message = error.message;
    if (error.context instanceof Response) {
      try {
        const body: unknown = await error.context.clone().json();
        if (isRecord(body) && typeof body.error === "string") {
          message = body.error;
        }
      } catch {
        // Keep the SDK error when the response is not JSON.
      }
    }
    throw new Error(`Notification operation failed: ${message}`);
  }
  if (!isRecord(data)) {
    throw new Error("Notification service returned an invalid response.");
  }
  return data;
}

export async function getNotificationCampaignDashboard(): Promise<NotificationCampaignDashboard> {
  const result = await call("dashboard");
  const value = result.dashboard;
  if (!isRecord(value) || !Array.isArray(value.recent)) {
    throw new Error("Notification dashboard returned an invalid response.");
  }
  return {
    campaignsTotal: count(value.campaigns_total, "campaign total"),
    providerAcceptances: count(value.provider_acceptances, "provider acceptances"),
    receiptSuccesses: count(value.receipt_successes, "successful receipts"),
    failedAttempts: count(value.failed_attempts, "failed attempts"),
    pendingAttempts: count(value.pending_attempts, "pending attempts"),
    scheduledCampaigns: count(value.scheduled_campaigns, "scheduled campaigns"),
    runningCampaigns: count(value.running_campaigns, "running campaigns"),
    recent: value.recent.map(parseCampaign),
  };
}

export async function getNotificationCampaigns(
  status?: "scheduled",
): Promise<NotificationCampaignSummary[]> {
  const result = await call("list-campaigns", {
    limit: 50,
    ...(status ? { status } : {}),
  });
  if (!Array.isArray(result.campaigns)) {
    throw new Error("Notification campaign list returned an invalid response.");
  }
  return result.campaigns.map(parseCampaign);
}

export async function estimateNotificationAudience(
  input: NotificationCampaignInput,
): Promise<NotificationAudienceEstimate> {
  const result = await call("estimate-audience", {
    audience: input.audience,
    campaignType: input.campaignType,
    includeInApp: input.includeInApp,
    includePush: input.includePush,
    platforms: input.platforms,
  });
  return {
    matchedAudience: count(result.matchedAudience, "matched audience"),
    eligibleRecipients: count(result.eligibleRecipients, "eligible recipients"),
    eligibleDevices: count(result.eligibleDevices, "eligible devices"),
  };
}

export async function createNotificationCampaign(
  input: NotificationCampaignInput,
  options: {
    mode: "draft" | "now" | "scheduled";
    confirmed: boolean;
    idempotencyKey: string;
    scheduledFor?: string;
  },
): Promise<NotificationCampaignSummary> {
  const result = await call("create-campaign", {
    ...input,
    ...options,
  });
  return parseCampaign(result.campaign);
}

export async function duplicateNotificationCampaign(
  campaignId: string,
): Promise<NotificationCampaignSummary> {
  const result = await call("duplicate-campaign", { campaignId });
  return parseCampaign(result.campaign);
}

export async function cancelNotificationCampaign(campaignId: string): Promise<void> {
  await call("cancel-campaign", { campaignId });
}

export async function getNotificationTemplates(): Promise<NotificationTemplate[]> {
  const result = await call("list-templates");
  if (!Array.isArray(result.templates)) {
    throw new Error("Notification template list returned an invalid response.");
  }
  return result.templates.map((value, index) => {
    if (
      !isRecord(value) ||
      typeof value.id !== "string" ||
      typeof value.name !== "string" ||
      typeof value.title !== "string" ||
      typeof value.body !== "string" ||
      !isCampaignType(value.campaign_type) ||
      (value.archived_at !== null && typeof value.archived_at !== "string")
    ) {
      throw new Error(`Notification template is invalid at row ${index + 1}.`);
    }
    return {
      id: value.id,
      name: value.name,
      title: value.title,
      body: value.body,
      campaignType: value.campaign_type,
      archivedAt: value.archived_at,
    };
  });
}

export async function getNotificationCampaignMetrics(
  campaignId: string,
): Promise<NotificationCampaignMetrics> {
  const result = await call("campaign-metrics", { campaignId });
  const value = result.metrics;
  if (!isRecord(value)) {
    throw new Error("Notification campaign report returned an invalid response.");
  }
  return {
    inAppCreated: count(value.in_app_created, "in-app notifications"),
    inAppFailed: count(value.in_app_failed, "in-app failures"),
    pushPending: count(value.push_pending, "pending push deliveries"),
    pushAccepted: count(value.push_accepted, "accepted push deliveries"),
    pushReceiptOk: count(value.push_receipt_ok, "successful push receipts"),
    pushReceiptUnavailable: count(
      value.push_receipt_unavailable,
      "unavailable push receipts",
    ),
    pushFailed: count(value.push_failed, "failed push deliveries"),
    pushSkipped: count(value.push_skipped, "skipped push deliveries"),
    pushAttempts: count(value.push_attempts, "push attempts"),
  };
}

export async function saveNotificationTemplate(input: {
  name: string;
  campaignType: NotificationCampaignType;
  title: string;
  body: string;
}): Promise<void> {
  await call("save-template", input);
}

export async function archiveNotificationTemplate(templateId: string): Promise<void> {
  await call("archive-template", { templateId });
}
