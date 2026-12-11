import { supabaseClient } from "../lib/supabaseClient";

type JsonRecord = Record<string, unknown>;

export type ManagedStaffMember = {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  status: "invited" | "active" | "suspended" | "disabled";
  createdAt: string;
  invitedAt: string;
  activatedAt: string | null;
  roles: Array<{ code: string; name: string }>;
};

export type StaffManagementPage = {
  staff: ManagedStaffMember[];
  page: number;
  pageSize: number;
  total: number;
};

export type StaffPermission = { code: string; description: string };
export type StaffRole = {
  code: string;
  name: string;
  description: string;
  permissions: StaffPermission[];
  assignedStaffCount: number;
};
export type StaffRoleCatalog = {
  roles: StaffRole[];
  permissions: StaffPermission[];
};
export type StaffSystemOverview = {
  staff: {
    active: number;
    invited: number;
    suspended: number;
    disabled: number;
  };
  roleCount: number;
  permissionCount: number;
  latestAuditEventAt: string | null;
  invitationLimitPerHour: number;
};
export type StaffAccountProfile = {
  staffId: string;
  userId: string;
  fullName: string;
  email: string;
  status: "active" | "invited" | "suspended" | "disabled";
  department: string;
  availability: "available" | "busy" | "away" | "offline";
  availabilityUpdatedAt: string | null;
  lastLoginAt: string | null;
  profilePhotoPath: string | null;
  roles: Array<{ code: string; name: string }>;
  permissions: StaffPermission[];
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.length) {
    throw new Error(`Staff administration data is invalid: ${field}.`);
  }
  return value;
}

function requiredCount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Staff administration data is invalid: ${field}.`);
  }
  return value;
}

function parsePermission(value: unknown, field: string): StaffPermission {
  if (!isRecord(value)) {
    throw new Error(`Staff administration data is invalid: ${field}.`);
  }
  return {
    code: requiredString(value.code, `${field}.code`),
    description: requiredString(value.description, `${field}.description`),
  };
}

function parseStaffMember(value: unknown, index: number): ManagedStaffMember {
  const field = `staff[${index}]`;
  if (!isRecord(value) || !Array.isArray(value.roles)) {
    throw new Error(`Staff administration data is invalid: ${field}.`);
  }
  const status = value.status;
  if (
    status !== "invited" &&
    status !== "active" &&
    status !== "suspended" &&
    status !== "disabled"
  ) {
    throw new Error(`Staff administration data is invalid: ${field}.status.`);
  }
  const roles = value.roles.map((role, roleIndex) => {
    if (!isRecord(role)) {
      throw new Error(`Staff administration data is invalid: ${field}.roles[${roleIndex}].`);
    }
    return {
      code: requiredString(role.code, `${field}.roles[${roleIndex}].code`),
      name: requiredString(role.name, `${field}.roles[${roleIndex}].name`),
    };
  });
  return {
    id: requiredString(value.id, `${field}.id`),
    userId: requiredString(value.user_id, `${field}.user_id`),
    fullName: requiredString(value.full_name, `${field}.full_name`),
    email: requiredString(value.email, `${field}.email`),
    status,
    createdAt: requiredString(value.created_at, `${field}.created_at`),
    invitedAt: requiredString(value.invited_at, `${field}.invited_at`),
    activatedAt:
      value.activated_at === null
        ? null
        : requiredString(value.activated_at, `${field}.activated_at`),
    roles,
  };
}

async function rpc(name: string, args?: JsonRecord): Promise<unknown> {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff administration.");
  }
  const { data, error } = await supabaseClient.rpc(name, args);
  if (error) {
    throw new Error(`Staff administration request failed: ${error.message}`);
  }
  return data;
}

export async function getStaffManagementData(input: {
  page: number;
  pageSize: number;
  search: string;
  status: string;
}): Promise<StaffManagementPage> {
  const value = await rpc("get_staff_management_data", {
    p_page: input.page,
    p_page_size: input.pageSize,
    p_search: input.search.trim() || null,
    p_status: input.status,
  });
  if (!isRecord(value) || !Array.isArray(value.staff)) {
    throw new Error("Staff directory returned an invalid response.");
  }
  return {
    staff: value.staff.map(parseStaffMember),
    page: requiredCount(value.page, "page"),
    pageSize: requiredCount(value.page_size, "page_size"),
    total: requiredCount(value.total, "total"),
  };
}

export async function getStaffRoleCatalog(): Promise<StaffRoleCatalog> {
  const value = await rpc("get_staff_role_catalog");
  if (!isRecord(value) || !Array.isArray(value.roles) || !Array.isArray(value.permissions)) {
    throw new Error("Staff role catalog returned an invalid response.");
  }
  const roles = value.roles.map((role, index): StaffRole => {
    if (!isRecord(role) || !Array.isArray(role.permissions)) {
      throw new Error(`Staff role catalog is invalid at role ${index + 1}.`);
    }
    return {
      code: requiredString(role.code, `roles[${index}].code`),
      name: requiredString(role.name, `roles[${index}].name`),
      description: requiredString(role.description, `roles[${index}].description`),
      permissions: role.permissions.map((permission, permissionIndex) =>
        parsePermission(permission, `roles[${index}].permissions[${permissionIndex}]`),
      ),
      assignedStaffCount: requiredCount(
        role.assigned_staff_count,
        `roles[${index}].assigned_staff_count`,
      ),
    };
  });
  return {
    roles,
    permissions: value.permissions.map((permission, index) =>
      parsePermission(permission, `permissions[${index}]`),
    ),
  };
}

export async function getStaffSystemOverview(): Promise<StaffSystemOverview> {
  const value = await rpc("get_staff_system_overview");
  if (!isRecord(value) || !isRecord(value.staff)) {
    throw new Error("System overview returned an invalid response.");
  }
  return {
    staff: {
      active: requiredCount(value.staff.active, "staff.active"),
      invited: requiredCount(value.staff.invited, "staff.invited"),
      suspended: requiredCount(value.staff.suspended, "staff.suspended"),
      disabled: requiredCount(value.staff.disabled, "staff.disabled"),
    },
    roleCount: requiredCount(value.role_count, "role_count"),
    permissionCount: requiredCount(value.permission_count, "permission_count"),
    latestAuditEventAt:
      value.latest_audit_event_at === null
        ? null
        : requiredString(value.latest_audit_event_at, "latest_audit_event_at"),
    invitationLimitPerHour: requiredCount(
      value.invitation_limit_per_hour,
      "invitation_limit_per_hour",
    ),
  };
}

export async function getMyStaffProfile(): Promise<StaffAccountProfile> {
  const value = await rpc("get_my_staff_profile");
  if (!isRecord(value) || !Array.isArray(value.roles)) {
    throw new Error("Your staff profile returned an invalid response.");
  }
  const status = value.status;
  if (
    status !== "active" &&
    status !== "invited" &&
    status !== "suspended" &&
    status !== "disabled"
  ) {
    throw new Error("Your staff profile returned an invalid account status.");
  }
  if (
    value.profile_photo_path !== null &&
    typeof value.profile_photo_path !== "string"
  ) {
    throw new Error("Your staff profile returned an invalid profile photo.");
  }
  if (!Array.isArray(value.permissions)) {
    throw new Error("Your staff permissions returned an invalid response.");
  }
  return {
    staffId: requiredString(value.staff_id, "staff_id"),
    userId: requiredString(value.user_id, "user_id"),
    fullName: requiredString(value.full_name, "full_name"),
    email: requiredString(value.email, "email"),
    status,
    department: typeof value.department === "string" ? value.department : "General",
    availability:
      value.availability === "available" ||
      value.availability === "busy" ||
      value.availability === "away" ||
      value.availability === "offline"
        ? value.availability
        : "offline",
    availabilityUpdatedAt:
      typeof value.availability_updated_at === "string"
        ? value.availability_updated_at
        : null,
    lastLoginAt:
      typeof value.last_login_at === "string" ? value.last_login_at : null,
    profilePhotoPath: value.profile_photo_path,
    roles: value.roles.map((role, index) => {
      if (!isRecord(role)) {
        throw new Error(`Your staff role is invalid at row ${index + 1}.`);
      }
      return {
        code: requiredString(role.code, `roles[${index}].code`),
        name: requiredString(role.name, `roles[${index}].name`),
      };
    }),
    permissions: value.permissions.map((permission, index) => {
      if (!isRecord(permission)) {
        throw new Error(`Your staff permission is invalid at row ${index + 1}.`);
      }
      return {
        code: requiredString(permission.code, `permissions[${index}].code`),
        description:
          typeof permission.description === "string"
            ? permission.description
            : "",
      };
    }),
  };
}

export async function updateMyStaffProfile(input: {
  fullName: string;
  profilePhotoPath: string | null;
}): Promise<void> {
  await rpc("update_my_staff_profile", {
    p_full_name: input.fullName.trim(),
    p_profile_photo_path: input.profilePhotoPath,
  });
}

export async function updateMyStaffAvailability(
  availability: "available" | "busy" | "away" | "offline",
): Promise<void> {
  await rpc("update_my_staff_availability", {
    p_availability: availability,
  });
}

export async function changeMyStaffPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff account access.");
  }
  const {
    data: { user },
    error: userError,
  } = await supabaseClient.auth.getUser();
  if (userError || !user?.email) {
    throw new Error("Your staff sign-in could not be verified. Sign in again and retry.");
  }
  const { error: reauthenticationError } =
    await supabaseClient.auth.signInWithPassword({
      email: user.email,
      password: input.currentPassword,
    });
  if (reauthenticationError) {
    throw new Error("The current password is incorrect.");
  }
  const { error: passwordError } = await supabaseClient.auth.updateUser({
    password: input.newPassword,
  });
  if (passwordError) {
    throw new Error(`The password could not be changed: ${passwordError.message}`);
  }
}

export async function changeStaffMemberStatus(input: {
  staffMemberId: string;
  action: "suspend" | "reactivate";
  reason: string;
}): Promise<void> {
  await rpc("manage_staff_member_status", {
    p_staff_member_id: input.staffMemberId,
    p_action: input.action,
    p_reason: input.reason,
  });
}

export async function changeStaffRoleAssignment(input: {
  staffMemberId: string;
  roleCode: string;
  action: "grant" | "revoke";
  reason: string;
}): Promise<void> {
  await rpc("manage_staff_role_assignment", {
    p_staff_member_id: input.staffMemberId,
    p_role_code: input.roleCode,
    p_action: input.action,
    p_reason: input.reason,
  });
}

export async function inviteStaffMember(input: {
  email: string;
  fullName: string;
  roleCodes: string[];
}): Promise<void> {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff administration.");
  }
  const { data, error } = await supabaseClient.functions.invoke("invite-staff", {
    body: {
      email: input.email,
      full_name: input.fullName,
      role_codes: input.roleCodes,
    },
  });
  if (error) {
    throw new Error(`Staff invitation could not be sent: ${error.message}`);
  }
  if (!isRecord(data) || data.success !== true) {
    const message = isRecord(data) && typeof data.error === "string"
      ? data.error
      : "Staff invitation returned an invalid response.";
    throw new Error(message);
  }
}
