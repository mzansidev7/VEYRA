import { supabaseClient } from "../lib/supabaseClient";

export type StaffAppRelease = {
  id: string;
  version: string;
  description: string;
  downloadUrl: string | null;
  mediaCount: number;
  publishedAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}

function parseRelease(value: unknown, index: number): StaffAppRelease {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.version !== "string" ||
    typeof value.description !== "string" ||
    (value.download_url !== null && !isHttpsUrl(value.download_url)) ||
    !Array.isArray(value.media) ||
    typeof value.published_at !== "string"
  ) {
    throw new Error(`Published release is invalid at row ${index + 1}.`);
  }
  const mediaCount = value.media.reduce((count, item, mediaIndex) => {
    if (
      !isRecord(item) ||
      (item.kind !== "image" && item.kind !== "video") ||
      !isHttpsUrl(item.url)
    ) {
      throw new Error(
        `Release media is invalid at row ${index + 1}, item ${mediaIndex + 1}.`,
      );
    }
    return count + 1;
  }, 0);

  return {
    id: value.id,
    version: value.version,
    description: value.description,
    downloadUrl: typeof value.download_url === "string" ? value.download_url : null,
    mediaCount,
    publishedAt: value.published_at,
  };
}

function getClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for app release updates.");
  }
  return supabaseClient;
}

export async function getStaffAppReleases(): Promise<StaffAppRelease[]> {
  const { data, error } = await getClient().rpc("get_app_release_updates");
  if (error) {
    throw new Error(`Release updates could not be loaded: ${error.message}`);
  }
  if (!Array.isArray(data)) {
    throw new Error("Release updates returned an invalid response.");
  }
  return data.map(parseRelease);
}

export async function publishStaffAppRelease(input: {
  version: string;
  description: string;
  downloadUrl: string | null;
}): Promise<StaffAppRelease> {
  const { data, error } = await getClient().rpc("publish_app_release", {
    p_version: input.version,
    p_description: input.description,
    p_download_url: input.downloadUrl,
    p_media: [],
  });
  if (error) {
    throw new Error(`The app release could not be published: ${error.message}`);
  }
  return parseRelease(data, 0);
}
