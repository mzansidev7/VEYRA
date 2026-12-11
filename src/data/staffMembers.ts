import { supabaseClient } from "../lib/supabaseClient";
import {
  parseStaffMemberDetails,
  parseStaffMemberDirectory,
  type StaffMemberDetails,
  type StaffMemberDirectoryResult,
} from "./staffMembersParser";

export type StaffMemberDirectoryFilters = {
  page: number;
  pageSize: number;
  search: string;
  accountStatus: "all" | "active" | "suspended";
  sortDirection: "asc" | "desc";
};

export async function getStaffMemberDirectory(
  filters: StaffMemberDirectoryFilters,
): Promise<StaffMemberDirectoryResult> {
  if (!supabaseClient) {
    throw new Error("Member directory is not configured.");
  }
  const { data, error } = await supabaseClient.rpc(
    "get_staff_member_directory",
    {
      p_page: filters.page,
      p_page_size: filters.pageSize,
      p_search: filters.search.trim() || null,
      p_account_status: filters.accountStatus,
      p_verification_status: "all",
      p_activity_status: "all",
      p_registered_from: null,
      p_registered_to: null,
      p_location: null,
      p_sort_by: "registration",
      p_sort_direction: filters.sortDirection,
      p_gender: "all",
    },
  );
  if (error) {
    throw new Error(`Could not load members: ${error.message}`);
  }
  return parseStaffMemberDirectory(data);
}

export async function getStaffMemberDetails(
  memberId: string,
): Promise<StaffMemberDetails> {
  if (!supabaseClient) {
    throw new Error("Member details are not configured.");
  }
  const { data, error } = await supabaseClient.functions.invoke(
    "member-management",
    { body: { action: "detail", memberId } },
  );
  if (error) {
    throw new Error(await getStaffMemberFunctionError(error));
  }
  return parseStaffMemberDetails(data);
}

export async function applyStaffMemberAccountAction(input: {
  action: "suspend" | "reinstate";
  memberId: string;
  reason: string;
}): Promise<void> {
  if (!supabaseClient) {
    throw new Error("Member management is not configured.");
  }
  const reason = input.reason.trim();
  if (reason.length < 10 || reason.length > 1000) {
    throw new Error("Enter a reason between 10 and 1,000 characters.");
  }
  const { data, error } = await supabaseClient.functions.invoke(
    "member-management",
    { body: { ...input, reason } },
  );
  if (error) {
    throw new Error(await getStaffMemberFunctionError(error));
  }
  if (
    typeof data !== "object" ||
    data === null ||
    !("memberId" in data) ||
    data.memberId !== input.memberId ||
    !("accountStatus" in data) ||
    data.accountStatus !==
      (input.action === "suspend" ? "suspended" : "active")
  ) {
    throw new Error("Member account action returned an invalid response.");
  }
}

async function getStaffMemberFunctionError(error: {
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
      // Fall through to the SDK error message when the response is not JSON.
    }
  }
  return `Member management request failed: ${error.message}`;
}
