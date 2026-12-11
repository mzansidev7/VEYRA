import { supabaseClient } from "../lib/supabaseClient";

export type AppRoute = "member" | "staff" | "restricted";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function getMyAppRoute(): Promise<AppRoute> {
  if (!supabaseClient) {
    throw new Error("Staff access verification is not configured.");
  }

  const { data, error } = await supabaseClient.rpc("get_my_app_route");
  if (error) {
    throw new Error(`Could not verify staff access: ${error.message}`);
  }

  if (data === "member" || data === "staff" || data === "restricted") {
    return data;
  }

  throw new Error("Staff access verification returned an invalid response.");
}

export async function hasMyStaffPermission(
  permission: string,
): Promise<boolean> {
  if (!supabaseClient) {
    throw new Error("Staff access verification is not configured.");
  }

  const { data, error } = await supabaseClient.rpc("staff_has_permission", {
    p_permission: permission,
  });
  if (error) {
    throw new Error(`Could not verify staff permissions: ${error.message}`);
  }
  if (typeof data !== "boolean") {
    throw new Error("Staff permission verification returned an invalid response.");
  }
  return data;
}

export async function getMyStaffRoleCodes(): Promise<string[]> {
  if (!supabaseClient) {
    throw new Error("Staff access verification is not configured.");
  }

  const { data, error } = await supabaseClient.rpc("get_my_staff_access");
  if (error) {
    throw new Error(`Could not verify staff roles: ${error.message}`);
  }
  if (!isRecord(data) || !Array.isArray(data.roles)) {
    throw new Error("Staff role verification returned an invalid response.");
  }

  return data.roles.map((role: unknown, index: number) => {
    if (
      typeof role !== "object" ||
      role === null ||
      !("code" in role) ||
      typeof role.code !== "string"
    ) {
      throw new Error(`Staff role verification returned an invalid role at row ${index + 1}.`);
    }
    return role.code;
  });
}
