export type StaffMemberDirectoryItem = {
  userId: string;
  displayName: string;
  createdAt: string;
  lastActiveAt: string | null;
  accountStatus: "active" | "suspended";
};

export type StaffMemberDirectoryResult = {
  members: StaffMemberDirectoryItem[];
  page: number;
  pageSize: number;
  total: number;
};

export type StaffMemberDetails = {
  member: {
    userId: string;
    displayName: string;
    email: string | null;
    createdAt: string;
    accountStatus: "active" | "suspended";
    lastActiveAt: string | null;
    city: string | null;
    province: string | null;
    country: string | null;
  };
  profile: {
    bio: string | null;
    interests: string[];
    intentions: string[];
  };
  verification: {
    photoStatus: string;
    identityStatus: string;
  } | null;
  activity: Record<string, number>;
  safety: {
    blockCount: number;
    reports: Array<{
      id: string;
      reason: string;
      status: string;
      priority: string;
      createdAt: string;
    }> | null;
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nullableString(value: unknown, field: string): string | null {
  if (value !== null && typeof value !== "string") {
    throw new Error(`Member details returned an invalid ${field}.`);
  }
  return value;
}

function stringArray(value: unknown, field: string): string[] {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string")
  ) {
    throw new Error(`Member details returned invalid ${field}.`);
  }
  return value;
}

function requiredCount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Member directory returned an invalid ${field}.`);
  }
  return value;
}

function parseMember(value: unknown): StaffMemberDirectoryItem {
  if (
    !isRecord(value) ||
    typeof value.user_id !== "string" ||
    typeof value.display_name !== "string" ||
    typeof value.created_at !== "string" ||
    (value.account_status !== "active" &&
      value.account_status !== "suspended") ||
    (value.last_active_at !== null &&
      typeof value.last_active_at !== "string")
  ) {
    throw new Error("Member directory returned an invalid member.");
  }
  return {
    userId: value.user_id,
    displayName: value.display_name,
    createdAt: value.created_at,
    lastActiveAt: value.last_active_at,
    accountStatus: value.account_status,
  };
}

export function parseStaffMemberDetails(value: unknown): StaffMemberDetails {
  if (
    !isRecord(value) ||
    !isRecord(value.member) ||
    !isRecord(value.profile) ||
    !isRecord(value.activity) ||
    !isRecord(value.safety)
  ) {
    throw new Error("Member details returned an invalid response.");
  }

  const member = value.member;
  if (
    typeof member.user_id !== "string" ||
    typeof member.display_name !== "string" ||
    typeof member.created_at !== "string" ||
    (member.account_status !== "active" &&
      member.account_status !== "suspended")
  ) {
    throw new Error("Member details returned an invalid member.");
  }

  let verification: StaffMemberDetails["verification"] = null;
  if (value.verification !== null) {
    if (
      !isRecord(value.verification) ||
      typeof value.verification.photo_status !== "string" ||
      typeof value.verification.identity_status !== "string"
    ) {
      throw new Error("Member details returned invalid verification data.");
    }
    verification = {
      photoStatus: value.verification.photo_status,
      identityStatus: value.verification.identity_status,
    };
  }

  const activity: Record<string, number> = {};
  for (const [key, count] of Object.entries(value.activity)) {
    activity[key] = requiredCount(count, `activity ${key}`);
  }

  let reports: StaffMemberDetails["safety"]["reports"] = null;
  if (value.safety.reports !== null) {
    if (!Array.isArray(value.safety.reports)) {
      throw new Error("Member details returned invalid safety reports.");
    }
    reports = value.safety.reports.map((report) => {
      if (
        !isRecord(report) ||
        typeof report.id !== "string" ||
        typeof report.reason !== "string" ||
        typeof report.status !== "string" ||
        typeof report.priority !== "string" ||
        typeof report.created_at !== "string"
      ) {
        throw new Error("Member details returned an invalid safety report.");
      }
      return {
        id: report.id,
        reason: report.reason,
        status: report.status,
        priority: report.priority,
        createdAt: report.created_at,
      };
    });
  }

  return {
    member: {
      userId: member.user_id,
      displayName: member.display_name,
      email: nullableString(member.email, "email"),
      createdAt: member.created_at,
      accountStatus: member.account_status,
      lastActiveAt: nullableString(member.last_active_at, "last activity"),
      city: nullableString(member.city, "city"),
      province: nullableString(member.province, "province"),
      country: nullableString(member.country, "country"),
    },
    profile: {
      bio: nullableString(value.profile.bio, "bio"),
      interests: stringArray(value.profile.interests, "interests"),
      intentions: stringArray(value.profile.intentions, "intentions"),
    },
    verification,
    activity,
    safety: {
      blockCount: requiredCount(value.safety.block_count, "block count"),
      reports,
    },
  };
}

export function parseStaffMemberDirectory(
  value: unknown,
): StaffMemberDirectoryResult {
  if (!isRecord(value) || !Array.isArray(value.members)) {
    throw new Error("Member directory returned an invalid response.");
  }
  return {
    members: value.members.map(parseMember),
    page: requiredCount(value.page, "page"),
    pageSize: requiredCount(value.page_size, "page size"),
    total: requiredCount(value.total, "total"),
  };
}
