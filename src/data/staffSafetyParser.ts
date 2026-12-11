export type SafetyReportStatus =
  | "pending"
  | "in_review"
  | "resolved"
  | "dismissed";
export type SafetyReportPriority = "low" | "normal" | "high" | "urgent";
export type SafetyReportReason =
  | "inappropriate"
  | "harassment"
  | "spam"
  | "fake_profile"
  | "other";
export type SafetyReportContentType = "member" | "message";

export type SafetyReport = {
  id: string;
  reporterId: string;
  reporterName: string;
  reportedUserId: string;
  reportedMemberName: string;
  reason: SafetyReportReason;
  contentType: SafetyReportContentType;
  status: SafetyReportStatus;
  priority: SafetyReportPriority;
  createdAt: string;
  reviewedAt: string | null;
  assignedStaffMemberId: string | null;
  assignedStaffName: string | null;
  escalatedAt: string | null;
};

export type SafetyOverview = {
  dateRange: { from: string; to: string };
  reports: {
    total: number;
    new: number;
    awaitingReview: number;
    underInvestigation: number;
    escalated: number | null;
    resolved: number;
  };
  suspendedAccounts: number;
  activeRestrictionsSupported: boolean | null;
  categoryBreakdown: { category: SafetyReportReason; count: number }[];
  recentActions: {
    reportId: string;
    action: string;
    createdAt: string;
    actorName: string;
    reportedMemberName: string | null;
  }[];
};

export type ModerationAssignee = {
  id: string;
  name: string;
  roles: string[];
  isSenior: boolean;
};

export type SafetyReportDetail = {
  report: SafetyReport & {
    resolution: string | null;
    conversationId: string | null;
    reportedAccountStatus: "active" | "suspended";
    reportedBannedUntil: string | null;
    profileEvidence: { bio: string | null; photos: string[] } | null;
    reportedMessage: {
      id: string;
      senderId: string;
      body: string;
      createdAt: string;
    } | null;
  };
  events: {
    id: string;
    action: string;
    oldStatus: string | null;
    newStatus: string | null;
    details: Record<string, unknown>;
    actorName: string;
    createdAt: string;
  }[];
  internalNotes: {
    id: string;
    note: string;
    authorName: string;
    createdAt: string;
  }[] | null;
};

export type SafetyBlock = {
  id: string;
  blockerId: string;
  blockerName: string;
  blockedId: string;
  blockedName: string;
  createdAt: string;
};

export type SafetyReportPage = {
  reports: SafetyReport[];
  total: number;
};

export type SafetyBlockPage = {
  blocks: SafetyBlock[];
  total: number;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Safety data is invalid: ${field}.`);
  }
  return value;
}

function nullableString(value: unknown, field: string): string | null {
  if (value === null) return null;
  return requiredString(value, field);
}

function requiredCount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Safety data is invalid: ${field}.`);
  }
  return value;
}

function parseReason(value: unknown, field: string): SafetyReportReason {
  if (
    value !== "inappropriate" &&
    value !== "harassment" &&
    value !== "spam" &&
    value !== "fake_profile" &&
    value !== "other"
  ) {
    throw new Error(`Safety data is invalid: ${field}.`);
  }
  return value;
}

function parseStatus(value: unknown, field: string): SafetyReportStatus {
  if (
    value !== "pending" &&
    value !== "in_review" &&
    value !== "resolved" &&
    value !== "dismissed"
  ) {
    throw new Error(`Safety data is invalid: ${field}.`);
  }
  return value;
}

function parsePriority(value: unknown, field: string): SafetyReportPriority {
  if (
    value !== "low" &&
    value !== "normal" &&
    value !== "high" &&
    value !== "urgent"
  ) {
    throw new Error(`Safety data is invalid: ${field}.`);
  }
  return value;
}

function parseContentType(value: unknown, field: string): SafetyReportContentType {
  if (value !== "member" && value !== "message") {
    throw new Error(`Safety data is invalid: ${field}.`);
  }
  return value;
}

function parseReport(value: unknown, field: string): SafetyReport {
  if (!isRecord(value)) {
    throw new Error(`Safety data is invalid: ${field}.`);
  }
  return {
    id: requiredString(value.id, `${field}.id`),
    reporterId: requiredString(value.reporter_id, `${field}.reporter_id`),
    reporterName: requiredString(value.reporter_name, `${field}.reporter_name`),
    reportedUserId: requiredString(value.reported_user_id, `${field}.reported_user_id`),
    reportedMemberName: requiredString(
      value.reported_member_name,
      `${field}.reported_member_name`,
    ),
    reason: parseReason(value.reason, `${field}.reason`),
    contentType: parseContentType(value.content_type, `${field}.content_type`),
    status: parseStatus(value.status, `${field}.status`),
    priority: parsePriority(value.priority, `${field}.priority`),
    createdAt: requiredString(value.created_at, `${field}.created_at`),
    reviewedAt: nullableString(value.reviewed_at, `${field}.reviewed_at`),
    assignedStaffMemberId: nullableString(
      value.assigned_staff_member_id,
      `${field}.assigned_staff_member_id`,
    ),
    assignedStaffName: nullableString(
      value.assigned_staff_name,
      `${field}.assigned_staff_name`,
    ),
    escalatedAt: nullableString(value.escalated_at, `${field}.escalated_at`),
  };
}

export function parseSafetyOverview(value: unknown): SafetyOverview {
  if (
    !isRecord(value) ||
    !isRecord(value.date_range) ||
    !Array.isArray(value.recent_actions)
  ) {
    throw new Error("Safety overview returned an invalid response.");
  }

  const productionMetrics = isRecord(value.metrics) ? value.metrics : null;
  const usesProductionShape =
    productionMetrics !== null && isRecord(value.categories);
  const legacyReports = isRecord(value.reports) ? value.reports : null;
  const usesLegacyShape =
    legacyReports !== null && Array.isArray(value.category_breakdown);
  if (!usesProductionShape && !usesLegacyShape) {
    throw new Error("Safety overview returned an invalid response.");
  }

  const categoryValue = usesProductionShape
    ? value.categories
    : value.category_breakdown;
  const categories = Array.isArray(categoryValue)
    ? categoryValue.map((item, index) => {
        if (!isRecord(item)) {
          throw new Error(`Safety category data is invalid at row ${index + 1}.`);
        }
        return {
          category: parseReason(item.category, `category_breakdown[${index}].category`),
          count: requiredCount(item.count, `category_breakdown[${index}].count`),
        };
      })
    : isRecord(categoryValue)
      ? Object.entries(categoryValue)
          .map(([category, count]) => ({
            category: parseReason(category, `categories.${category}`),
            count: requiredCount(count, `categories.${category}`),
          }))
          .sort((left, right) => left.category.localeCompare(right.category))
      : (() => {
          throw new Error("Safety category data is invalid.");
        })();
  const recentActions = value.recent_actions.map((item, index) => {
    if (!isRecord(item)) {
      throw new Error(`Safety action data is invalid at row ${index + 1}.`);
    }
    return {
      reportId: requiredString(item.report_id, `recent_actions[${index}].report_id`),
      action: requiredString(item.action, `recent_actions[${index}].action`),
      createdAt: requiredString(item.created_at, `recent_actions[${index}].created_at`),
      actorName: requiredString(item.actor_name, `recent_actions[${index}].actor_name`),
      reportedMemberName: "reported_member_name" in item
        ? nullableString(
            item.reported_member_name,
            `recent_actions[${index}].reported_member_name`,
          )
        : null,
    };
  });

  let reports: SafetyOverview["reports"];
  let suspendedAccounts: number;
  let activeRestrictionsSupported: boolean | null;
  if (usesProductionShape && productionMetrics) {
    reports = {
      total: requiredCount(productionMetrics.total_reports, "metrics.total_reports"),
      new: requiredCount(productionMetrics.new_reports, "metrics.new_reports"),
      awaitingReview: requiredCount(
        productionMetrics.awaiting_review,
        "metrics.awaiting_review",
      ),
      underInvestigation: requiredCount(
        productionMetrics.under_investigation,
        "metrics.under_investigation",
      ),
      escalated: productionMetrics.escalated_reports === null
        ? null
        : requiredCount(
            productionMetrics.escalated_reports,
            "metrics.escalated_reports",
          ),
      resolved: requiredCount(
        productionMetrics.resolved_reports,
        "metrics.resolved_reports",
      ),
    };
    suspendedAccounts = requiredCount(
      productionMetrics.suspended_accounts,
      "metrics.suspended_accounts",
    );
    const activeRestrictions = productionMetrics.active_restrictions;
    const activeRestrictionCount = activeRestrictions === null
      ? null
      : requiredCount(activeRestrictions, "metrics.active_restrictions");
    activeRestrictionsSupported = activeRestrictionCount === null ? null : true;
  } else if (legacyReports) {
    reports = {
      total: requiredCount(legacyReports.total, "reports.total"),
      new: requiredCount(legacyReports.new, "reports.new"),
      awaitingReview: requiredCount(
        legacyReports.awaiting_review,
        "reports.awaiting_review",
      ),
      underInvestigation: requiredCount(
        legacyReports.under_investigation,
        "reports.under_investigation",
      ),
      escalated: legacyReports.escalated === null
        ? null
        : requiredCount(legacyReports.escalated, "reports.escalated"),
      resolved: requiredCount(legacyReports.resolved, "reports.resolved"),
    };
    suspendedAccounts = requiredCount(value.suspended_accounts, "suspended_accounts");
    const activeRestrictions = value.active_restrictions_supported;
    if (
      typeof activeRestrictions !== "boolean" &&
      activeRestrictions !== null
    ) {
      throw new Error("Safety data is invalid: active_restrictions_supported.");
    }
    activeRestrictionsSupported = activeRestrictions;
  } else {
    throw new Error("Safety overview returned an invalid response.");
  }

  return {
    dateRange: {
      from: requiredString(value.date_range.from, "date_range.from"),
      to: requiredString(value.date_range.to, "date_range.to"),
    },
    reports,
    suspendedAccounts,
    activeRestrictionsSupported,
    categoryBreakdown: categories,
    recentActions,
  };
}

export function parseSafetyReportPage(value: unknown): SafetyReportPage {
  if (!isRecord(value) || !Array.isArray(value.reports)) {
    throw new Error("Report queue returned an invalid response.");
  }
  return {
    total: requiredCount(value.total, "reports.total"),
    reports: value.reports.map((report, index) =>
      parseReport(report, `reports[${index}]`)),
  };
}

export function parseModerationAssignees(value: unknown): ModerationAssignee[] {
  if (!Array.isArray(value)) {
    throw new Error("Moderator list returned an invalid response.");
  }
  return value.map((item, index) => {
    if (!isRecord(item) || !Array.isArray(item.roles)) {
      throw new Error(`Moderator data is invalid at row ${index + 1}.`);
    }
    return {
      id: requiredString(item.id, `assignees[${index}].id`),
      name: requiredString(item.name, `assignees[${index}].name`),
      roles: item.roles.map((role, roleIndex) =>
        requiredString(role, `assignees[${index}].roles[${roleIndex}]`)),
      isSenior: item.is_senior === true,
    };
  });
}

export function parseSafetyReportDetail(value: unknown): SafetyReportDetail {
  if (
    !isRecord(value) ||
    !isRecord(value.report) ||
    !Array.isArray(value.events) ||
    (value.internal_notes !== null && !Array.isArray(value.internal_notes))
  ) {
    throw new Error("Report details returned an invalid response.");
  }
  const report = value.report;
  const accountStatus = report.reported_account_status;
  if (accountStatus !== "active" && accountStatus !== "suspended") {
    throw new Error("Reported member account status was invalid.");
  }

  let profileEvidence: SafetyReportDetail["report"]["profileEvidence"] = null;
  if (report.profile_evidence !== null) {
    if (
      !isRecord(report.profile_evidence) ||
      !Array.isArray(report.profile_evidence.photos)
    ) {
      throw new Error("Reported profile evidence is invalid.");
    }
    profileEvidence = {
      bio: nullableString(report.profile_evidence.bio, "profile_evidence.bio"),
      photos: report.profile_evidence.photos.map((photo, index) => {
        const url = requiredString(photo, `profile_evidence.photos[${index}]`);
        if (!isHttpsUrl(url)) {
          throw new Error("A signed evidence photo URL was invalid.");
        }
        return url;
      }),
    };
  }

  let reportedMessage: SafetyReportDetail["report"]["reportedMessage"] = null;
  if (report.reported_message !== null) {
    if (!isRecord(report.reported_message)) {
      throw new Error("Reported message evidence is invalid.");
    }
    reportedMessage = {
      id: requiredString(report.reported_message.id, "reported_message.id"),
      senderId: requiredString(
        report.reported_message.sender_id,
        "reported_message.sender_id",
      ),
      body: requiredString(report.reported_message.body, "reported_message.body"),
      createdAt: requiredString(
        report.reported_message.created_at,
        "reported_message.created_at",
      ),
    };
  }

  const events = value.events.map((event, index) => {
    if (!isRecord(event) || !isRecord(event.details)) {
      throw new Error(`Report history is invalid at row ${index + 1}.`);
    }
    return {
      id: requiredString(event.id, `events[${index}].id`),
      action: requiredString(event.action, `events[${index}].action`),
      oldStatus: nullableString(event.old_status, `events[${index}].old_status`),
      newStatus: nullableString(event.new_status, `events[${index}].new_status`),
      details: event.details,
      actorName: requiredString(event.actor_name, `events[${index}].actor_name`),
      createdAt: requiredString(event.created_at, `events[${index}].created_at`),
    };
  });

  const internalNotes = value.internal_notes === null
    ? null
    : value.internal_notes.map((note, index) => {
        if (!isRecord(note)) {
          throw new Error(`Internal note data is invalid at row ${index + 1}.`);
        }
        return {
          id: requiredString(note.id, `internal_notes[${index}].id`),
          note: requiredString(note.note, `internal_notes[${index}].note`),
          authorName: requiredString(
            note.author_name,
            `internal_notes[${index}].author_name`,
          ),
          createdAt: requiredString(
            note.created_at,
            `internal_notes[${index}].created_at`,
          ),
        };
      });

  return {
    report: {
      ...parseReport(report, "report"),
      resolution: nullableString(report.resolution, "report.resolution"),
      conversationId: nullableString(
        report.conversation_id,
        "report.conversation_id",
      ),
      reportedAccountStatus: accountStatus,
      reportedBannedUntil: nullableString(
        report.reported_banned_until,
        "report.reported_banned_until",
      ),
      profileEvidence,
      reportedMessage,
    },
    events,
    internalNotes,
  };
}

export function parseSafetyBlockPage(value: unknown): SafetyBlockPage {
  if (!isRecord(value) || !Array.isArray(value.blocks)) {
    throw new Error("Member blocks returned an invalid response.");
  }
  return {
    total: requiredCount(value.total, "blocks.total"),
    blocks: value.blocks.map((item, index) => {
      if (!isRecord(item)) {
        throw new Error(`Block data is invalid at row ${index + 1}.`);
      }
      return {
        id: requiredString(item.id, `blocks[${index}].id`),
        blockerId: requiredString(item.blocker_id, `blocks[${index}].blocker_id`),
        blockerName: requiredString(
          item.blocker_name,
          `blocks[${index}].blocker_name`,
        ),
        blockedId: requiredString(item.blocked_id, `blocks[${index}].blocked_id`),
        blockedName: requiredString(
          item.blocked_name,
          `blocks[${index}].blocked_name`,
        ),
        createdAt: requiredString(item.created_at, `blocks[${index}].created_at`),
      };
    }),
  };
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
