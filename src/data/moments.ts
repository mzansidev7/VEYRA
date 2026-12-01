import { randomUUID } from "expo-crypto";
import { readLocalFile } from "../lib/localFile";
import { supabaseClient } from "../lib/supabaseClient";

const MOMENTS_BUCKET = "moments";
const MAX_MOMENT_SIZE_BYTES = 25 * 1024 * 1024;
const MAX_MOMENT_CAPTION_LENGTH = 500;

export type MomentMediaType = "image" | "video" | "text";

export type MomentAudienceMode =
  | "everyone"
  | "matches"
  | "chosen"
  | "hide_from";

export type MomentAudienceMember = {
  userId: string;
  displayName: string;
};

export type MomentAudience = {
  mode: MomentAudienceMode;
  members: MomentAudienceMember[];
};

export type MomentAuthor = {
  authorId: string;
  displayName: string;
  avatarUrl: string | null;
  isOwn: boolean;
  momentCount: number;
  latestMomentAt: string;
};

export type Moment = {
  id: string;
  authorId: string;
  displayName: string;
  avatarUrl: string | null;
  mediaUrl: string | null;
  mediaHeaders: Record<string, string> | null;
  mediaType: MomentMediaType;
  caption: string;
  createdAt: string;
  expiresAt: string;
  audience: MomentAudience | null;
};

export type MomentReactionValue =
  | "heart"
  | "laugh"
  | "wow"
  | "celebrate"
  | "support";

export type MomentReaction = {
  value: MomentReactionValue;
  count: number;
  reactedByMe: boolean;
};

export type MomentViewerRecord = {
  displayName: string;
  avatarUrl: string | null;
  viewedAt: string;
};

export type LocalMomentAsset =
  | {
      uri: string;
      mediaType: "image" | "video";
      mimeType?: string | null;
    }
  | { mediaType: "text" };

export async function recordMomentView(momentId: string): Promise<void> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "moments",
    { body: { operation: "record-view", momentId } },
  );
  if (error) {
    throw new Error(
      `Could not record this Moment view: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || typeof data.recorded !== "boolean") {
    throw new Error("The Moment view response was invalid.");
  }
}

export async function getMomentReactions(
  momentId: string,
): Promise<MomentReaction[]> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "moments",
    { body: { operation: "reactions", momentId } },
  );
  if (error) {
    throw new Error(
      `Could not load Moment reactions: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || !Array.isArray(data.reactions)) {
    throw new Error("The Moment reactions response was invalid.");
  }
  return data.reactions.map(normalizeMomentReaction);
}

export async function setMomentReaction(
  momentId: string,
  reaction: MomentReactionValue,
): Promise<MomentReaction[]> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "moments",
    { body: { operation: "react", momentId, reaction } },
  );
  if (error) {
    throw new Error(
      `Could not save your Moment reaction: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || !Array.isArray(data.reactions)) {
    throw new Error("The Moment reaction response was invalid.");
  }
  return data.reactions.map(normalizeMomentReaction);
}

export async function getMomentViewers(
  momentId: string,
): Promise<MomentViewerRecord[]> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "moments",
    { body: { operation: "viewers", momentId } },
  );
  if (error) {
    throw new Error(
      `Could not load Moment viewers: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || !Array.isArray(data.viewers)) {
    throw new Error("The Moment viewers response was invalid.");
  }
  return data.viewers.map((viewer) => {
    if (
      !isRecord(viewer) ||
      typeof viewer.displayName !== "string" ||
      (viewer.avatarUrl !== null && typeof viewer.avatarUrl !== "string") ||
      typeof viewer.viewedAt !== "string" ||
      Number.isNaN(Date.parse(viewer.viewedAt))
    ) {
      throw new Error("A Moment viewer response was invalid.");
    }
    return {
      displayName: viewer.displayName,
      avatarUrl: viewer.avatarUrl,
      viewedAt: viewer.viewedAt,
    };
  });
}

export async function getMomentsFeed(): Promise<MomentAuthor[]> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "moments",
    { body: { operation: "feed" } },
  );
  if (error) {
    throw new Error(
      `Could not load Moments: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || !Array.isArray(data.authors)) {
    throw new Error("The Moments feed response was invalid.");
  }
  return data.authors.map(normalizeAuthor);
}

export async function getMomentsForAuthor(
  authorId: string,
): Promise<Moment[]> {
  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke<unknown>(
    "moments",
    { body: { operation: "open", authorId } },
  );
  if (error) {
    throw new Error(
      `Could not open Moments: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || !Array.isArray(data.moments)) {
    throw new Error("The Moments response was invalid.");
  }
  const moments = data.moments.map(normalizeMoment);
  if (!moments.some((moment) => moment.mediaUrl)) return moments;

  const {
    data: { session },
    error: sessionError,
  } = await client.auth.getSession();
  if (sessionError) {
    throw new Error(`Could not authorize Moment media: ${sessionError.message}`);
  }
  if (!session?.access_token) {
    throw new Error("Sign in again to view Moment media.");
  }
  const mediaHeaders = { Authorization: `Bearer ${session.access_token}` };
  return moments.map((moment) => ({
    ...moment,
    mediaHeaders: moment.mediaUrl ? mediaHeaders : null,
  }));
}

export async function searchMomentAudienceMembers(
  query: string,
): Promise<MomentAudienceMember[]> {
  const normalizedQuery = query.trim();
  if (normalizedQuery.length < 2) return [];

  const { data, error } = await getSupabaseClient().rpc(
    "search_moment_audience_members",
    { p_query: normalizedQuery, p_limit: 30 },
  );
  if (error) {
    throw new Error(`Could not search members: ${error.message}`);
  }
  if (!Array.isArray(data)) {
    throw new Error("The member search response was invalid.");
  }
  return data.map((value) => {
    if (
      !isRecord(value) ||
      typeof value.user_id !== "string" ||
      !isUuid(value.user_id) ||
      typeof value.display_name !== "string"
    ) {
      throw new Error("A member search result was invalid.");
    }
    return {
      userId: value.user_id,
      displayName: value.display_name,
    };
  });
}

export async function publishMoment(
  asset: LocalMomentAsset,
  caption: string,
  audience: MomentAudience,
): Promise<void> {
  if (caption.length > MAX_MOMENT_CAPTION_LENGTH) {
    throw new Error("Moment captions must be 500 characters or fewer.");
  }

  const client = getSupabaseClient();
  if (asset.mediaType === "text") {
    if (!caption.trim()) {
      throw new Error("Write some text before sharing your Moment.");
    }
    const { data, error } = await client.functions.invoke<unknown>("moments", {
      body: {
        operation: "create",
        storagePath: null,
        mediaType: "text",
        mimeType: null,
        caption: caption.trim(),
        audience: {
          mode: audience.mode,
          userIds: audience.members.map((member) => member.userId),
        },
      },
    });
    if (error) {
      throw new Error(await getFunctionErrorMessage(error));
    }
    if (!isRecord(data) || typeof data.id !== "string") {
      throw new Error("The Moment publish response was invalid.");
    }
    return;
  }

  const {
    data: { user },
    error: userError,
  } = await client.auth.getUser();
  if (userError) {
    throw new Error(`Could not verify your account: ${userError.message}`);
  }
  if (!user) throw new Error("Sign in to share a Moment.");

  let bytes: Uint8Array;
  let localMimeType: string;
  try {
    ({ bytes, type: localMimeType } = await readLocalFile(asset.uri));
  } catch (cause) {
    throw new Error("The selected Moment media could not be read.", { cause });
  }
  if (bytes.byteLength === 0) {
    throw new Error("The selected Moment media is empty.");
  }
  if (bytes.byteLength > MAX_MOMENT_SIZE_BYTES) {
    throw new Error("Moment media must be 25 MB or smaller.");
  }

  const { contentType, extension } = getMediaFormat(
    asset.uri,
    asset.mimeType || localMimeType,
    asset.mediaType,
  );
  const storagePath = `${user.id}/${randomUUID()}.${extension}`;
  const { error: uploadError } = await client.storage
    .from(MOMENTS_BUCKET)
    .upload(storagePath, bytes, {
      contentType,
      upsert: false,
    });
  if (uploadError) {
    throw new Error(`Could not upload the Moment: ${uploadError.message}`);
  }

  try {
    const { data, error } = await client.functions.invoke<unknown>("moments", {
      body: {
        operation: "create",
        storagePath,
        mediaType: asset.mediaType,
        mimeType: contentType,
        caption: caption.trim(),
        audience: {
          mode: audience.mode,
          userIds: audience.members.map((member) => member.userId),
        },
      },
    });
    if (error) {
      throw new Error(await getFunctionErrorMessage(error));
    }
    if (!isRecord(data) || typeof data.id !== "string") {
      throw new Error("The Moment publish response was invalid.");
    }
  } catch (cause) {
    let cleanupError: string | null = null;
    try {
      const { error } = await client.storage
        .from(MOMENTS_BUCKET)
        .remove([storagePath]);
      cleanupError = error?.message ?? null;
    } catch (error) {
      cleanupError = getErrorMessage(error);
    }
    if (cleanupError) {
      throw new Error(
        `${getErrorMessage(cause)} Uploaded media cleanup failed: ${cleanupError}. Refresh Moments before retrying in case the server accepted the post.`,
        { cause },
      );
    }
    throw new Error(getErrorMessage(cause), { cause });
  }
}

export async function updateMomentAudience(
  momentId: string,
  audience: MomentAudience,
): Promise<void> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "moments",
    {
      body: {
        operation: "update-audience",
        momentId,
        audience: {
          mode: audience.mode,
          userIds: audience.members.map((member) => member.userId),
        },
      },
    },
  );
  if (error) {
    throw new Error(
      `Could not update the Moment audience: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || data.updated !== true) {
    throw new Error("The Moment audience update response was invalid.");
  }
}

export async function deleteMoment(momentId: string): Promise<void> {
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "moments",
    { body: { operation: "delete", momentId } },
  );
  if (error) {
    throw new Error(
      `Could not delete the Moment: ${await getFunctionErrorMessage(error)}`,
    );
  }
  if (!isRecord(data) || data.deleted !== true) {
    throw new Error("The Moment deletion response was invalid.");
  }
}

function getMediaFormat(
  uri: string,
  candidateMimeType: string,
  mediaType: MomentMediaType,
): { contentType: string; extension: string } {
  const extension = uri
    .split(/[?#]/, 1)[0]
    .split(".")
    .pop()
    ?.toLowerCase();
  const extensionMimeTypes: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    heic: "image/heic",
    heif: "image/heif",
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    "3gp": "video/3gpp",
  };
  const contentType = candidateMimeType.startsWith(`${mediaType}/`)
    ? candidateMimeType.toLowerCase()
    : extension
      ? extensionMimeTypes[extension]
      : undefined;
  if (!contentType || !contentType.startsWith(`${mediaType}/`)) {
    throw new Error(`Choose a supported Moment ${mediaType}.`);
  }
  const matchingExtension = Object.entries(extensionMimeTypes).find(
    ([, mimeType]) => mimeType === contentType,
  )?.[0];
  if (!matchingExtension) {
    throw new Error(`Choose a supported Moment ${mediaType}.`);
  }
  return { contentType, extension: matchingExtension };
}

function normalizeAuthor(value: unknown): MomentAuthor {
  if (
    !isRecord(value) ||
    typeof value.authorId !== "string" ||
    typeof value.displayName !== "string" ||
    (value.avatarUrl !== null && typeof value.avatarUrl !== "string") ||
    typeof value.isOwn !== "boolean" ||
    typeof value.momentCount !== "number" ||
    !Number.isInteger(value.momentCount) ||
    value.momentCount < 1 ||
    typeof value.latestMomentAt !== "string" ||
    Number.isNaN(Date.parse(value.latestMomentAt))
  ) {
    throw new Error("A Moment author in the response was invalid.");
  }
  return {
    authorId: value.authorId,
    displayName: value.displayName,
    avatarUrl: value.avatarUrl,
    isOwn: value.isOwn,
    momentCount: value.momentCount,
    latestMomentAt: value.latestMomentAt,
  };
}

function normalizeMoment(value: unknown): Moment {
  if (!isRecord(value)) {
    throw new Error("A Moment in the response was invalid or expired.");
  }
  let mediaUrl: string | null;
  if (value.mediaType === "text") {
    if (value.mediaUrl !== null) {
      throw new Error("A Moment in the response was invalid or expired.");
    }
    mediaUrl = null;
  } else {
    if (typeof value.mediaUrl !== "string") {
      throw new Error("A Moment in the response was invalid or expired.");
    }
    mediaUrl = value.mediaUrl;
  }
  if (
    typeof value.id !== "string" ||
    typeof value.authorId !== "string" ||
    typeof value.displayName !== "string" ||
    (value.avatarUrl !== null && typeof value.avatarUrl !== "string") ||
    (value.mediaType !== "image" &&
      value.mediaType !== "video" &&
      value.mediaType !== "text") ||
    typeof value.caption !== "string" ||
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    typeof value.expiresAt !== "string" ||
    Number.isNaN(Date.parse(value.expiresAt)) ||
    Date.parse(value.expiresAt) <= Date.now() ||
    (value.audience !== null && !isRecord(value.audience))
  ) {
    throw new Error("A Moment in the response was invalid or expired.");
  }
  return {
    id: value.id,
    authorId: value.authorId,
    displayName: value.displayName,
    avatarUrl: value.avatarUrl,
    mediaUrl,
    mediaHeaders: null,
    mediaType: value.mediaType,
    caption: value.caption,
    createdAt: value.createdAt,
    expiresAt: value.expiresAt,
    audience: value.audience === null ? null : normalizeAudience(value.audience),
  };
}

function normalizeAudience(value: unknown): MomentAudience {
  if (
    !isRecord(value) ||
    !isAudienceMode(value.mode) ||
    !Array.isArray(value.members)
  ) {
    throw new Error("The Moment audience response was invalid.");
  }
  const members = value.members.map((member) => {
    if (
      !isRecord(member) ||
      typeof member.userId !== "string" ||
      !isUuid(member.userId) ||
      typeof member.displayName !== "string"
    ) {
      throw new Error("A Moment audience member was invalid.");
    }
    return { userId: member.userId, displayName: member.displayName };
  });
  return { mode: value.mode, members };
}

function normalizeMomentReaction(value: unknown): MomentReaction {
  if (
    !isRecord(value) ||
    !isMomentReactionValue(value.value) ||
    typeof value.count !== "number" ||
    !Number.isInteger(value.count) ||
    value.count < 1 ||
    typeof value.reactedByMe !== "boolean"
  ) {
    throw new Error("A Moment reaction response was invalid.");
  }
  return {
    value: value.value,
    count: value.count,
    reactedByMe: value.reactedByMe,
  };
}

function isMomentReactionValue(value: unknown): value is MomentReactionValue {
  return (
    value === "heart" ||
    value === "laugh" ||
    value === "wow" ||
    value === "celebrate" ||
    value === "support"
  );
}

function isAudienceMode(value: unknown): value is MomentAudienceMode {
  return (
    value === "everyone" ||
    value === "matches" ||
    value === "chosen" ||
    value === "hide_from"
  );
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

async function getFunctionErrorMessage(error: {
  message: string;
  context?: unknown;
}): Promise<string> {
  if (isResponseLike(error.context)) {
    const responseBody = await error.context.clone().text().catch(() => "");
    if (responseBody) {
      try {
        const parsed: unknown = JSON.parse(responseBody);
        if (isRecord(parsed) && typeof parsed.error === "string") {
          return parsed.error;
        }
      } catch {
        return `HTTP ${error.context.status}: ${responseBody.slice(0, 500)}`;
      }
      return `HTTP ${error.context.status}: ${responseBody.slice(0, 500)}`;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The Moment could not be shared.";
}

function getSupabaseClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured. Moments are unavailable.");
  }
  return supabaseClient;
}
