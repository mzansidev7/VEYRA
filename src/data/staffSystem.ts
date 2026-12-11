import { supabaseClient } from "../lib/supabaseClient";

export type StaffAuditEvent = {
  id: string;
  action: string;
  createdAt: string;
  actorUserId: string | null;
  targetUserId: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function getStaffAuditEvents(
  limit = 5,
  offset = 0,
): Promise<StaffAuditEvent[]> {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff system access.");
  }
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(offset) ||
    offset < 0
  ) {
    throw new Error("Staff audit event pagination is invalid.");
  }

  const { data, error } = await supabaseClient
    .from("staff_audit_logs")
    .select("id,action,created_at,actor_user_id,target_user_id")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    throw new Error(`Staff audit events could not be loaded: ${error.message}`);
  }
  if (!Array.isArray(data)) {
    throw new Error("Staff audit events returned an invalid response.");
  }

  return data.map((event, index) => {
    if (
      !isRecord(event) ||
      typeof event.id !== "string" ||
      typeof event.action !== "string" ||
      typeof event.created_at !== "string" ||
      (event.actor_user_id !== null && typeof event.actor_user_id !== "string") ||
      (event.target_user_id !== null && typeof event.target_user_id !== "string")
    ) {
      throw new Error(`Staff audit event is invalid at row ${index + 1}.`);
    }

    return {
      id: event.id,
      action: event.action,
      createdAt: event.created_at,
      actorUserId: event.actor_user_id,
      targetUserId: event.target_user_id,
    };
  });
}

export type MyStaffAccess = {
  fullName: string;
  email: string;
  roles: Array<{ code: string; name: string }>;
  permissions: string[];
};

export async function getMyStaffAccess(): Promise<MyStaffAccess> {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff system access.");
  }

  const { data, error } = await supabaseClient.rpc("get_my_staff_access");
  if (error) {
    throw new Error(`Your staff access could not be loaded: ${error.message}`);
  }
  if (
    !isRecord(data) ||
    typeof data.full_name !== "string" ||
    typeof data.email !== "string" ||
    !Array.isArray(data.roles) ||
    !Array.isArray(data.permissions)
  ) {
    throw new Error("Your staff access returned an invalid response.");
  }

  const roles = data.roles.map((role, index) => {
    if (
      !isRecord(role) ||
      typeof role.code !== "string" ||
      typeof role.name !== "string"
    ) {
      throw new Error(`Your staff role is invalid at row ${index + 1}.`);
    }
    return { code: role.code, name: role.name };
  });
  const permissions = data.permissions.map((permission, index) => {
    if (typeof permission !== "string") {
      throw new Error(`Your staff permission is invalid at row ${index + 1}.`);
    }
    return permission;
  });

  return {
    fullName: data.full_name,
    email: data.email,
    roles,
    permissions,
  };
}
