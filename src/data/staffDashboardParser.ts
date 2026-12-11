export type StaffDashboardMetrics = {
  generated_at: string;
  overview: {
    total_members: number;
    registrations_today: number;
    registrations_this_week: number;
    registrations_this_month: number;
    verified_members: number | null;
    active_accounts: number;
    suspended_accounts: number;
    total_matches: number;
    new_reports_in_range: number | null;
  };
  engagement: {
    likes: number;
    matches: number;
    messages: number;
    video_discovery_sessions: number;
    tracked_members: number;
  };
  moderation: {
    pending_reports: number | null;
    resolved_reports: number | null;
    reported_messages_awaiting_moderation: number | null;
  };
  support: {
    open_tickets: number | null;
    pending_tickets: number | null;
    resolved_tickets: number | null;
  };
  member_activity: {
    daily_active_members: number;
    monthly_active_members: number | null;
  };
  recent_activity: {
    kind: "registration" | "report" | "support" | "verification" | "staff";
    label: string;
    occurred_at: string;
  }[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredCount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Staff dashboard data is invalid: ${field}.`);
  }
  return value;
}

function optionalCount(value: unknown, field: string): number | null {
  return value === null ? null : requiredCount(value, field);
}

function requiredRecord(
  value: unknown,
  field: string,
): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`Staff dashboard data is invalid: ${field}.`);
  }
  return value;
}

function requiredTimestamp(value: unknown, field: string): string {
  if (
    typeof value !== "string" ||
    !Number.isFinite(new Date(value).getTime())
  ) {
    throw new Error(`Staff dashboard data is invalid: ${field}.`);
  }
  return value;
}

export function parseStaffDashboardMetrics(
  value: unknown,
): StaffDashboardMetrics {
  const root = requiredRecord(value, "response");
  const overview = requiredRecord(root.overview, "overview");
  const engagement = requiredRecord(root.engagement, "engagement");
  const moderation = requiredRecord(root.moderation, "moderation");
  const support = requiredRecord(root.support, "support");
  const memberActivity = requiredRecord(
    root.member_activity,
    "member_activity",
  );
  if (!Array.isArray(root.recent_activity)) {
    throw new Error("Staff dashboard data is invalid: recent_activity.");
  }

  const recentActivity = root.recent_activity.map(
    (event, index): StaffDashboardMetrics["recent_activity"][number] => {
      if (
        !isRecord(event) ||
        (event.kind !== "registration" &&
          event.kind !== "report" &&
          event.kind !== "support" &&
          event.kind !== "verification" &&
          event.kind !== "staff") ||
        typeof event.label !== "string"
      ) {
        throw new Error(
          `Staff dashboard activity is invalid at row ${index + 1}.`,
        );
      }

      return {
        kind: event.kind,
        label: event.label,
        occurred_at: requiredTimestamp(
          event.occurred_at,
          `recent_activity[${index}].occurred_at`,
        ),
      };
    },
  );

  return {
    generated_at: requiredTimestamp(root.generated_at, "generated_at"),
    overview: {
      total_members: requiredCount(
        overview.total_members,
        "overview.total_members",
      ),
      registrations_today: requiredCount(
        overview.registrations_today,
        "overview.registrations_today",
      ),
      registrations_this_week: requiredCount(
        overview.registrations_this_week,
        "overview.registrations_this_week",
      ),
      registrations_this_month: requiredCount(
        overview.registrations_this_month,
        "overview.registrations_this_month",
      ),
      verified_members: optionalCount(
        overview.verified_members,
        "overview.verified_members",
      ),
      active_accounts: requiredCount(
        overview.active_accounts,
        "overview.active_accounts",
      ),
      suspended_accounts: requiredCount(
        overview.suspended_accounts,
        "overview.suspended_accounts",
      ),
      total_matches: requiredCount(
        overview.total_matches,
        "overview.total_matches",
      ),
      new_reports_in_range: optionalCount(
        overview.new_reports_in_range,
        "overview.new_reports_in_range",
      ),
    },
    engagement: {
      likes: requiredCount(engagement.likes, "engagement.likes"),
      matches: requiredCount(engagement.matches, "engagement.matches"),
      messages: requiredCount(engagement.messages, "engagement.messages"),
      video_discovery_sessions: requiredCount(
        engagement.video_discovery_sessions,
        "engagement.video_discovery_sessions",
      ),
      tracked_members: requiredCount(
        engagement.tracked_members,
        "engagement.tracked_members",
      ),
    },
    moderation: {
      pending_reports: optionalCount(
        moderation.pending_reports,
        "moderation.pending_reports",
      ),
      resolved_reports: optionalCount(
        moderation.resolved_reports,
        "moderation.resolved_reports",
      ),
      reported_messages_awaiting_moderation: optionalCount(
        moderation.reported_messages_awaiting_moderation,
        "moderation.reported_messages_awaiting_moderation",
      ),
    },
    support: {
      open_tickets: optionalCount(
        support.open_tickets,
        "support.open_tickets",
      ),
      pending_tickets: optionalCount(
        support.pending_tickets,
        "support.pending_tickets",
      ),
      resolved_tickets: optionalCount(
        support.resolved_tickets,
        "support.resolved_tickets",
      ),
    },
    member_activity: {
      daily_active_members: requiredCount(
        memberActivity.daily_active_members,
        "member_activity.daily_active_members",
      ),
      monthly_active_members: optionalCount(
        memberActivity.monthly_active_members,
        "member_activity.monthly_active_members",
      ),
    },
    recent_activity: recentActivity,
  };
}
