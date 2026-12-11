import { supabaseClient } from "../lib/supabaseClient";
import {
  parseVerificationAgents,
  parseVerificationDetail,
  parseVerificationOverview,
  parseVerificationQueue,
  type VerificationAction,
  type VerificationQueueStatus,
} from "./staffVerificationParser";

function getClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff verification.");
  }
  return supabaseClient;
}

export async function getVerificationOverview() {
  const { data, error } = await getClient().rpc("staff_get_verification_overview");
  if (error) {
    throw new Error(`Could not load verification overview: ${error.message}`);
  }
  return parseVerificationOverview(data);
}

export async function getVerificationQueue(input: {
  status: VerificationQueueStatus;
  search: string;
  assigneeId: string;
  limit: number;
  offset: number;
}) {
  const { data, error } = await getClient().rpc("staff_get_verification_queue", {
    p_status: input.status,
    p_type: "all",
    p_search: input.search.trim(),
    p_assignee_id: input.assigneeId || null,
    p_from: null,
    p_to: null,
    p_limit: input.limit,
    p_offset: input.offset,
  });
  if (error) {
    throw new Error(`Could not load verification submissions: ${error.message}`);
  }
  return parseVerificationQueue(data);
}

export async function getVerificationAgents() {
  const { data, error } = await getClient().rpc("staff_get_verification_agents");
  if (error) {
    throw new Error(`Could not load verification reviewers: ${error.message}`);
  }
  return parseVerificationAgents(data);
}

export async function getVerificationDetail(submissionId: string) {
  const { data, error } = await getClient().rpc("staff_get_verification_detail", {
    p_submission_id: submissionId,
  });
  if (error) {
    throw new Error(`Could not load verification details: ${error.message}`);
  }
  return parseVerificationDetail(data);
}

export async function manageVerificationSubmission(input: {
  submissionId: string;
  action: VerificationAction;
  reason?: string;
  assignedStaffMemberId?: string | null;
}): Promise<void> {
  const { error } = await getClient().rpc("staff_manage_verification_submission", {
    p_submission_id: input.submissionId,
    p_action: input.action,
    p_reason: input.reason?.trim() || null,
    p_assigned_staff_member_id: input.assignedStaffMemberId ?? null,
  });
  if (error) {
    throw new Error(`Could not update verification: ${error.message}`);
  }
}

export async function addVerificationInternalNote(
  submissionId: string,
  note: string,
): Promise<void> {
  const { error } = await getClient().rpc("staff_add_verification_internal_note", {
    p_submission_id: submissionId,
    p_note: note.trim(),
  });
  if (error) {
    throw new Error(`Could not add internal note: ${error.message}`);
  }
}

export async function getVerificationEvidenceUrl(
  submissionId: string,
  evidenceId: string,
): Promise<{ signedUrl: string; expiresIn: number }> {
  const { data, error } = await getClient().functions.invoke(
    "verification-management",
    { body: { action: "evidence-url", submissionId, evidenceId } },
  );
  if (error) {
    throw new Error(`Could not open verification evidence: ${error.message}`);
  }
  if (
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data) ||
    !("signedUrl" in data) ||
    typeof data.signedUrl !== "string" ||
    !("expiresIn" in data) ||
    typeof data.expiresIn !== "number" ||
    !Number.isSafeInteger(data.expiresIn) ||
    data.expiresIn < 1
  ) {
    throw new Error("The evidence link could not be created securely.");
  }
  return { signedUrl: data.signedUrl, expiresIn: data.expiresIn };
}
