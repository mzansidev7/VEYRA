import { randomUUID } from "expo-crypto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as LegacyFileSystem from "expo-file-system/legacy";
import { readLocalFile } from "../lib/localFile";
import { supabaseAnonKey, supabaseClient } from "../lib/supabaseClient";

const MOMENTS_BUCKET = "moments";
const MOMENTS_CACHE_KEY_PREFIX = "veyra:moments-cache:v1:";
const MOMENT_MEDIA_CACHE_NAME = "veyra-moment-media-v1";
const MOMENT_LIFETIME_MS = 24 * 60 * 60 * 1000;
const PROFILE_PHOTO_URL_TTL_MS = 4 * 60 * 1000;
const momentsFeedMemoryCache = new Map<
  string,
  { authors: MomentAuthor[]; cachedAt: number }
>();
const momentsFeedPreloadRequests = new Map<
  string,
  Promise<MomentAuthor[] | null>
>();
const momentMediaCache = new Map<
  string,
  { uri: string; expiresAt: number; expiryTimer: ReturnType<typeof setTimeout> }
>();
const momentMediaRequests = new Map<string, Promise<string>>();
const momentMediaDirectoryRequests = new Map<string, Promise<void>>();
const momentsByAuthorRequests = new Map<string, Promise<Moment[]>>();
const momentsByAuthorMemoryCache = new Map<
  string,
  { moments: Moment[]; cachedAt: number }
>();
const momentViewersMemoryCache = new Map<
  string,
  { viewers: MomentViewerRecord[]; cachedAt: number; expiresAt: number }
>();
const preloadedMomentPreviewKeys = new Set<string>();
const momentPreviewPreloadRequests = new Map<string, Promise<void>>();
const momentViewerPreloadRequests = new Map<string, Promise<void>>();
let webMomentMediaPrune: Promise<void> | null = null;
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
  viewedStatuses: boolean[];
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
  reaction: MomentReactionValue | null;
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
  return data.viewers.map(normalizeMomentViewer);
}

export function getCachedMomentViewersMemory(
  userId: string,
  momentId: string,
  momentExpiresAt: string,
): MomentViewerRecord[] | null {
  if (Date.parse(momentExpiresAt) <= Date.now()) return null;
  const cached = momentViewersMemoryCache.get(`${userId}:${momentId}`);
  if (!cached || cached.expiresAt <= Date.now()) return null;
  const avatarIsFresh =
    Date.now() - cached.cachedAt < PROFILE_PHOTO_URL_TTL_MS;
  return cached.viewers.map((viewer) => ({
    ...viewer,
    avatarUrl: avatarIsFresh ? viewer.avatarUrl : null,
  }));
}

export async function getCachedMomentViewers(
  userId: string,
  momentId: string,
  momentExpiresAt: string,
): Promise<MomentViewerRecord[] | null> {
  const memoryCached = getCachedMomentViewersMemory(
    userId,
    momentId,
    momentExpiresAt,
  );
  if (memoryCached) return memoryCached;
  if (Date.parse(momentExpiresAt) <= Date.now()) return null;

  const cacheKey = `viewers:${encodeURIComponent(momentId)}`;
  const cached = await readMomentsCache(userId, cacheKey);
  if (!cached) return null;
  if (!Array.isArray(cached.value)) {
    throw new Error("Saved Moment viewers cache is invalid.");
  }
  const viewers = cached.value.map(normalizeMomentViewer);
  momentViewersMemoryCache.set(`${userId}:${momentId}`, {
    viewers,
    cachedAt: cached.cachedAt,
    expiresAt: Date.parse(momentExpiresAt),
  });
  return getCachedMomentViewersMemory(userId, momentId, momentExpiresAt);
}

export async function saveMomentViewersCache(
  userId: string,
  momentId: string,
  momentExpiresAt: string,
  viewers: MomentViewerRecord[],
): Promise<void> {
  const expiresAt = Date.parse(momentExpiresAt);
  if (expiresAt <= Date.now()) return;
  const cachedAt = Date.now();
  const normalizedViewers = viewers.map(normalizeMomentViewer);
  momentViewersMemoryCache.set(`${userId}:${momentId}`, {
    viewers: normalizedViewers,
    cachedAt,
    expiresAt,
  });
  await writeMomentsCache(
    userId,
    `viewers:${encodeURIComponent(momentId)}`,
    normalizedViewers,
  );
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

export function subscribeToMomentChanges(
  onChange: (table?: string) => void,
  onError: (error: Error) => void,
): () => void {
  const client = getSupabaseClient();
  const channel = client
    .channel("moments:global", {
      config: { broadcast: { self: false }, private: false },
    })
    .on("broadcast", { event: "moments_changed" }, (message) => {
      onChange(getMomentChangeTable(message));
    })
    .subscribe((status, error) => {
      if (status === "SUBSCRIBED") {
        onChange();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        onError(
          error instanceof Error
            ? error
            : new Error(`Moments realtime subscription ${status.toLowerCase()}.`),
        );
      }
    });

  return () => {
    void client.removeChannel(channel);
  };
}

export async function getCachedMomentsFeed(
  userId: string,
): Promise<MomentAuthor[] | null> {
  const memoryCached = momentsFeedMemoryCache.get(userId);
  if (memoryCached) {
    return applyFeedCacheFreshness(memoryCached.authors, memoryCached.cachedAt);
  }
  const cached = await readMomentsCache(userId, "feed");
  if (!cached) return null;
  if (!Array.isArray(cached.value)) {
    throw new Error("Saved Moments feed cache is invalid.");
  }
  const authors = cached.value
    .map(normalizeAuthor)
    .filter(
      (author) =>
        Date.parse(author.latestMomentAt) + MOMENT_LIFETIME_MS > Date.now(),
    );
  momentsFeedMemoryCache.set(userId, {
    authors,
    cachedAt: cached.cachedAt,
  });
  return applyFeedCacheFreshness(authors, cached.cachedAt);
}

function applyFeedCacheFreshness(
  authors: MomentAuthor[],
  cachedAt: number,
): MomentAuthor[] {
  const discardSignedAvatars =
    Date.now() - cachedAt >= PROFILE_PHOTO_URL_TTL_MS;
  return authors
    .filter(
      (author) =>
        Date.parse(author.latestMomentAt) + MOMENT_LIFETIME_MS > Date.now(),
    )
    .map((author) => ({
      ...author,
      avatarUrl: discardSignedAvatars ? null : author.avatarUrl,
    }));
}

export function getMomentsFeedMemoryCache(
  userId: string,
): MomentAuthor[] | null {
  const cached = momentsFeedMemoryCache.get(userId);
  if (!cached) return null;
  return applyFeedCacheFreshness(cached.authors, cached.cachedAt);
}

export function preloadMomentsFeedCache(
  userId: string,
): Promise<MomentAuthor[] | null> {
  const memoryCached = getMomentsFeedMemoryCache(userId);
  if (memoryCached) return Promise.resolve(memoryCached);
  const existingRequest = momentsFeedPreloadRequests.get(userId);
  if (existingRequest) return existingRequest;

  const request = getCachedMomentsFeed(userId).finally(() => {
    momentsFeedPreloadRequests.delete(userId);
  });
  momentsFeedPreloadRequests.set(userId, request);
  return request;
}

export async function saveMomentsFeedCache(
  userId: string,
  authors: MomentAuthor[],
): Promise<void> {
  momentsFeedMemoryCache.set(userId, { authors, cachedAt: Date.now() });
  await writeMomentsCache(userId, "feed", authors);
}

export function getMomentsForAuthor(
  authorId: string,
): Promise<Moment[]> {
  const client = getSupabaseClient();
  const request = client.auth.getSession().then(({ data, error }) => {
    if (error) {
      throw new Error(`Could not authorize Moment access: ${error.message}`);
    }
    if (!data.session?.user.id) {
      throw new Error("Sign in again to view Moments.");
    }
    const requestKey = `${data.session.user.id}:${authorId}`;
    const pending = momentsByAuthorRequests.get(requestKey);
    if (pending) return pending;
    const authorRequest = fetchMomentsForAuthor(authorId, client).finally(() =>
      momentsByAuthorRequests.delete(requestKey),
    );
    momentsByAuthorRequests.set(requestKey, authorRequest);
    return authorRequest;
  });
  return request;
}

async function fetchMomentsForAuthor(
  authorId: string,
  client: ReturnType<typeof getSupabaseClient>,
): Promise<Moment[]> {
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
  return addAuthorizedMediaHeaders(moments);
}

export async function preloadMomentPreviewsCache(
  userId: string,
  authors: MomentAuthor[],
): Promise<void> {
  const eligibleAuthors = authors
    .filter(
      (author) =>
        Date.parse(author.latestMomentAt) + MOMENT_LIFETIME_MS > Date.now(),
    );
  const ownAuthor = eligibleAuthors.find((author) => author.isOwn);
  const candidates = [
    ...(ownAuthor ? [ownAuthor] : []),
    ...eligibleAuthors.filter((author) => !author.isOwn).slice(0, 4),
  ];
  let nextCandidate = 0;
  const workers = Array.from(
    { length: Math.min(2, candidates.length) },
    async () => {
      while (nextCandidate < candidates.length) {
        const author = candidates[nextCandidate];
        nextCandidate += 1;
        const cacheKey = `${userId}:${author.authorId}:${author.latestMomentAt}`;
        const pending = momentPreviewPreloadRequests.get(cacheKey);
        if (pending) {
          await pending;
          continue;
        }
        if (preloadedMomentPreviewKeys.has(cacheKey)) continue;
        preloadedMomentPreviewKeys.add(cacheKey);
        const request = (async () => {
          try {
            const moments = await getMomentsForAuthor(author.authorId);
            await saveMomentsForAuthorCache(userId, author.authorId, moments);
            await preloadMomentMediaCache(userId, moments.slice(0, 1));
            if (author.isOwn) {
              await preloadMomentViewersCache(userId, moments);
            }
          } catch (error) {
            preloadedMomentPreviewKeys.delete(cacheKey);
            console.error(
              `Could not cache the preview for Moment author ${author.authorId}.`,
              error,
            );
          }
        })();
        momentPreviewPreloadRequests.set(cacheKey, request);
        try {
          await request;
        } finally {
          momentPreviewPreloadRequests.delete(cacheKey);
        }
      }
    },
  );
  await Promise.all(workers);
}

export async function preloadMomentViewersCache(
  userId: string,
  moments: Moment[],
): Promise<void> {
  const ownMoments = moments.filter(
    (moment) => Date.parse(moment.expiresAt) > Date.now(),
  );
  let nextMoment = 0;
  const workers = Array.from(
    { length: Math.min(3, ownMoments.length) },
    async () => {
      while (nextMoment < ownMoments.length) {
        const moment = ownMoments[nextMoment];
        nextMoment += 1;
        const cacheKey = `${userId}:${moment.id}`;
        const pending = momentViewerPreloadRequests.get(cacheKey);
        if (pending) {
          await pending;
          continue;
        }
        if (
          getCachedMomentViewersMemory(
            userId,
            moment.id,
            moment.expiresAt,
          ) !== null
        ) {
          continue;
        }
        const request = (async () => {
          try {
            const viewers = await getMomentViewers(moment.id);
            await saveMomentViewersCache(
              userId,
              moment.id,
              moment.expiresAt,
              viewers,
            );
          } catch (cause) {
            throw new Error(
              `Could not cache viewers for Moment ${moment.id}.`,
              { cause },
            );
          }
        })();
        momentViewerPreloadRequests.set(cacheKey, request);
        try {
          await request;
        } finally {
          momentViewerPreloadRequests.delete(cacheKey);
        }
      }
    },
  );
  await Promise.all(workers);
}

export async function getCachedMomentsForAuthor(
  userId: string,
  authorId: string,
): Promise<Moment[] | null> {
  const cacheKey = `${userId}:${authorId}`;
  let cached = momentsByAuthorMemoryCache.get(cacheKey);
  if (!cached) {
    const stored = await readMomentsCache(
      userId,
      `author:${encodeURIComponent(authorId)}`,
    );
    if (!stored) return null;
    if (!Array.isArray(stored.value)) {
      throw new Error("Saved Moment cache is invalid.");
    }
    cached = {
      moments: stored.value.map(normalizeMoment),
      cachedAt: stored.cachedAt,
    };
    momentsByAuthorMemoryCache.set(cacheKey, cached);
  }

  const moments = cached.moments.filter(
    (moment) => Date.parse(moment.expiresAt) > Date.now(),
  );
  if (moments.some((moment) => moment.authorId !== authorId)) {
    throw new Error("Saved Moment cache belongs to another author.");
  }
  if (moments.length === 0) return null;
  const cachedAvatarUrlIsFresh =
    Date.now() - cached.cachedAt < PROFILE_PHOTO_URL_TTL_MS;
  const authorizedMoments = await addAuthorizedMediaHeaders(
    moments.map((moment) => ({
      ...moment,
      avatarUrl: cachedAvatarUrlIsFresh ? moment.avatarUrl : null,
    })),
  );
  momentsByAuthorMemoryCache.set(cacheKey, {
    moments: authorizedMoments,
    cachedAt: cached.cachedAt,
  });
  return authorizedMoments;
}

export function getCachedMomentsForAuthorMemory(
  userId: string,
  authorId: string,
): Moment[] | null {
  const cached = momentsByAuthorMemoryCache.get(`${userId}:${authorId}`);
  if (!cached) return null;
  const moments = cached.moments.filter(
    (moment) => Date.parse(moment.expiresAt) > Date.now(),
  );
  if (moments.some((moment) => moment.authorId !== authorId)) {
    throw new Error("Saved Moment cache belongs to another author.");
  }
  if (moments.length === 0) return null;
  const avatarIsFresh =
    Date.now() - cached.cachedAt < PROFILE_PHOTO_URL_TTL_MS;
  return moments.map((moment) => ({
    ...moment,
    avatarUrl: avatarIsFresh ? moment.avatarUrl : null,
  }));
}

export async function saveMomentsForAuthorCache(
  userId: string,
  authorId: string,
  moments: Moment[],
): Promise<void> {
  const cacheableMoments = moments.filter(
    (moment) => Date.parse(moment.expiresAt) > Date.now(),
  );
  const persistedMoments = cacheableMoments.map(
    ({ mediaHeaders: _mediaHeaders, ...moment }) => moment,
  );
  const cachedAt = Date.now();
  momentsByAuthorMemoryCache.set(`${userId}:${authorId}`, {
    moments: cacheableMoments,
    cachedAt,
  });
  await writeMomentsCache(
    userId,
    `author:${encodeURIComponent(authorId)}`,
    persistedMoments,
  );
}

export async function getCachedMomentMediaUri(
  userId: string,
  moment: Pick<Moment, "id" | "mediaType" | "expiresAt">,
  mediaUrl: string,
  headers: Record<string, string>,
): Promise<string> {
  const expiresAt = Date.parse(moment.expiresAt);
  if (expiresAt <= Date.now()) {
    const expired = momentMediaCache.get(`${userId}:${moment.id}`);
    if (expired) {
      clearTimeout(expired.expiryTimer);
      if (Platform.OS === "web") URL.revokeObjectURL(expired.uri);
      momentMediaCache.delete(`${userId}:${moment.id}`);
    }
    throw new Error("This Moment has expired.");
  }

  const cacheKey = `${userId}:${moment.id}`;
  if (Platform.OS === "web") {
    const cached = momentMediaCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.uri;
    if (cached) {
      URL.revokeObjectURL(cached.uri);
      momentMediaCache.delete(cacheKey);
    }
    const pending = momentMediaRequests.get(cacheKey);
    if (pending) return pending;

    const request = loadWebMomentMedia(
      cacheKey,
      userId,
      moment.id,
      mediaUrl,
      headers,
      expiresAt,
    )
      .finally(() => momentMediaRequests.delete(cacheKey));
    momentMediaRequests.set(cacheKey, request);
    return request;
  }

  const cacheRoot = LegacyFileSystem.cacheDirectory;
  if (!cacheRoot) {
    throw new Error("Moment media storage is unavailable on this device.");
  }
  const safeUserId = encodeURIComponent(userId);
  const safeMomentId = moment.id.replace(/[^a-zA-Z0-9_-]/g, "_");
  const extension = moment.mediaType === "video" ? "mp4" : "jpg";
  const cacheDirectory = `${cacheRoot}veyra-moments/${safeUserId}/`;
  const fileUri = `${cacheDirectory}${safeMomentId}_${expiresAt}.${extension}`;
  const pending = momentMediaRequests.get(cacheKey);
  if (pending) return pending;
  const request = Promise.resolve().then(async () => {
    let directoryRequest = momentMediaDirectoryRequests.get(cacheDirectory);
    if (!directoryRequest) {
      directoryRequest = (async () => {
        if (!(await LegacyFileSystem.getInfoAsync(cacheDirectory)).exists) {
          await LegacyFileSystem.makeDirectoryAsync(cacheDirectory, {
            intermediates: true,
          });
        }
      })().finally(() =>
        momentMediaDirectoryRequests.delete(cacheDirectory),
      );
      momentMediaDirectoryRequests.set(cacheDirectory, directoryRequest);
    }
    await directoryRequest;
    for (const cachedFile of await LegacyFileSystem.readDirectoryAsync(
      cacheDirectory,
    )) {
      const expiry = cachedFile.match(/_(\d+)\.[^.]+$/)?.[1];
      if (expiry && Number(expiry) <= Date.now()) {
        await LegacyFileSystem.deleteAsync(
          `${cacheDirectory}${cachedFile}`,
          { idempotent: true },
        );
      }
    }
    if ((await LegacyFileSystem.getInfoAsync(fileUri)).exists) {
      rememberNativeMomentMedia(cacheKey, fileUri, expiresAt);
      return fileUri;
    }
    try {
      const result = await LegacyFileSystem.downloadAsync(
        mediaUrl,
        fileUri,
        { headers },
      );
      if (result.status < 200 || result.status >= 300) {
        throw new Error(`Moment media request failed (${result.status}).`);
      }
      if (expiresAt <= Date.now()) {
        await LegacyFileSystem.deleteAsync(result.uri, { idempotent: true });
        throw new Error("This Moment has expired.");
      }
      rememberNativeMomentMedia(cacheKey, result.uri, expiresAt);
      return result.uri;
    } catch (error) {
      await LegacyFileSystem.deleteAsync(fileUri, { idempotent: true });
      throw error;
    }
  }).finally(() => momentMediaRequests.delete(cacheKey));
  momentMediaRequests.set(cacheKey, request);
  return request;
}

function rememberWebMomentMedia(
  cacheKey: string,
  uri: string,
  expiresAt: number,
): void {
  const expiryTimer = setTimeout(() => {
    const cached = momentMediaCache.get(cacheKey);
    if (cached?.uri !== uri) return;
    URL.revokeObjectURL(uri);
    momentMediaCache.delete(cacheKey);
  }, Math.max(0, expiresAt - Date.now()));
  momentMediaCache.set(cacheKey, { uri, expiresAt, expiryTimer });
}

async function pruneWebMomentMediaCache(cache: Cache): Promise<void> {
  for (const request of await cache.keys()) {
    const response = await cache.match(request);
    const expiry = Number(response?.headers.get("X-Veyra-Expires-At"));
    if (!response || !Number.isFinite(expiry) || expiry <= Date.now()) {
      await cache.delete(request);
    }
  }
}

async function loadWebMomentMedia(
  cacheKey: string,
  userId: string,
  momentId: string,
  mediaUrl: string,
  headers: Record<string, string>,
  expiresAt: number,
): Promise<string> {
  const cacheRequest =
    typeof location === "undefined"
      ? null
      : `${location.origin}/.veyra-moment-media/${encodeURIComponent(userId)}/${encodeURIComponent(momentId)}`;
  let browserCache: Cache | null = null;
  if (cacheRequest && typeof caches !== "undefined") {
    try {
      browserCache = await caches.open(MOMENT_MEDIA_CACHE_NAME);
      if (!webMomentMediaPrune) {
        webMomentMediaPrune = pruneWebMomentMediaCache(browserCache).finally(
          () => {
            webMomentMediaPrune = null;
          },
        );
      }
      await webMomentMediaPrune;
      const cachedResponse = await browserCache.match(cacheRequest);
      const cachedExpiry = Number(
        cachedResponse?.headers.get("X-Veyra-Expires-At"),
      );
      if (cachedResponse && cachedExpiry > Date.now()) {
        const uri = URL.createObjectURL(await cachedResponse.blob());
        rememberWebMomentMedia(cacheKey, uri, cachedExpiry);
        return uri;
      }
      if (cachedResponse) await browserCache.delete(cacheRequest);
    } catch (cacheError) {
      console.error("Could not read the browser Moment media cache.", cacheError);
      browserCache = null;
    }
  }

  const response = await fetch(mediaUrl, { headers });
  if (!response.ok) {
    throw new Error(`Moment media request failed (${response.status}).`);
  }
  const blob = await response.blob();
  if (expiresAt <= Date.now()) {
    throw new Error("This Moment has expired.");
  }
  if (browserCache && cacheRequest) {
    try {
      await browserCache.put(
        cacheRequest,
        new Response(blob.slice(), {
          headers: {
            "Content-Type": blob.type,
            "X-Veyra-Expires-At": String(expiresAt),
          },
        }),
      );
    } catch (cacheError) {
      console.error("Could not persist Moment media in the browser cache.", cacheError);
    }
  }
  const uri = URL.createObjectURL(blob);
  rememberWebMomentMedia(cacheKey, uri, expiresAt);
  return uri;
}

export async function preloadMomentMediaCache(
  userId: string,
  moments: Moment[],
): Promise<void> {
  await Promise.all(
    moments.map(async (moment) => {
      if (
        moment.mediaUrl === null ||
        moment.mediaHeaders === null ||
        Date.parse(moment.expiresAt) <= Date.now()
      ) {
        return;
      }
      await getCachedMomentMediaUri(
        userId,
        moment,
        moment.mediaUrl,
        moment.mediaHeaders,
      );
    }),
  );
}

export function getCachedMomentMediaMemoryUri(
  userId: string,
  momentId: string,
): string | null {
  const cached = momentMediaCache.get(`${userId}:${momentId}`);
  return cached && cached.expiresAt > Date.now() ? cached.uri : null;
}

function rememberNativeMomentMedia(
  cacheKey: string,
  uri: string,
  expiresAt: number,
): void {
  const existing = momentMediaCache.get(cacheKey);
  if (existing) clearTimeout(existing.expiryTimer);
  const expiryTimer = setTimeout(() => {
    if (momentMediaCache.get(cacheKey)?.uri === uri) {
      momentMediaCache.delete(cacheKey);
    }
  }, Math.max(0, expiresAt - Date.now()));
  momentMediaCache.set(cacheKey, { uri, expiresAt, expiryTimer });
}

async function addAuthorizedMediaHeaders(moments: Moment[]): Promise<Moment[]> {
  if (!moments.some((moment) => moment.mediaUrl)) return moments;
  const client = getSupabaseClient();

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
  const mediaHeaders = {
    Authorization: `Bearer ${session.access_token}`,
    apikey: supabaseAnonKey,
  };
  return moments.map((moment) => ({
    ...moment,
    mediaHeaders: moment.mediaUrl ? mediaHeaders : null,
  }));
}

async function readMomentsCache(
  userId: string,
  key: string,
): Promise<{ value: unknown; cachedAt: number } | null> {
  const stored = await AsyncStorage.getItem(getMomentsCacheKey(userId, key));
  if (stored === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch (cause) {
    throw new Error("Saved Moments cache could not be read.", { cause });
  }
  if (
    !isRecord(parsed) ||
    typeof parsed.cachedAt !== "number" ||
    !Number.isFinite(parsed.cachedAt) ||
    parsed.cachedAt < 0 ||
    !("value" in parsed)
  ) {
    throw new Error("Saved Moments cache is invalid.");
  }
  return { value: parsed.value, cachedAt: parsed.cachedAt };
}

async function writeMomentsCache(
  userId: string,
  key: string,
  value: unknown,
): Promise<void> {
  await AsyncStorage.setItem(
    getMomentsCacheKey(userId, key),
    JSON.stringify({ value, cachedAt: Date.now() }),
  );
}

function getMomentsCacheKey(userId: string, key: string): string {
  return `${MOMENTS_CACHE_KEY_PREFIX}${encodeURIComponent(userId)}:${key}`;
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
    Number.isNaN(Date.parse(value.latestMomentAt)) ||
    !Array.isArray(value.viewedStatuses) ||
    value.viewedStatuses.length !== value.momentCount ||
    !value.viewedStatuses.every(
      (viewed: unknown) => typeof viewed === "boolean",
    )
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
    viewedStatuses: value.viewedStatuses,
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

function normalizeMomentViewer(value: unknown): MomentViewerRecord {
  if (
    !isRecord(value) ||
    typeof value.displayName !== "string" ||
    (value.avatarUrl !== null && typeof value.avatarUrl !== "string") ||
    (value.reaction !== undefined &&
      value.reaction !== null &&
      !isMomentReactionValue(value.reaction)) ||
    typeof value.viewedAt !== "string" ||
    Number.isNaN(Date.parse(value.viewedAt))
  ) {
    throw new Error("A Moment viewer response was invalid.");
  }
  return {
    displayName: value.displayName,
    avatarUrl: value.avatarUrl,
    viewedAt: value.viewedAt,
    reaction: isMomentReactionValue(value.reaction) ? value.reaction : null,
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

function getMomentChangeTable(message: unknown): string | undefined {
  if (!isRecord(message) || !isRecord(message.payload)) return undefined;
  return typeof message.payload.table === "string"
    ? message.payload.table
    : undefined;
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
