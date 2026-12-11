import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, range, x-moment-cleanup-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Expose-Headers":
    "Accept-Ranges, Content-Length, Content-Range, Content-Type",
};

type MomentViewerRow = {
  display_name: string;
  avatar_path: string | null;
  viewed_at: string;
  reaction: MomentReactionValue | null;
};

const PROFILE_PHOTO_URL_TTL_SECONDS = 300;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type JsonRecord = Record<string, unknown>;

type FeedRow = {
  author_id: string;
  author_name: string;
  avatar_path: string | null;
  moment_count: number;
  latest_moment_at: string;
  viewed_statuses: boolean[];
};

type MomentMediaPurgeRow = {
  id: string;
  storage_path: string;
};

type MomentRow = {
  moment_id: string;
  author_id: string;
  author_name: string;
  avatar_path: string | null;
  storage_path: string | null;
  media_type: "image" | "video" | "text";
  mime_type: string | null;
  caption: string;
  created_at: string;
  expires_at: string;
  audience_type: MomentAudienceMode | null;
  audience_members: Array<{ userId: string; displayName: string }>;
};

type MomentAudienceMode = "everyone" | "matches" | "chosen" | "hide_from";

type MomentAudiencePayload = {
  mode: MomentAudienceMode;
  userIds: string[];
};

type MomentReactionValue = "heart" | "laugh" | "wow" | "celebrate" | "support";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST" && request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Moments are not configured." }, 500);
  }

  const cleanupSecret = Deno.env.get("MOMENTS_CLEANUP_SECRET");
  const isCleanupRequest = Boolean(
    request.method === "POST" &&
      cleanupSecret &&
      request.headers.get("x-moment-cleanup-secret") === cleanupSecret,
  );
  const authorization = request.headers.get("Authorization");
  if (!isCleanupRequest && !authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Authentication is required." }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (isCleanupRequest) {
    try {
      const cleanup = await cleanupExpiredMoments(adminClient);
      return jsonResponse({ cleanup }, 200);
    } catch (error) {
      console.error("Could not clean expired Moment media.", error);
      return jsonResponse({ error: "Moment cleanup failed." }, 500);
    }
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization! } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();
  if (authError || !user) {
    return jsonResponse({ error: "Your session is invalid or expired." }, 401);
  }

  if (request.method === "GET") {
    return serveAuthorizedMomentMedia(
      request,
      userClient,
      supabaseUrl,
      serviceRoleKey,
      user.id,
    );
  }

  const body = await readRequestBody(request);
  if (!body) {
    return jsonResponse({ error: "The request body must be valid JSON." }, 400);
  }

  if (body.operation === "feed") {
    try {
      await cleanupExpiredMoments(adminClient);
    } catch (error) {
      console.error("Could not clean expired Moment media.", error);
    }
    const { data, error } = await userClient.rpc("get_moments_feed");
    if (error) {
      console.error("Could not load the Moments feed.", error);
      return jsonResponse({ error: "Moments could not be loaded." }, 500);
    }

    let rows: FeedRow[];
    try {
      rows = normalizeFeedRows(data);
    } catch (error) {
      console.error("The Moments feed response was invalid.", error);
      return jsonResponse({ error: "Moments could not be loaded." }, 500);
    }

    const avatarUrls = await signOptionalProfilePhotos(
      adminClient,
      rows.flatMap((row) => row.avatar_path ? [row.avatar_path] : []),
    );
    return jsonResponse(
      {
        authors: rows.map((row) => ({
          authorId: row.author_id,
          displayName: row.author_name,
          avatarUrl: row.avatar_path
            ? avatarUrls.get(row.avatar_path) ?? null
            : null,
          isOwn: row.author_id === user.id,
          momentCount: row.moment_count,
          latestMomentAt: row.latest_moment_at,
          viewedStatuses: row.viewed_statuses,
        })),
      },
      200,
    );
  }

  if (body.operation === "open") {
    if (typeof body.authorId !== "string" || !UUID_PATTERN.test(body.authorId)) {
      return jsonResponse({ error: "Choose a valid Moment." }, 400);
    }
    const { data, error } = await userClient.rpc("get_moments_for_author", {
      p_author_id: body.authorId,
    });
    if (error) {
      console.error("Could not open Moments.", error);
      return jsonResponse({ error: "These Moments could not be opened." }, 500);
    }

    let rows: MomentRow[];
    try {
      rows = normalizeMomentRows(data, body.authorId, user.id);
    } catch (error) {
      console.error("The Moments response was invalid.", error);
      return jsonResponse({ error: "These Moments could not be opened." }, 500);
    }
    if (rows.length === 0) {
      return jsonResponse(
        { error: "These Moments have expired or are no longer available." },
        404,
      );
    }

    const mediaUrls = new Map(
      rows.flatMap((row) =>
        row.storage_path
          ? [[
            row.moment_id,
            createMomentMediaUrl(supabaseUrl, row.author_id, row.moment_id),
          ] as const]
          : []
      ),
    );
    const avatarUrls = await signOptionalProfilePhotos(
      adminClient,
      rows.flatMap((row) => row.avatar_path ? [row.avatar_path] : []),
    );
    return jsonResponse(
      {
        moments: rows.map((row) => ({
          id: row.moment_id,
          authorId: row.author_id,
          displayName: row.author_name,
          avatarUrl: row.avatar_path
            ? avatarUrls.get(row.avatar_path) ?? null
            : null,
          mediaUrl: row.storage_path
            ? mediaUrls.get(row.moment_id) ?? null
            : null,
          mediaType: row.media_type,
          caption: row.caption,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
          audience: row.audience_type
            ? {
              mode: row.audience_type,
              members: row.audience_members,
            }
            : null,
        })),
      },
      200,
    );
  }

  if (
    body.operation === "record-view" ||
    body.operation === "reactions" ||
    body.operation === "react" ||
    body.operation === "viewers"
  ) {
    if (typeof body.momentId !== "string" || !UUID_PATTERN.test(body.momentId)) {
      return jsonResponse({ error: "Choose a valid Moment." }, 400);
    }

    if (body.operation === "record-view") {
      const { data, error } = await userClient.rpc("record_moment_view", {
        p_moment_id: body.momentId,
      });
      if (error) {
        return handleMomentAccessError(
          error,
          "Could not record this Moment view.",
          "Could not record this Moment view.",
        );
      }
      if (typeof data !== "boolean") {
        console.error("The Moment view response was invalid.");
        return jsonResponse({ error: "Could not record this Moment view." }, 500);
      }
      return jsonResponse({ recorded: data }, 200);
    }

    if (body.operation === "reactions" || body.operation === "react") {
      if (body.operation === "react") {
        if (!isMomentReactionValue(body.reaction)) {
          return jsonResponse({ error: "Choose a supported reaction." }, 400);
        }
        const { error } = await userClient.rpc("set_moment_reaction", {
          p_moment_id: body.momentId,
          p_reaction: body.reaction,
        });
        if (error) {
          return handleMomentAccessError(
            error,
            "Could not save your Moment reaction.",
            "Could not save your Moment reaction.",
          );
        }
      }

      const { data, error } = await userClient.rpc(
        "get_moment_reaction_summary",
        { p_moment_id: body.momentId },
      );
      if (error) {
        return handleMomentAccessError(
          error,
          "Could not load Moment reactions.",
          "Could not load Moment reactions.",
        );
      }
      try {
        return jsonResponse(
          { reactions: normalizeMomentReactions(data) },
          200,
        );
      } catch (error) {
        console.error("The Moment reaction response was invalid.", error);
        return jsonResponse(
          { error: "Could not load Moment reactions." },
          500,
        );
      }
    }

    const { data, error } = await userClient.rpc("get_moment_viewers", {
      p_moment_id: body.momentId,
    });
    if (error) {
      return handleMomentAccessError(
        error,
        "These Moment viewers could not be loaded.",
        "These Moment viewers could not be loaded.",
      );
    }

    let rows: MomentViewerRow[];
    try {
      rows = normalizeMomentViewerRows(data);
    } catch (error) {
      console.error("The Moment viewer response was invalid.", error);
      return jsonResponse(
        { error: "These Moment viewers could not be loaded." },
        500,
      );
    }
    const avatarUrls = await signOptionalProfilePhotos(
      adminClient,
      rows.flatMap((row) => row.avatar_path ? [row.avatar_path] : []),
    );
    return jsonResponse(
      {
        viewers: rows.map((row) => ({
          displayName: row.display_name,
          avatarUrl: row.avatar_path
            ? avatarUrls.get(row.avatar_path) ?? null
            : null,
          viewedAt: row.viewed_at,
          reaction: row.reaction,
        })),
      },
      200,
    );
  }

  if (body.operation === "create") {
    if (
      typeof body.mediaType !== "string" ||
      (body.mediaType === "text"
        ? body.storagePath !== null || body.mimeType !== null
        : typeof body.storagePath !== "string" ||
          typeof body.mimeType !== "string") ||
      (body.caption !== undefined && typeof body.caption !== "string")
    ) {
      return jsonResponse({ error: "Moment details are invalid." }, 400);
    }
    const audience = normalizeAudiencePayload(body.audience);
    if (!audience) {
      return jsonResponse({ error: "Choose a valid Moment audience." }, 400);
    }
    const { data, error } = await userClient.rpc("create_moment", {
      p_storage_path: body.storagePath,
      p_media_type: body.mediaType,
      p_mime_type: body.mimeType,
      p_caption: body.caption ?? "",
      p_audience: audience.mode,
      p_audience_user_ids: audience.userIds,
    });
    if (error) {
      if (error.code === "42501") {
        return jsonResponse({ error: error.message }, 403);
      }
      if (error.code === "P0001" || error.code === "22001" || error.code === "22023") {
        return jsonResponse({ error: error.message }, 400);
      }
      console.error("Could not create a Moment.", error);
      return jsonResponse({ error: "Your Moment could not be shared." }, 500);
    }
    if (typeof data !== "string" || !UUID_PATTERN.test(data)) {
      console.error("The create Moment response was invalid.");
      return jsonResponse({ error: "Your Moment could not be shared." }, 500);
    }
    return jsonResponse({ id: data }, 201);
  }

  if (body.operation === "update-audience") {
    if (typeof body.momentId !== "string" || !UUID_PATTERN.test(body.momentId)) {
      return jsonResponse({ error: "Choose a valid Moment." }, 400);
    }
    const audience = normalizeAudiencePayload(body.audience);
    if (!audience) {
      return jsonResponse({ error: "Choose a valid Moment audience." }, 400);
    }
    const { error } = await userClient.rpc("set_moment_audience", {
      p_moment_id: body.momentId,
      p_audience: audience.mode,
      p_audience_user_ids: audience.userIds,
    });
    if (error) {
      if (error.code === "42501") {
        return jsonResponse({ error: error.message }, 403);
      }
      if (error.code === "P0002") {
        return jsonResponse({ error: error.message }, 404);
      }
      if (error.code === "22023") {
        return jsonResponse({ error: error.message }, 400);
      }
      console.error("Could not update a Moment audience.", error);
      return jsonResponse({ error: "The Moment audience could not be updated." }, 500);
    }
    return jsonResponse({ updated: true }, 200);
  }

  if (body.operation === "delete") {
    if (typeof body.momentId !== "string" || !UUID_PATTERN.test(body.momentId)) {
      return jsonResponse({ error: "Choose a valid Moment." }, 400);
    }
    const { data: deleteDetails, error: pathError } = await userClient.rpc(
      "get_moment_for_delete",
      { p_moment_id: body.momentId },
    );
    if (pathError) {
      if (pathError.code === "P0002") {
        return jsonResponse({ error: pathError.message }, 404);
      }
      console.error("Could not verify Moment deletion access.", pathError);
      return jsonResponse({ error: "This Moment could not be deleted." }, 500);
    }
    if (
      !isRecord(deleteDetails) ||
      (deleteDetails.storage_path !== null &&
        typeof deleteDetails.storage_path !== "string") ||
      typeof deleteDetails.retained !== "boolean"
    ) {
      console.error("The Moment deletion path was invalid.");
      return jsonResponse({ error: "This Moment could not be deleted." }, 500);
    }
    const storagePath = deleteDetails.storage_path;

    const { data: deletion, error: deleteError } = await userClient.rpc(
      "delete_moment_record",
      {
        p_moment_id: body.momentId,
        p_storage_path: storagePath,
      },
    );
    if (deleteError) {
      if (deleteError.code === "23503" || deleteError.code === "55000") {
        return jsonResponse(
          { error: "A retention hold was added. Refresh Moments and try again." },
          409,
        );
      }
      console.error("Could not delete the Moment record.", deleteError);
      return jsonResponse({ error: "The Moment could not be deleted." }, 500);
    }
    if (
      !isRecord(deletion) ||
      deletion.deleted !== true ||
      typeof deletion.retained !== "boolean" ||
      (deletion.purge_id !== null &&
        (typeof deletion.purge_id !== "string" ||
          !UUID_PATTERN.test(deletion.purge_id)))
    ) {
      console.error("The Moment deletion response was invalid.");
      return jsonResponse({ error: "The Moment could not be deleted." }, 500);
    }

    let mediaCleanupPending = false;
    if (
      !deletion.retained &&
      typeof deletion.purge_id === "string" &&
      typeof storagePath === "string"
    ) {
      try {
        await purgeMomentMedia(adminClient, [{
          id: deletion.purge_id,
          storage_path: storagePath,
        }]);
      } catch (cleanupError) {
        mediaCleanupPending = true;
        console.error(
          "Moment deleted; media cleanup was queued for retry.",
          cleanupError,
        );
      }
    }
    return jsonResponse(
      {
        deleted: true,
        retainedForRetention: deletion.retained,
        mediaCleanupPending,
      },
      200,
    );
  }

  return jsonResponse({ error: "Choose a valid Moments operation." }, 400);
});

function createMomentMediaUrl(
  supabaseUrl: string,
  authorId: string,
  momentId: string,
): string {
  const url = new URL("/functions/v1/moments", supabaseUrl);
  url.searchParams.set("operation", "media");
  url.searchParams.set("authorId", authorId);
  url.searchParams.set("momentId", momentId);
  return url.toString();
}

async function serveAuthorizedMomentMedia(
  request: Request,
  userClient: ReturnType<typeof createClient>,
  supabaseUrl: string,
  serviceRoleKey: string,
  viewerId: string,
): Promise<Response> {
  const url = new URL(request.url);
  const authorId = url.searchParams.get("authorId");
  const momentId = url.searchParams.get("momentId");
  if (
    url.searchParams.get("operation") !== "media" ||
    !authorId ||
    !UUID_PATTERN.test(authorId) ||
    !momentId ||
    !UUID_PATTERN.test(momentId)
  ) {
    return jsonResponse({ error: "Choose a valid Moment." }, 400);
  }

  const range = request.headers.get("Range");
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) {
    return jsonResponse({ error: "The media range is invalid." }, 400);
  }

  const { data, error } = await userClient.rpc("get_moments_for_author", {
    p_author_id: authorId,
  });
  if (error) {
    console.error("Could not verify Moment media access.", error);
    return jsonResponse({ error: "Moment media could not be opened." }, 500);
  }

  let rows: MomentRow[];
  try {
    rows = normalizeMomentRows(data, authorId, viewerId);
  } catch (error) {
    console.error("The authorized Moment media response was invalid.", error);
    return jsonResponse({ error: "Moment media could not be opened." }, 500);
  }
  const moment = rows.find((row) => row.moment_id === momentId);
  if (!moment || !moment.storage_path || !moment.mime_type) {
    return jsonResponse(
      { error: "This Moment is no longer available." },
      404,
    );
  }

  const encodedPath = moment.storage_path
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  const storageHeaders = new Headers({
    Authorization: `Bearer ${serviceRoleKey}`,
    apikey: serviceRoleKey,
  });
  if (range) storageHeaders.set("Range", range);

  let storageResponse: Response;
  try {
    storageResponse = await fetch(
      `${supabaseUrl}/storage/v1/object/authenticated/moments/${encodedPath}`,
      { headers: storageHeaders },
    );
  } catch (error) {
    console.error("Could not fetch authorized Moment media.", error);
    return jsonResponse({ error: "Moment media could not be opened." }, 502);
  }
  if (storageResponse.status === 404) {
    return jsonResponse({ error: "This Moment is no longer available." }, 404);
  }
  if (storageResponse.status === 416) {
    const headers = new Headers(corsHeaders);
    const contentRange = storageResponse.headers.get("Content-Range");
    if (contentRange) headers.set("Content-Range", contentRange);
    headers.set("Cache-Control", "private, no-store");
    return new Response(null, { status: 416, headers });
  }
  if (!storageResponse.ok || !storageResponse.body) {
    console.error(
      "Moment storage returned an unexpected response.",
      storageResponse.status,
    );
    return jsonResponse({ error: "Moment media could not be opened." }, 502);
  }

  const responseHeaders = new Headers(corsHeaders);
  responseHeaders.set("Content-Type", moment.mime_type);
  responseHeaders.set("Cache-Control", "private, no-store, max-age=0");
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set(
    "Accept-Ranges",
    storageResponse.headers.get("Accept-Ranges") ?? "bytes",
  );
  for (const headerName of ["Content-Length", "Content-Range", "ETag"]) {
    const value = storageResponse.headers.get(headerName);
    if (value) responseHeaders.set(headerName, value);
  }
  return new Response(storageResponse.body, {
    status: storageResponse.status,
    headers: responseHeaders,
  });
}

async function cleanupExpiredMoments(
  adminClient: ReturnType<typeof createClient>,
): Promise<{ mediaRecords: number; textRecords: number }> {
  const { data: queuedCount, error: queueError } = await adminClient.rpc(
    "queue_expired_moment_media_purges",
  );
  if (queueError) {
    console.error("Could not queue expired Moment media.", queueError);
    throw new Error("Could not queue expired Moment media.");
  }
  if (typeof queuedCount !== "number") {
    throw new Error("The expired Moment queue response was invalid.");
  }

  const mediaRecords = await purgePendingMomentMedia(adminClient);
  const { data: deletedTextRecords, error: textDeleteError } =
    await adminClient.rpc("delete_expired_text_moments");
  if (textDeleteError) {
    console.error("Could not clean expired text Moments.", textDeleteError);
    throw new Error("Could not clean expired text Moments.");
  }
  if (typeof deletedTextRecords !== "number") {
    throw new Error("The expired text Moment cleanup response was invalid.");
  }
  return {
    mediaRecords,
    textRecords: deletedTextRecords,
  };
}

async function purgePendingMomentMedia(
  adminClient: ReturnType<typeof createClient>,
): Promise<number> {
  const { data, error } = await adminClient.rpc(
    "get_pending_moment_media_purges",
  );
  if (error) {
    console.error("Could not load queued Moment media purges.", error);
    throw new Error("Could not load queued Moment media purges.");
  }
  if (!Array.isArray(data)) {
    throw new Error("The queued Moment media response was invalid.");
  }

  const rows: MomentMediaPurgeRow[] = data.map((row) => {
    if (
      !isRecord(row) ||
      typeof row.id !== "string" ||
      !UUID_PATTERN.test(row.id) ||
      typeof row.storage_path !== "string"
    ) {
      throw new Error("A queued Moment media purge was invalid.");
    }
    return { id: row.id, storage_path: row.storage_path };
  });
  return purgeMomentMedia(adminClient, rows);
}

async function purgeMomentMedia(
  adminClient: ReturnType<typeof createClient>,
  rows: MomentMediaPurgeRow[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const { error: storageError } = await adminClient.storage
    .from("moments")
    .remove(rows.map((row) => row.storage_path));
  if (storageError) {
    console.error("Could not remove queued Moment media.", storageError);
    throw new Error("Could not remove queued Moment media.");
  }

  const { data: completedCount, error: completionError } =
    await adminClient.rpc("complete_moment_media_purges", {
      p_purge_ids: rows.map((row) => row.id),
    });
  if (completionError) {
    console.error("Could not complete Moment media purges.", completionError);
    throw new Error("Could not complete Moment media purges.");
  }
  if (typeof completedCount !== "number" || completedCount !== rows.length) {
    throw new Error("The Moment media purge completion response was invalid.");
  }
  return completedCount;
}

async function signOptionalProfilePhotos(
  adminClient: ReturnType<typeof createClient>,
  paths: string[],
): Promise<Map<string, string>> {
  const uniquePaths = [...new Set(paths)];
  if (uniquePaths.length === 0) return new Map();

  try {
    const { data, error } = await adminClient.storage
      .from("profile-photos")
      .createSignedUrls(uniquePaths, PROFILE_PHOTO_URL_TTL_SECONDS);
    if (error) {
      console.error("Could not sign Moment profile photos.", error);
      return new Map();
    }

    const urls = new Map<string, string>();
    for (const item of data) {
      if (item.path && item.signedUrl && !item.error) {
        urls.set(item.path, item.signedUrl);
      } else {
        console.error("A Moment profile photo could not be signed.", item.error);
      }
    }
    return urls;
  } catch (cause) {
    console.error("Could not sign Moment profile photos.", cause);
    return new Map();
  }
}

function normalizeFeedRows(value: unknown): FeedRow[] {
  if (!Array.isArray(value)) throw new Error("Expected an array.");
  return value.map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.author_id !== "string" ||
      !UUID_PATTERN.test(entry.author_id) ||
      typeof entry.author_name !== "string" ||
      (entry.avatar_path !== null && typeof entry.avatar_path !== "string") ||
      typeof entry.moment_count !== "number" ||
      !Number.isInteger(entry.moment_count) ||
      entry.moment_count < 1 ||
      typeof entry.latest_moment_at !== "string" ||
      Number.isNaN(Date.parse(entry.latest_moment_at)) ||
      !Array.isArray(entry.viewed_statuses) ||
      entry.viewed_statuses.length !== entry.moment_count ||
      !entry.viewed_statuses.every((viewed) => typeof viewed === "boolean")
    ) {
      throw new Error("Invalid author record.");
    }
    if (
      typeof entry.avatar_path === "string" &&
      !entry.avatar_path.startsWith(`${entry.author_id}/`)
    ) {
      throw new Error("Profile photo path does not match the author.");
    }
    return {
      author_id: entry.author_id,
      author_name: entry.author_name,
      avatar_path: entry.avatar_path,
      moment_count: entry.moment_count,
      latest_moment_at: entry.latest_moment_at,
      viewed_statuses: entry.viewed_statuses,
    };
  });
}

function normalizeMomentRows(
  value: unknown,
  authorId: string,
  viewerId: string,
): MomentRow[] {
  if (!Array.isArray(value)) throw new Error("Expected an array.");
  return value.map((entry) => {
    if (!isRecord(entry)) throw new Error("Invalid Moment record.");
    const audienceType = entry.audience_type;
    if (
      audienceType !== null &&
      !isMomentAudienceMode(audienceType)
    ) {
      throw new Error("Invalid Moment audience.");
    }
    if (
      typeof entry.moment_id !== "string" ||
      !UUID_PATTERN.test(entry.moment_id) ||
      entry.author_id !== authorId ||
      typeof entry.author_name !== "string" ||
      (entry.avatar_path !== null && typeof entry.avatar_path !== "string") ||
      (entry.media_type !== "image" &&
        entry.media_type !== "video" &&
        entry.media_type !== "text") ||
      typeof entry.caption !== "string" ||
      typeof entry.created_at !== "string" ||
      Number.isNaN(Date.parse(entry.created_at)) ||
      typeof entry.expires_at !== "string" ||
      Number.isNaN(Date.parse(entry.expires_at)) ||
      !Array.isArray(entry.audience_members) ||
      Date.parse(entry.expires_at) <= Date.now()
    ) {
      throw new Error("Invalid Moment record.");
    }
    if (entry.media_type === "text") {
      if (
        entry.storage_path !== null ||
        entry.mime_type !== null ||
        !entry.caption.trim()
      ) {
        throw new Error("Invalid text Moment record.");
      }
    } else if (
      typeof entry.storage_path !== "string" ||
      !entry.storage_path.startsWith(`${authorId}/`) ||
      typeof entry.mime_type !== "string"
    ) {
      throw new Error("Invalid Moment media record.");
    }
    if (
      (authorId === viewerId && audienceType === null) ||
      (authorId !== viewerId &&
        (audienceType !== null || entry.audience_members.length > 0))
    ) {
      throw new Error("Moment audience details were exposed incorrectly.");
    }
    if (
      typeof entry.avatar_path === "string" &&
      !entry.avatar_path.startsWith(`${authorId}/`)
    ) {
      throw new Error("Profile photo path does not match the author.");
    }
    return {
      moment_id: entry.moment_id,
      author_id: entry.author_id,
      author_name: entry.author_name,
      avatar_path: entry.avatar_path,
      storage_path: entry.storage_path,
      media_type: entry.media_type,
      mime_type: entry.mime_type,
      caption: entry.caption,
      created_at: entry.created_at,
      expires_at: entry.expires_at,
      audience_type: audienceType,
      audience_members: normalizeAudienceMembers(entry.audience_members),
    };
  });
}

function normalizeMomentReactions(value: unknown): Array<{
  value: MomentReactionValue;
  count: number;
  reactedByMe: boolean;
}> {
  if (!Array.isArray(value)) throw new Error("Expected an array.");
  return value.map((entry) => {
    if (
      !isRecord(entry) ||
      !isMomentReactionValue(entry.value) ||
      typeof entry.count !== "number" ||
      !Number.isInteger(entry.count) ||
      entry.count < 1 ||
      typeof entry.reactedByMe !== "boolean"
    ) {
      throw new Error("Invalid Moment reaction.");
    }
    return {
      value: entry.value,
      count: entry.count,
      reactedByMe: entry.reactedByMe,
    };
  });
}

function normalizeMomentViewerRows(value: unknown): MomentViewerRow[] {
  if (!Array.isArray(value)) throw new Error("Expected an array.");
  return value.map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.display_name !== "string" ||
      (entry.avatar_path !== null &&
        typeof entry.avatar_path !== "string") ||
      typeof entry.viewed_at !== "string" ||
      Number.isNaN(Date.parse(entry.viewed_at)) ||
      (entry.reaction !== undefined &&
        entry.reaction !== null &&
        !isMomentReactionValue(entry.reaction))
    ) {
      throw new Error("Invalid Moment viewer.");
    }
    return {
      display_name: entry.display_name,
      avatar_path: entry.avatar_path,
      viewed_at: entry.viewed_at,
      reaction: isMomentReactionValue(entry.reaction) ? entry.reaction : null,
    };
  });
}

function normalizeAudiencePayload(value: unknown): MomentAudiencePayload | null {
  if (
    !isRecord(value) ||
    !isMomentAudienceMode(value.mode) ||
    !Array.isArray(value.userIds) ||
    value.userIds.length > 100
  ) {
    return null;
  }
  const userIds = value.userIds.filter(
    (userId): userId is string =>
      typeof userId === "string" && UUID_PATTERN.test(userId),
  );
  if (userIds.length !== value.userIds.length) {
    return null;
  }
  return {
    mode: value.mode,
    userIds,
  };
}

function normalizeAudienceMembers(
  value: unknown,
): Array<{ userId: string; displayName: string }> {
  if (!Array.isArray(value)) throw new Error("Expected an audience list.");
  return value.map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.userId !== "string" ||
      !UUID_PATTERN.test(entry.userId) ||
      typeof entry.displayName !== "string"
    ) {
      throw new Error("Invalid audience member.");
    }
    return { userId: entry.userId, displayName: entry.displayName };
  });
}

function isMomentAudienceMode(value: unknown): value is MomentAudienceMode {
  return (
    value === "everyone" ||
    value === "matches" ||
    value === "chosen" ||
    value === "hide_from"
  );
}

function isMomentReactionValue(
  value: unknown,
): value is MomentReactionValue {
  return (
    value === "heart" ||
    value === "laugh" ||
    value === "wow" ||
    value === "celebrate" ||
    value === "support"
  );
}

function handleMomentAccessError(
  error: { code?: string; message: string },
  fallback: string,
  logMessage: string,
): Response {
  if (error.code === "42501") {
    return jsonResponse({ error: error.message }, 403);
  }
  if (error.code === "P0002") {
    return jsonResponse({ error: error.message }, 404);
  }
  if (error.code === "22023") {
    return jsonResponse({ error: error.message }, 400);
  }
  console.error(logMessage, error);
  return jsonResponse({ error: fallback }, 500);
}

async function readRequestBody(request: Request): Promise<JsonRecord | null> {
  try {
    const body: unknown = await request.json();
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonResponse(body: JsonRecord, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
