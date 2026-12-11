import { supabaseClient } from "../lib/supabaseClient";
import {
  parseModerationAssignees,
  parseSafetyBlockPage,
  parseSafetyOverview,
  parseSafetyReportDetail,
  parseSafetyReportPage,
  type SafetyOverview,
  type SafetyReportContentType,
  type SafetyReportPriority,
  type SafetyReportReason,
  type SafetyReportStatus,
} from "./staffSafetyParser";

function getClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff safety.");
  }
  return supabaseClient;
}

export async function getStaffSafetyOverview(input: {
  from: string;
  to: string;
}): Promise<SafetyOverview> {
  const { data, error } = await getClient().rpc("get_staff_safety_overview", {
    p_from: input.from,
    p_to: input.to,
  });
  if (error) {
    throw new Error(`Safety overview could not be loaded: ${error.message}`);
  }
  return parseSafetyOverview(data);
}

export async function getStaffModerationAssignees() {
  const { data, error } = await getClient().rpc(
    "get_staff_moderation_assignees",
  );
  if (error) {
    throw new Error(`Moderator list could not be loaded: ${error.message}`);
  }
  return parseModerationAssignees(data);
}

export async function getStaffSafetyReports(input: {
  contentType: "all" | SafetyReportContentType;
  search: string;
  reason: "all" | SafetyReportReason;
  status: "all" | SafetyReportStatus;
  priority: "all" | SafetyReportPriority;
  assigneeId: string;
  unassignedOnly: boolean;
  from: string;
  to: string;
  sortBy: "newest" | "priority";
  sortDirection: "asc" | "desc";
  limit: number;
  offset: number;
}) {
  const { data, error } = await getClient().rpc("get_staff_user_reports", {
    p_content_type: input.contentType,
    p_search: input.search.trim() || null,
    p_reason: input.reason,
    p_status: input.status,
    p_priority: input.priority,
    p_assignee_id: input.assigneeId || null,
    p_unassigned_only: input.unassignedOnly,
    p_from: input.from || null,
    p_to: input.to || null,
    p_sort_by: input.sortBy,
    p_sort_direction: input.sortDirection,
    p_limit: input.limit,
    p_offset: input.offset,
  });
  if (error) {
    throw new Error(`Reports could not be loaded: ${error.message}`);
  }
  return parseSafetyReportPage(data);
}

export async function getStaffSafetyReportDetail(reportId: string) {
  const { data, error } = await getClient().functions.invoke(
    "safety-management",
    { body: { action: "report-detail", reportId } },
  );
  if (error) {
    throw new Error(await getSafetyFunctionError(error));
  }
  return parseSafetyReportDetail(data);
}

export async function updateStaffSafetyReport(input: {
  reportId: string;
  status?: SafetyReportStatus;
  priority?: SafetyReportPriority;
  resolution?: string;
}): Promise<void> {
  const { error } = await getClient().rpc("update_user_report", {
    p_report_id: input.reportId,
    p_status: input.status ?? null,
    p_priority: input.priority ?? null,
    p_resolution: input.resolution ?? null,
  });
  if (error) {
    throw new Error(`Report could not be updated: ${error.message}`);
  }
}

export async function assignStaffSafetyReport(
  reportId: string,
  assigneeId: string | null,
): Promise<void> {
  const { error } = await getClient().rpc("assign_staff_user_report", {
    p_report_id: reportId,
    p_assignee_id: assigneeId,
  });
  if (error) {
    throw new Error(`Report assignment could not be updated: ${error.message}`);
  }
}

export async function escalateStaffSafetyReport(input: {
  reportId: string;
  reason: string;
  seniorAssigneeId: string;
}): Promise<void> {
  const reason = input.reason.trim();
  if (reason.length < 5 || reason.length > 2000) {
    throw new Error("Enter an escalation reason between 5 and 2,000 characters.");
  }
  const { error } = await getClient().rpc("escalate_staff_user_report", {
    p_report_id: input.reportId,
    p_reason: reason,
    p_senior_assignee_id: input.seniorAssigneeId,
  });
  if (error) {
    throw new Error(`Report could not be escalated: ${error.message}`);
  }
}

export async function addStaffSafetyReportNote(
  reportId: string,
  note: string,
): Promise<void> {
  const trimmedNote = note.trim();
  if (trimmedNote.length < 1 || trimmedNote.length > 4000) {
    throw new Error("Enter an internal note of 1–4,000 characters.");
  }
  const { error } = await getClient().rpc("add_staff_user_report_note", {
    p_report_id: reportId,
    p_note: trimmedNote,
  });
  if (error) {
    throw new Error(`Internal note could not be saved: ${error.message}`);
  }
}

export async function getStaffSafetyBlocks(input: {
  search: string;
  from: string;
  to: string;
  limit: number;
  offset: number;
}) {
  const { data, error } = await getClient().rpc("get_staff_blocked_users", {
    p_search: input.search.trim() || null,
    p_from: input.from || null,
    p_to: input.to || null,
    p_limit: input.limit,
    p_offset: input.offset,
  });
  if (error) {
    throw new Error(`Member blocks could not be loaded: ${error.message}`);
  }
  return parseSafetyBlockPage(data);
}

async function getSafetyFunctionError(error: {
  message: string;
  context?: unknown;
}): Promise<string> {
  if (error.context instanceof Response) {
    try {
      const body: unknown = await error.context.clone().json();
      if (
        typeof body === "object" &&
        body !== null &&
        "error" in body &&
        typeof body.error === "string"
      ) {
        return body.error;
      }
    } catch {
      return `Report details could not be loaded: ${error.message}`;
    }
  }
  return `Report details could not be loaded: ${error.message}`;
}
