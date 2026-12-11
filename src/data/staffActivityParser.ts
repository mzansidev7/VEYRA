export type ActivityRange = { from: string; to: string };
export type ActivityKind = "likes" | "matches" | "visitors" | "video";

export type ActivityQueueRow = {
  kind: ActivityKind;
  id: string;
  firstUserId: string;
  firstUserName: string;
  secondUserId: string;
  secondUserName: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  firstViewedAt: string | null;
  visitCount: number | null;
  connectedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  endReason: string | null;
};

export type ActivityDashboardSeries = {
  date: string;
  likesSent: number;
  likesReceived: number;
  matches: number;
  profileVisitorRecords: number;
  videoSessions: number;
  activeMembers: number;
};

export type ActivityDashboard = {
  generatedAt: string;
  dateRange: ActivityRange;
  current: {
    likesSent: number;
    likesReceived: number;
    matches: number;
    activeMatches: number;
    videoSessions: number;
    videoAccepted: number;
    videoConnected: number;
    videoCompleted: number;
    videoNotConnected: number;
    averageVideoDurationSeconds: number | null;
    videoAcceptanceRate: number | null;
    videoConnectionRate: number | null;
    activeMembers: number;
  };
  previous: {
    likesSent: number;
    likesReceived: number;
    matches: number;
    videoSessions: number;
    videoConnected: number;
    videoCompleted: number;
  };
  lifetimeVisitors: {
    recordedVisits: number;
    uniqueVisitorProfiles: number;
  };
  today: { newLikes: number; newMatches: number };
  series: ActivityDashboardSeries[];
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown, field: string): JsonRecord {
  if (!isRecord(value)) throw new Error(`Activity data is invalid: ${field}.`);
  return value;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Activity data is invalid: ${field}.`);
  }
  return value;
}

function nullableString(value: unknown, field: string): string | null {
  return value === null ? null : requiredString(value, field);
}

function requiredCount(value: unknown, field: string): number {
  const count = typeof value === "string" ? Number(value) : value;
  if (
    typeof count !== "number" ||
    !Number.isSafeInteger(count) ||
    count < 0
  ) {
    throw new Error(`Activity data is invalid: ${field}.`);
  }
  return count;
}

function nullableNumber(value: unknown, field: string): number | null {
  if (value === null) return null;
  const number = typeof value === "string" ? Number(value) : value;
  if (
    typeof number !== "number" ||
    !Number.isFinite(number) ||
    number < 0
  ) {
    throw new Error(`Activity data is invalid: ${field}.`);
  }
  return number;
}

function parseSeries(value: unknown): ActivityDashboardSeries[] {
  if (!Array.isArray(value)) {
    throw new Error("Activity dashboard series is invalid.");
  }
  return value.map((entry, index) => {
    const item = record(entry, `series[${index}]`);
    return {
      date: requiredString(item.date, `series[${index}].date`),
      likesSent: requiredCount(item.likes_sent, `series[${index}].likes_sent`),
      likesReceived: requiredCount(
        item.likes_received,
        `series[${index}].likes_received`,
      ),
      matches: requiredCount(item.matches, `series[${index}].matches`),
      profileVisitorRecords: requiredCount(
        item.profile_visitor_records,
        `series[${index}].profile_visitor_records`,
      ),
      videoSessions: requiredCount(
        item.video_sessions,
        `series[${index}].video_sessions`,
      ),
      activeMembers: requiredCount(
        item.active_members,
        `series[${index}].active_members`,
      ),
    };
  });
}

export function parseActivityDashboard(value: unknown): ActivityDashboard {
  const payload = record(value, "dashboard");
  const current = record(payload.current, "current");
  const previous = record(payload.previous, "previous");
  const visitors = record(payload.lifetime_visitors, "lifetime_visitors");
  const today = record(payload.today, "today");
  const dateRange = record(payload.date_range, "date_range");

  return {
    generatedAt: requiredString(payload.generated_at, "generated_at"),
    dateRange: {
      from: requiredString(dateRange.from, "date_range.from"),
      to: requiredString(dateRange.to, "date_range.to"),
    },
    current: {
      likesSent: requiredCount(current.likes_sent, "current.likes_sent"),
      likesReceived: requiredCount(
        current.likes_received,
        "current.likes_received",
      ),
      matches: requiredCount(current.matches, "current.matches"),
      activeMatches: requiredCount(
        current.active_matches,
        "current.active_matches",
      ),
      videoSessions: requiredCount(
        current.video_sessions,
        "current.video_sessions",
      ),
      videoAccepted: requiredCount(
        current.video_accepted,
        "current.video_accepted",
      ),
      videoConnected: requiredCount(
        current.video_connected,
        "current.video_connected",
      ),
      videoCompleted: requiredCount(
        current.video_completed,
        "current.video_completed",
      ),
      videoNotConnected: requiredCount(
        current.video_not_connected,
        "current.video_not_connected",
      ),
      averageVideoDurationSeconds: nullableNumber(
        current.average_video_duration_seconds,
        "current.average_video_duration_seconds",
      ),
      videoAcceptanceRate: nullableNumber(
        current.video_acceptance_rate,
        "current.video_acceptance_rate",
      ),
      videoConnectionRate: nullableNumber(
        current.video_connection_rate,
        "current.video_connection_rate",
      ),
      activeMembers: requiredCount(
        current.active_members,
        "current.active_members",
      ),
    },
    previous: {
      likesSent: requiredCount(previous.likes_sent, "previous.likes_sent"),
      likesReceived: requiredCount(
        previous.likes_received,
        "previous.likes_received",
      ),
      matches: requiredCount(previous.matches, "previous.matches"),
      videoSessions: requiredCount(
        previous.video_sessions,
        "previous.video_sessions",
      ),
      videoConnected: requiredCount(
        previous.video_connected,
        "previous.video_connected",
      ),
      videoCompleted: requiredCount(
        previous.video_completed,
        "previous.video_completed",
      ),
    },
    lifetimeVisitors: {
      recordedVisits: requiredCount(
        visitors.recorded_visits,
        "lifetime_visitors.recorded_visits",
      ),
      uniqueVisitorProfiles: requiredCount(
        visitors.unique_visitor_profiles,
        "lifetime_visitors.unique_visitor_profiles",
      ),
    },
    today: {
      newLikes: requiredCount(today.new_likes, "today.new_likes"),
      newMatches: requiredCount(today.new_matches, "today.new_matches"),
    },
    series: parseSeries(payload.series),
  };
}

export function parseActivityQueue(value: unknown): {
  rows: ActivityQueueRow[];
  total: number;
} {
  const payload = record(value, "activity queue");
  if (!Array.isArray(payload.rows)) {
    throw new Error("Activity queue returned invalid rows.");
  }
  const rows = payload.rows.map((entry, index): ActivityQueueRow => {
    const item = record(entry, `rows[${index}]`);
    const kind = item.kind;
    if (
      kind !== "likes" &&
      kind !== "matches" &&
      kind !== "visitors" &&
      kind !== "video"
    ) {
      throw new Error(`Activity row kind is invalid at row ${index + 1}.`);
    }
    return {
      kind,
      id: requiredString(item.id, `rows[${index}].id`),
      firstUserId: requiredString(
        item.first_user_id,
        `rows[${index}].first_user_id`,
      ),
      firstUserName: requiredString(
        item.first_user_name,
        `rows[${index}].first_user_name`,
      ),
      secondUserId: requiredString(
        item.second_user_id,
        `rows[${index}].second_user_id`,
      ),
      secondUserName: requiredString(
        item.second_user_name,
        `rows[${index}].second_user_name`,
      ),
      status: requiredString(item.status, `rows[${index}].status`),
      createdAt: requiredString(item.created_at, `rows[${index}].created_at`),
      updatedAt: requiredString(item.updated_at, `rows[${index}].updated_at`),
      firstViewedAt: nullableString(
        item.first_viewed_at,
        `rows[${index}].first_viewed_at`,
      ),
      visitCount: item.visit_count === null
        ? null
        : requiredCount(item.visit_count, `rows[${index}].visit_count`),
      connectedAt: nullableString(
        item.connected_at,
        `rows[${index}].connected_at`,
      ),
      endedAt: nullableString(item.ended_at, `rows[${index}].ended_at`),
      durationSeconds: nullableNumber(
        item.duration_seconds,
        `rows[${index}].duration_seconds`,
      ),
      endReason: nullableString(item.end_reason, `rows[${index}].end_reason`),
    };
  });
  return { rows, total: requiredCount(payload.total, "total") };
}
