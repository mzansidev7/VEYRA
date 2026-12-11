import { supabaseClient } from "../lib/supabaseClient";
import {
  normalizeDailyFiveReplacementSummary,
  type DailyFiveReplacementSummary,
} from "./dailyFiveReplacementResponse";
import { isValidDiscoveryRadiusKm } from "./discoveryRadius";

export type DiscoveryAction = "like" | "superlike" | "priority_like" | "pass";

export type CompatibilityBreakdown = {
  version: number;
  relationshipIntentions: number | null;
  coreValues: number | null;
  lifestyle: number | null;
  datingDNA: number | null;
  sharedInterests: number | null;
  communication: number | null;
};

export type DiscoveryPerson = {
  id: string;
  accountCreatedAt?: string;
  recommendationId?: string;
  name: string;
  gender?: string | null;
  age: number | null;
  city: string | null;
  occupation: string;
  bio: string;
  interests: string[];
  intentions: string[];
  image: string | null;
  photos?: string[];
  identityVerified: boolean;
  compatibilityScore: number | null;
  compatibilityConfidence: number | null;
  compatibilityBreakdown: CompatibilityBreakdown | null;
  compatibilityUnavailable: boolean;
  distanceKm: number | null;
  outOfRadius: boolean;
  action?: "like" | "superlike" | "priority_like";
};

export type LikeStatus = "pending" | "matched";

export type LikeRecord = {
  id: string;
  person: DiscoveryPerson;
  createdAt: string;
  status: LikeStatus;
  priority?: boolean;
};

export type MatchRecord = {
  id: string;
  person: DiscoveryPerson;
  createdAt: string;
  lastActivityAt: string;
};

export type ProfileVisitorRecord = {
  id: string;
  person: DiscoveryPerson;
  firstViewedAt: string;
  viewedAt: string;
  hasActiveMatch: boolean;
};

export type LikesFeed = {
  incomingAccess: boolean;
  incoming: LikeRecord[];
  sent: LikeRecord[];
  matches: MatchRecord[];
};

export type ProfileVisitorsFeed = {
  visitors: ProfileVisitorRecord[];
  hasOlderHistory: boolean;
};

export type DailyFiveFeed = {
  recommendations: DiscoveryPerson[];
  likes: DiscoveryPerson[];
  selectedCount: number;
  exploredCount: number;
  expiresAt: string;
};

export type DailyFiveReplacementResult = DailyFiveReplacementSummary & {
  feed: DailyFiveFeed | null;
};

export type ExploreFeed = {
  profiles: DiscoveryPerson[];
  remainingDecisions: number | null;
  dailyLimit: number | null;
  unlimitedDecisions: boolean;
  outOfRadius: boolean;
  emptyReason: ExploreEmptyReason | null;
  hasBeyondRadius: boolean;
  resetAt: string;
};

export type ExploreEmptyReason =
  | "location_unavailable"
  | "outside_radius"
  | "no_filter_matches"
  | "decisions_exhausted"
  | "new_profiles_unavailable";

export async function getLikesFeed(): Promise<LikesFeed> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "daily-discovery",
    {
      body: {
        operation: "likes-feed",
        timezone: getLocalTimezone(),
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not load Likes: ${await getFunctionErrorMessage(error)}`,
    );
  }
  return normalizeLikesFeed(data);
}

export async function getProfileVisitors(): Promise<ProfileVisitorsFeed> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "daily-discovery",
    {
      body: {
        operation: "profile-visitors-feed",
        timezone: getLocalTimezone(),
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not load profile visitors: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (
    !isRecord(data) ||
    !Array.isArray(data.visitors) ||
    typeof data.has_older_history !== "boolean"
  ) {
    throw new Error("The profile visitors response was invalid.");
  }
  const visitors = data.visitors.map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.visitor_id !== "string" ||
      typeof entry.first_viewed_at !== "string" ||
      Number.isNaN(Date.parse(entry.first_viewed_at)) ||
      typeof entry.viewed_at !== "string" ||
      Number.isNaN(Date.parse(entry.viewed_at)) ||
      typeof entry.active_match !== "boolean"
    ) {
      throw new Error("A profile visitor in the response was invalid.");
    }
    const person = normalizePeople([entry], false)[0];
    if (person.id !== entry.visitor_id) {
      throw new Error("A profile visitor identity did not match its profile.");
    }
    return {
      id: entry.visitor_id,
      person,
      firstViewedAt: entry.first_viewed_at,
      viewedAt: entry.viewed_at,
      hasActiveMatch: entry.active_match,
    };
  });
  return {
    visitors,
    hasOlderHistory: data.has_older_history,
  };
}

export async function respondToProfileVisitor(
  visitorId: string,
  action: "like" | "pass",
): Promise<{ matched: boolean }> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "daily-discovery",
    {
      body: {
        operation: "profile-visitor-decision",
        visitorId,
        action,
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not save your visitor response: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (
    !isRecord(data) ||
    data.success !== true ||
    typeof data.matched !== "boolean" ||
    (data.action !== "like" &&
      data.action !== "pass" &&
      data.action !== "message")
  ) {
    throw new Error("The visitor response was invalid.");
  }
  return { matched: data.matched };
}

export async function recordProfileView(targetUserId: string): Promise<void> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "daily-discovery",
    {
      body: {
        operation: "record-profile-view",
        targetUserId,
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not record this profile visit: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || data.success !== true || typeof data.recorded !== "boolean") {
    throw new Error("The profile visit response was invalid.");
  }
}

export async function respondToReceivedLike(
  senderId: string,
  action: "like" | "pass",
): Promise<{ matched: boolean }> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "daily-discovery",
    {
      body: {
        operation: "received-like-decision",
        senderId,
        action,
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not save your response: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (
    !isRecord(data) ||
    data.success !== true ||
    typeof data.matched !== "boolean"
  ) {
    throw new Error("The incoming-like response was invalid.");
  }
  return { matched: data.matched };
}

export async function getDailyFiveFeed(): Promise<DailyFiveFeed> {
  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke<unknown>(
    "daily-discovery",
    {
      body: {
        operation: "feed",
        timezone: getLocalTimezone(),
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not load Daily 5: ${await getFunctionErrorMessage(error)}`,
    );
  }
  return normalizeDailyFiveFeed(data);
}

export async function saveDailyFiveDecision(
  recommendationId: string,
  action: DiscoveryAction,
): Promise<void> {
  const { error } = await getSupabaseClient().functions.invoke(
    "daily-discovery",
    {
      body: {
        operation: "decide",
        recommendationId,
        action,
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not save your decision: ${await getFunctionErrorMessage(error)}`,
    );
  }
}

export async function replaceDailyFiveRecommendation(
  recommendationId: string,
  requestId: string,
): Promise<DailyFiveReplacementResult> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "daily-discovery",
    {
      body: {
        operation: "replace-daily-five",
        recommendationId,
        requestId,
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not replace this Daily 5 profile: ${await getFunctionErrorMessage(error)}`,
    );
  }
  const summary = normalizeDailyFiveReplacementSummary(data, requestId);
  if (!isRecord(data)) {
    throw new Error("The Daily 5 replacement response was invalid.");
  }
  if (summary.feedStatus === "unavailable") {
    if (data.feed !== null) {
      throw new Error("The Daily 5 replacement response was invalid.");
    }
    return { ...summary, feed: null };
  }
  if (data.feed === null || summary.recoveryRequired) {
    throw new Error("The Daily 5 replacement response was invalid.");
  }
  return { ...summary, feed: normalizeDailyFiveFeed(data.feed) };
}

export async function getExploreFeed(
  radiusKm: number,
  intention: string | null,
): Promise<ExploreFeed> {
  if (!isValidDiscoveryRadiusKm(radiusKm)) {
    throw new Error(
      "Explore radius must be Anywhere or a 5 km increment between 5 and 500 km.",
    );
  }

  const { data, error } = await getSupabaseClient()
    .functions.invoke<unknown>("daily-discovery", {
      body: {
        operation: "explore-feed",
        timezone: getLocalTimezone(),
        radiusKm,
        intention,
      },
    });
  if (error) {
    throw new Error(
      `Could not load Explore: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data)) {
    throw new Error(
      "The Explore feed response was invalid (expected a JSON object).",
    );
  }
  const unlimitedDecisions =
    data.remaining_decisions === null && data.daily_limit === null;
  const finiteDecisions =
    typeof data.remaining_decisions === "number" &&
    Number.isInteger(data.remaining_decisions) &&
    data.remaining_decisions >= 0 &&
    data.remaining_decisions <= 20 &&
    data.daily_limit === 20;
  const invalidFields: string[] = [];
  if (!unlimitedDecisions && !finiteDecisions) {
    invalidFields.push("remaining_decisions/daily_limit");
  }
  if (typeof data.out_of_radius !== "boolean") {
    invalidFields.push("out_of_radius");
  }
  if (
    typeof data.reset_at !== "string" ||
    Number.isNaN(Date.parse(data.reset_at))
  ) {
    invalidFields.push("reset_at");
  }
  if (!Array.isArray(data.profiles)) invalidFields.push("profiles");
  if (invalidFields.length > 0) {
    throw new Error(
      `The Explore feed response was invalid: ${invalidFields.join(", ")}.`,
    );
  }
  const response = data as Record<string, unknown> & {
    profiles: unknown[];
    remaining_decisions: number | null;
    daily_limit: number | null;
    out_of_radius: boolean;
    reset_at: string;
    empty_reason?: unknown;
    has_beyond_radius?: unknown;
  };
  const emptyReason = response.empty_reason;
  if (
    emptyReason !== undefined &&
    emptyReason !== null &&
    !isExploreEmptyReason(emptyReason)
  ) {
    throw new Error("The Explore empty-state reason was invalid.");
  }
  if (
    response.has_beyond_radius !== undefined &&
    typeof response.has_beyond_radius !== "boolean"
  ) {
    throw new Error("The Explore radius availability was invalid.");
  }
  return {
    profiles: response.out_of_radius
      ? []
      : normalizePeople(response.profiles, false, false),
    remainingDecisions: response.remaining_decisions,
    dailyLimit: response.daily_limit,
    unlimitedDecisions,
    outOfRadius: response.out_of_radius,
    emptyReason: isExploreEmptyReason(emptyReason)
      ? emptyReason
      : response.out_of_radius
        ? "outside_radius"
        : null,
    hasBeyondRadius: response.has_beyond_radius === true,
    resetAt: response.reset_at,
  };
}

export async function saveExploreDecision(
  targetUserId: string,
  action: DiscoveryAction,
  radiusKm: number,
  intention: string | null,
): Promise<number | null> {
  if (!isValidDiscoveryRadiusKm(radiusKm)) {
    throw new Error(
      "Explore radius must be Anywhere or a 5 km increment between 5 and 500 km.",
    );
  }

  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "daily-discovery",
    {
      body: {
        operation: "explore-decide",
        targetUserId,
        action,
        timezone: getLocalTimezone(),
        radiusKm,
        intention,
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not save your Explore decision: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data)) {
    throw new Error("The Explore decision response was invalid.");
  }
  const remaining = data.remaining_decisions;
  if (
    remaining !== null &&
    (typeof remaining !== "number" ||
      !Number.isInteger(remaining) ||
      remaining < 0 ||
      remaining > 20)
  ) {
    throw new Error("The Explore decision response was invalid.");
  }
  return remaining;
}

function normalizeDailyFiveFeed(value: unknown): DailyFiveFeed {
  if (!isRecord(value)) {
    throw new Error("The Daily 5 response was invalid.");
  }
  const recommendations = normalizePeople(value.recommendations, true);
  const likes = normalizePeople(value.likes, false);
  const selectedCount = requireCount(value.selected_count);
  const exploredCount = requireCount(value.explored_count);
  if (
    typeof value.expires_at !== "string" ||
    Number.isNaN(Date.parse(value.expires_at))
  ) {
    throw new Error("The Daily 5 renewal time was invalid.");
  }
  return {
    recommendations,
    likes,
    selectedCount,
    exploredCount,
    expiresAt: value.expires_at,
  };
}

function normalizeLikesFeed(value: unknown): LikesFeed {
  if (
    !isRecord(value) ||
    typeof value.incoming_access !== "boolean" ||
    !Array.isArray(value.incoming) ||
    !Array.isArray(value.sent) ||
    !Array.isArray(value.matches)
  ) {
    throw new Error("The Likes response was invalid.");
  }
  return {
    incomingAccess: value.incoming_access,
    incoming: value.incoming.map((entry) => normalizeLikeRecord(entry)),
    sent: value.sent.map((entry) => normalizeLikeRecord(entry)),
    matches: value.matches.map((entry) => normalizeMatchRecord(entry)),
  };
}

function normalizeLikeRecord(value: unknown): LikeRecord {
  if (
    !isRecord(value) ||
    typeof value.like_id !== "string" ||
    (value.status !== "pending" && value.status !== "matched") ||
    (value.priority !== undefined && typeof value.priority !== "boolean") ||
    typeof value.created_at !== "string" ||
    Number.isNaN(Date.parse(value.created_at))
  ) {
    throw new Error("A like in the Likes response was invalid.");
  }
  return {
    id: value.like_id,
    person: normalizePeople([value], false)[0],
    createdAt: value.created_at,
    status: value.status,
    priority: value.priority === true,
  };
}

function normalizeMatchRecord(value: unknown): MatchRecord {
  const lastActivityAt =
    isRecord(value) ? (value.last_activity_at ?? value.created_at) : undefined;
  if (
    !isRecord(value) ||
    typeof value.match_id !== "string" ||
    value.status !== "active" ||
    typeof value.created_at !== "string" ||
    Number.isNaN(Date.parse(value.created_at)) ||
    typeof lastActivityAt !== "string" ||
    Number.isNaN(Date.parse(lastActivityAt))
  ) {
    throw new Error("A match in the Likes response was invalid.");
  }
  return {
    id: value.match_id,
    person: normalizePeople([value], false)[0],
    createdAt: value.created_at,
    lastActivityAt,
  };
}

function normalizePeople(
  value: unknown,
  requireRecommendationId: boolean,
  outOfRadius = false,
): DiscoveryPerson[] {
  if (!Array.isArray(value)) {
    throw new Error("The profile list in the Daily 5 response was invalid.");
  }
  return value.map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.candidate_id !== "string" ||
      typeof entry.nickname !== "string" ||
      (entry.gender !== undefined &&
        entry.gender !== null &&
        typeof entry.gender !== "string") ||
      (entry.account_created_at !== undefined &&
        (typeof entry.account_created_at !== "string" ||
          Number.isNaN(Date.parse(entry.account_created_at)))) ||
      (entry.age !== null && typeof entry.age !== "number") ||
      (entry.city !== null && typeof entry.city !== "string") ||
      typeof entry.bio !== "string" ||
      typeof entry.occupation !== "string" ||
      !isStringArray(entry.interests) ||
      !isStringArray(entry.intentions) ||
      (entry.image !== null && typeof entry.image !== "string") ||
      (entry.photos !== undefined && !isStringArray(entry.photos)) ||
      typeof entry.identity_verified !== "boolean" ||
      !isOptionalScore(entry.compatibility_score) ||
      !isOptionalScore(entry.compatibility_confidence)
    ) {
      throw new Error("A profile in the Daily 5 response was invalid.");
    }
    if (
      entry.distance_km !== undefined &&
      entry.distance_km !== null &&
      (typeof entry.distance_km !== "number" ||
        !Number.isInteger(entry.distance_km) ||
        entry.distance_km < 0)
    ) {
      throw new Error(
        "A profile distance in the Discovery response was invalid.",
      );
    }
    const compatibilityBreakdown = normalizeCompatibilityBreakdown(
      entry.compatibility_breakdown,
    );
    const photos = isStringArray(entry.photos) ? entry.photos : undefined;
    const compatibilityAvailable =
      entry.compatibility_score !== null &&
      entry.compatibility_confidence !== null &&
      compatibilityBreakdown !== null;

    if (
      requireRecommendationId &&
      typeof entry.recommendation_id !== "string"
    ) {
      throw new Error("A Daily 5 recommendation ID was missing.");
    }
    if (
      entry.action !== undefined &&
      entry.action !== "like" &&
      entry.action !== "superlike" &&
      entry.action !== "priority_like"
    ) {
      throw new Error("A saved Discovery action was invalid.");
    }

    return {
      id: entry.candidate_id,
      accountCreatedAt:
        typeof entry.account_created_at === "string"
          ? entry.account_created_at
          : undefined,
      recommendationId:
        typeof entry.recommendation_id === "string"
          ? entry.recommendation_id
          : undefined,
      name: entry.nickname,
      gender: typeof entry.gender === "string" ? entry.gender : null,
      age: entry.age,
      city: entry.city,
      occupation: entry.occupation,
      bio: entry.bio,
      interests: entry.interests,
      intentions: entry.intentions,
      image: entry.image,
      photos,
      identityVerified: entry.identity_verified,
      compatibilityScore: compatibilityAvailable
        ? entry.compatibility_score
        : null,
      compatibilityConfidence: compatibilityAvailable
        ? entry.compatibility_confidence
        : null,
      compatibilityBreakdown: compatibilityAvailable
        ? compatibilityBreakdown
        : null,
      compatibilityUnavailable:
        entry.compatibility_score !== null && !compatibilityAvailable,
      distanceKm:
        typeof entry.distance_km === "number" ? entry.distance_km : null,
      outOfRadius,
      action: entry.action,
    };
  });
}

function normalizeCompatibilityBreakdown(
  value: unknown,
): CompatibilityBreakdown | null {
  if (value === null) return null;
  if (
    !isRecord(value) ||
    typeof value.version !== "number" ||
    !Number.isInteger(value.version) ||
    value.version < 1 ||
    !isOptionalScore(value.relationship_intentions) ||
    !isOptionalScore(value.core_values) ||
    !isOptionalScore(value.lifestyle) ||
    !isOptionalScore(value.dating_dna) ||
    !isOptionalScore(value.shared_interests) ||
    !isOptionalScore(value.communication)
  ) {
    return null;
  }
  return {
    version: value.version,
    relationshipIntentions: value.relationship_intentions,
    coreValues: value.core_values,
    lifestyle: value.lifestyle,
    datingDNA: value.dating_dna,
    sharedInterests: value.shared_interests,
    communication: value.communication,
  };
}

function requireCount(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 5
  ) {
    throw new Error("The Daily 5 count was invalid.");
  }
  return value;
}

function isOptionalScore(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= 100)
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isExploreEmptyReason(value: unknown): value is ExploreEmptyReason {
  return (
    value === "location_unavailable" ||
    value === "outside_radius" ||
    value === "no_filter_matches" ||
    value === "decisions_exhausted" ||
    value === "new_profiles_unavailable"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function getFunctionErrorMessage(error: {
  message: string;
  context?: unknown;
}): Promise<string> {
  if (isResponseLike(error.context)) {
    const body = await error.context.clone().text().catch(() => "");
    if (body) {
      try {
        const parsed: unknown = JSON.parse(body);
        if (isRecord(parsed) && typeof parsed.error === "string") {
          return parsed.error;
        }
        if (isRecord(parsed) && typeof parsed.message === "string") {
          return `HTTP ${error.context.status}: ${parsed.message}`;
        }
      } catch {
        return `HTTP ${error.context.status}: ${body.slice(0, 500)}`;
      }
      return `HTTP ${error.context.status}: ${body.slice(0, 500)}`;
    }
    return `HTTP ${error.context.status}: ${error.message}`;
  }
  return error.message;
}

function isResponseLike(
  value: unknown,
): value is Response & { clone: () => Response; text: () => Promise<string> } {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    typeof value.status === "number" &&
    "clone" in value &&
    typeof value.clone === "function" &&
    "text" in value &&
    typeof value.text === "function"
  );
}

function getLocalTimezone(): string {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return timezone || "Africa/Johannesburg";
  } catch {
    return "Africa/Johannesburg";
  }
}

function getSupabaseClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured. Discovery is unavailable.");
  }
  return supabaseClient;
}
