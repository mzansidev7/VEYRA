export type VerificationStatus =
  | "pending"
  | "in_review"
  | "approved"
  | "rejected"
  | "resubmission_requested";

export type VerificationType = "photo" | "identity";
export type VerificationQueueStatus = VerificationStatus | "active" | "all";
export type VerificationAction =
  | "assign"
  | "start_review"
  | "approve"
  | "reject"
  | "request_resubmission";

export type VerificationSubmission = {
  id: string;
  user_id: string;
  verification_type: VerificationType;
  status: VerificationStatus;
  assigned_staff_member_id: string | null;
  submitted_at: string;
  updated_at: string;
  reviewed_at: string | null;
  member_name: string;
  assigned_staff_name: string | null;
};

export type VerificationQueuePage = {
  total: number;
  submissions: VerificationSubmission[];
};

export type VerificationOverview = {
  total: number;
  pending: number;
  in_review: number;
  approved: number;
  rejected: number;
  resubmissions: number;
  average_review_minutes: number | null;
  recent: Pick<
    VerificationSubmission,
    "id" | "user_id" | "verification_type" | "status" | "submitted_at" | "member_name"
  >[];
  agent_workload: { id: string; name: string; open_count: number }[];
};

export type VerificationAgent = { id: string; name: string };

export type VerificationEvidence = {
  id: string;
  content_type: "image/jpeg" | "image/png" | "application/pdf";
  file_size_bytes: number;
  created_at: string;
};

export type VerificationDetail = {
  submission: VerificationSubmission & {
    reviewed_by: string | null;
    member_message: string | null;
    photo_status: string | null;
    identity_status: string | null;
    email_verified: boolean;
    account_status: "active" | "suspended";
  };
  evidence: VerificationEvidence[];
  attempts: {
    id: string;
    status: VerificationStatus;
    submitted_at: string;
    reviewed_at: string | null;
    member_message: string | null;
  }[];
  events: {
    id: string;
    action: string;
    old_status: string | null;
    new_status: string | null;
    old_assigned_staff_member_id: string | null;
    new_assigned_staff_member_id: string | null;
    member_message: string | null;
    created_at: string;
    actor_name: string;
  }[];
  status_history: {
    verification_type: VerificationType;
    old_status: string | null;
    new_status: string;
    changed_at: string;
  }[];
  internal_notes: {
    id: string;
    note: string;
    created_at: string;
    author_name: string;
  }[] | null;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown, field: string): JsonRecord {
  if (!isRecord(value)) {
    throw new Error(`Verification data is invalid: ${field}.`);
  }
  return value;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Verification data is invalid: ${field}.`);
  }
  return value;
}

function nullableString(value: unknown, field: string): string | null {
  if (value === null) return null;
  return requiredString(value, field);
}

function requiredNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Verification data is invalid: ${field}.`);
  }
  return value;
}

function requiredCount(value: unknown, field: string): number {
  const count = requiredNumber(value, field);
  if (!Number.isSafeInteger(count)) {
    throw new Error(`Verification data is invalid: ${field}.`);
  }
  return count;
}

function requiredBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Verification data is invalid: ${field}.`);
  }
  return value;
}

function requiredStatus(value: unknown, field: string): VerificationStatus {
  if (
    value !== "pending" &&
    value !== "in_review" &&
    value !== "approved" &&
    value !== "rejected" &&
    value !== "resubmission_requested"
  ) {
    throw new Error(`Verification data is invalid: ${field}.`);
  }
  return value;
}

function requiredType(value: unknown, field: string): VerificationType {
  if (value !== "photo" && value !== "identity") {
    throw new Error(`Verification data is invalid: ${field}.`);
  }
  return value;
}

function parseSubmission(value: unknown, field: string): VerificationSubmission {
  const row = record(value, field);
  return {
    id: requiredString(row.id, `${field}.id`),
    user_id: requiredString(row.user_id, `${field}.user_id`),
    verification_type: requiredType(
      row.verification_type,
      `${field}.verification_type`,
    ),
    status: requiredStatus(row.status, `${field}.status`),
    assigned_staff_member_id: nullableString(
      row.assigned_staff_member_id,
      `${field}.assigned_staff_member_id`,
    ),
    submitted_at: requiredString(row.submitted_at, `${field}.submitted_at`),
    updated_at: requiredString(row.updated_at, `${field}.updated_at`),
    reviewed_at: nullableString(row.reviewed_at, `${field}.reviewed_at`),
    member_name: requiredString(row.member_name, `${field}.member_name`),
    assigned_staff_name: nullableString(
      row.assigned_staff_name,
      `${field}.assigned_staff_name`,
    ),
  };
}

function parseArray<T>(
  value: unknown,
  field: string,
  parse: (value: unknown, index: number) => T,
): T[] {
  if (!Array.isArray(value)) {
    throw new Error(`Verification data is invalid: ${field}.`);
  }
  return value.map(parse);
}

export function parseVerificationOverview(value: unknown): VerificationOverview {
  const data = record(value, "overview");
  if (!Array.isArray(data.recent) || !Array.isArray(data.agent_workload)) {
    throw new Error("Verification overview data is unavailable or invalid.");
  }
  const recent = data.recent.map((value, index) => {
    const row = record(value, `recent[${index}]`);
    const submission = parseSubmission({
      id: row.id,
      user_id: row.user_id,
      verification_type: row.verification_type,
      status: row.status,
      assigned_staff_member_id: null,
      submitted_at: row.submitted_at,
      updated_at: row.submitted_at,
      reviewed_at: null,
      member_name: row.member_name,
      assigned_staff_name: null,
    }, `recent[${index}]`);
    return {
      id: submission.id,
      user_id: submission.user_id,
      verification_type: submission.verification_type,
      status: submission.status,
      submitted_at: submission.submitted_at,
      member_name: submission.member_name,
    };
  });
  const agent_workload = data.agent_workload.map((value, index) => {
    const row = record(value, `agent_workload[${index}]`);
    return {
      id: requiredString(row.id, `agent_workload[${index}].id`),
      name: requiredString(row.name, `agent_workload[${index}].name`),
      open_count: requiredCount(row.open_count, `agent_workload[${index}].open_count`),
    };
  });
  return {
    total: requiredCount(data.total, "total"),
    pending: requiredCount(data.pending, "pending"),
    in_review: requiredCount(data.in_review, "in_review"),
    approved: requiredCount(data.approved, "approved"),
    rejected: requiredCount(data.rejected, "rejected"),
    resubmissions: requiredCount(data.resubmissions, "resubmissions"),
    average_review_minutes: data.average_review_minutes === null
      ? null
      : requiredNumber(data.average_review_minutes, "average_review_minutes"),
    recent,
    agent_workload,
  };
}

export function parseVerificationQueue(value: unknown): VerificationQueuePage {
  const data = record(value, "queue");
  return {
    total: requiredCount(data.total, "total"),
    submissions: parseArray(
      data.submissions,
      "submissions",
      (row, index) => parseSubmission(row, `submissions[${index}]`),
    ),
  };
}

export function parseVerificationAgents(value: unknown): VerificationAgent[] {
  return parseArray(value, "agents", (value, index) => {
    const row = record(value, `agents[${index}]`);
    return {
      id: requiredString(row.id, `agents[${index}].id`),
      name: requiredString(row.name, `agents[${index}].name`),
    };
  });
}

export function parseVerificationDetail(value: unknown): VerificationDetail {
  const data = record(value, "detail");
  const source = record(data.submission, "submission");
  const submission = parseSubmission(source, "submission");
  if (
    typeof source.email_verified !== "boolean" ||
    (source.account_status !== "active" && source.account_status !== "suspended")
  ) {
    throw new Error("Verification member details are invalid.");
  }
  const contentType = (
    value: unknown,
    field: string,
  ): VerificationEvidence["content_type"] => {
    if (
      value !== "image/jpeg" &&
      value !== "image/png" &&
      value !== "application/pdf"
    ) {
      throw new Error(`Verification data is invalid: ${field}.`);
    }
    return value;
  };
  const evidence = parseArray(data.evidence, "evidence", (value, index) => {
    const field = `evidence[${index}]`;
    const row = record(value, field);
    return {
      id: requiredString(row.id, `${field}.id`),
      content_type: contentType(row.content_type, `${field}.content_type`),
      file_size_bytes: requiredCount(row.file_size_bytes, `${field}.file_size_bytes`),
      created_at: requiredString(row.created_at, `${field}.created_at`),
    };
  });
  const attempts = parseArray(data.attempts, "attempts", (value, index) => {
    const field = `attempts[${index}]`;
    const row = record(value, field);
    return {
      id: requiredString(row.id, `${field}.id`),
      status: requiredStatus(row.status, `${field}.status`),
      submitted_at: requiredString(row.submitted_at, `${field}.submitted_at`),
      reviewed_at: nullableString(row.reviewed_at, `${field}.reviewed_at`),
      member_message: nullableString(row.member_message, `${field}.member_message`),
    };
  });
  const events = parseArray(data.events, "events", (value, index) => {
    const field = `events[${index}]`;
    const row = record(value, field);
    return {
      id: requiredString(row.id, `${field}.id`),
      action: requiredString(row.action, `${field}.action`),
      old_status: nullableString(row.old_status, `${field}.old_status`),
      new_status: nullableString(row.new_status, `${field}.new_status`),
      old_assigned_staff_member_id: nullableString(
        row.old_assigned_staff_member_id,
        `${field}.old_assigned_staff_member_id`,
      ),
      new_assigned_staff_member_id: nullableString(
        row.new_assigned_staff_member_id,
        `${field}.new_assigned_staff_member_id`,
      ),
      member_message: nullableString(row.member_message, `${field}.member_message`),
      created_at: requiredString(row.created_at, `${field}.created_at`),
      actor_name: requiredString(row.actor_name, `${field}.actor_name`),
    };
  });
  const status_history = parseArray(
    data.status_history,
    "status_history",
    (value, index) => {
      const field = `status_history[${index}]`;
      const row = record(value, field);
      return {
        verification_type: requiredType(
          row.verification_type,
          `${field}.verification_type`,
        ),
        old_status: nullableString(row.old_status, `${field}.old_status`),
        new_status: requiredString(row.new_status, `${field}.new_status`),
        changed_at: requiredString(row.changed_at, `${field}.changed_at`),
      };
    },
  );
  const internal_notes = data.internal_notes === null
    ? null
    : parseArray(data.internal_notes, "internal_notes", (value, index) => {
      const field = `internal_notes[${index}]`;
      const row = record(value, field);
      return {
        id: requiredString(row.id, `${field}.id`),
        note: requiredString(row.note, `${field}.note`),
        created_at: requiredString(row.created_at, `${field}.created_at`),
        author_name: requiredString(row.author_name, `${field}.author_name`),
      };
    });
  return {
    submission: {
      ...submission,
      reviewed_by: nullableString(source.reviewed_by, "submission.reviewed_by"),
      member_message: nullableString(source.member_message, "submission.member_message"),
      photo_status: nullableString(source.photo_status, "submission.photo_status"),
      identity_status: nullableString(source.identity_status, "submission.identity_status"),
      email_verified: source.email_verified,
      account_status: source.account_status,
    },
    evidence,
    attempts,
    events,
    status_history,
    internal_notes,
  };
}
