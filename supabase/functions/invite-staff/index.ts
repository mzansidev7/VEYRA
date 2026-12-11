import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const developmentOrigins = [
  "http://localhost:5173",
  "http://localhost:4173",
  "http://localhost:8081",
  "http://localhost:8082",
];

Deno.serve(async (request: Request) => {
  const allowedOrigins = [
    ...developmentOrigins,
    ...(Deno.env.get("SUPPORT_PORTAL_ALLOWED_ORIGINS") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  ];
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigins.includes(origin)) {
    return jsonResponse({ error: "Origin is not allowed." }, 403);
  }
  const corsHeaders: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin) corsHeaders["Access-Control-Allow-Origin"] = origin;

  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, corsHeaders);
  }
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Authentication is required." }, 401, corsHeaders);
  }
  if (Number(request.headers.get("Content-Length") ?? 0) > 16_384) {
    return jsonResponse({ error: "Request is too large." }, 413, corsHeaders);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const siteUrl = Deno.env.get("SUPPORT_PORTAL_SITE_URL");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !siteUrl) {
    return jsonResponse({ error: "Staff invitations are not configured." }, 500, corsHeaders);
  }

  let redirectTo: string;
  try {
    const parsedSiteUrl = new URL(siteUrl);
    if (
      parsedSiteUrl.protocol !== "https:" &&
      parsedSiteUrl.hostname !== "localhost"
    ) {
      throw new Error("Invalid portal URL.");
    }
    if (!allowedOrigins.includes(parsedSiteUrl.origin)) {
      throw new Error("Portal URL origin is not allowed.");
    }
    redirectTo = parsedSiteUrl.origin;
  } catch {
    return jsonResponse(
      { error: "Staff invitation redirect URL is not allowed." },
      500,
      corsHeaders,
    );
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user: actor },
    error: authError,
  } = await authClient.auth.getUser();
  if (authError || !actor) {
    return jsonResponse(
      { error: "Your session is invalid or expired." },
      401,
      corsHeaders,
    );
  }

  const { data: access, error: accessError } =
    await authClient.rpc("get_my_staff_access");
  if (
    accessError ||
    !isRecord(access) ||
    typeof access.id !== "string" ||
    !Array.isArray(access.permissions) ||
    !access.permissions.every((permission) => typeof permission === "string") ||
    !Array.isArray(access.roles)
  ) {
    return jsonResponse({ error: "Staff access could not be verified." }, 403, corsHeaders);
  }
  if (
    !access.permissions.includes("staff.manage") ||
    !access.permissions.includes("roles.manage")
  ) {
    return jsonResponse({ error: "Staff and role management access is required." }, 403, corsHeaders);
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 16_384) {
      return jsonResponse({ error: "Request is too large." }, 413, corsHeaders);
    }
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400, corsHeaders);
  }
  if (!isRecord(body)) {
    return jsonResponse({ error: "Request body must be an object." }, 400, corsHeaders);
  }

  const email = typeof body.email === "string"
    ? body.email.trim().toLowerCase()
    : "";
  const fullName = typeof body.full_name === "string"
    ? body.full_name.trim()
    : "";
  const roleCodes = Array.isArray(body.role_codes)
    ? [...new Set(body.role_codes.filter(isRoleCode))]
    : [];
  if (
    !isValidEmail(email) ||
    fullName.length < 1 ||
    fullName.length > 120 ||
    [...fullName].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    }) ||
    roleCodes.length === 0 ||
    roleCodes.length > 9
  ) {
    return jsonResponse(
      { error: "Provide a valid email, full name, and one or more valid roles." },
      400,
      corsHeaders,
    );
  }
  if (actor.email?.toLowerCase() === email) {
    return jsonResponse({ error: "You cannot invite your own account." }, 400, corsHeaders);
  }
  if (
    roleCodes.includes("super_admin") &&
    !access.roles.some(
      (role) => isRecord(role) && role.code === "super_admin",
    )
  ) {
    return jsonResponse(
      { error: "Only a Super Admin can assign the Super Admin role." },
      403,
      corsHeaders,
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: roles, error: rolesError } = await adminClient
    .from("staff_roles")
    .select("code")
    .in("code", roleCodes);
  if (rolesError || roles?.length !== roleCodes.length) {
    return jsonResponse({ error: "One or more selected roles are unavailable." }, 400, corsHeaders);
  }

  const { data: rateAllowed, error: rateLimitError } = await authClient.rpc(
    "consume_staff_invitation_rate_limit",
  );
  if (rateLimitError) {
    return jsonResponse({ error: "Unable to verify invitation rate limits." }, 500, corsHeaders);
  }
  if (!rateAllowed) {
    return jsonResponse({ error: "Invitation limit reached. Try again later." }, 429, corsHeaders);
  }

  const { data: invitation, error: invitationError } =
    await adminClient.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName },
      redirectTo,
    });
  if (invitationError || !invitation.user) {
    return jsonResponse(
      { error: "Unable to send the staff invitation for this address." },
      409,
      corsHeaders,
    );
  }

  const userId = invitation.user.id;
  const { data: member, error: memberError } = await adminClient
    .from("staff_members")
    .insert({
      user_id: userId,
      full_name: fullName,
      email,
      status: "invited",
    })
    .select("id")
    .single();
  if (memberError || !member) {
    const rollbackError = await removeInvitedUser(adminClient, userId);
    return jsonResponse(
      {
        error: rollbackError
          ? "Unable to save the invitation; operator review is required."
          : "Unable to save the staff invitation.",
      },
      500,
      corsHeaders,
    );
  }

  const { error: assignmentError } = await adminClient
    .from("staff_role_assignments")
    .insert(
      roleCodes.map((roleCode) => ({
        staff_member_id: member.id,
        role_code: roleCode,
        assigned_by: actor.id,
      })),
    );
  if (assignmentError) {
    const rollbackError = await removeInvitedUser(adminClient, userId);
    return jsonResponse(
      {
        error: rollbackError
          ? "Unable to assign roles; operator review is required."
          : "Unable to assign the selected staff roles.",
      },
      500,
      corsHeaders,
    );
  }

  const { error: auditError } = await adminClient.from("staff_audit_logs").insert({
    actor_staff_member_id: access.id,
    actor_user_id: actor.id,
    target_user_id: userId,
    action: "staff.invited",
    details: { role_codes: roleCodes },
  });
  if (auditError) {
    const rollbackError = await removeInvitedUser(adminClient, userId);
    return jsonResponse(
      {
        error: rollbackError
          ? "Unable to record the invitation audit event; operator review is required."
          : "Unable to record the staff invitation audit event.",
      },
      500,
      corsHeaders,
    );
  }

  return jsonResponse(
    { success: true, staff_member_id: member.id },
    201,
    corsHeaders,
  );
});

async function removeInvitedUser(
  client: {
    auth: {
      admin: {
        deleteUser(userId: string): Promise<{ error: { message: string } | null }>;
      };
    };
  },
  userId: string,
) {
  const { error } = await client.auth.admin.deleteUser(userId);
  return error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRoleCode(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9_]{1,39}$/.test(value);
}

function isValidEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
