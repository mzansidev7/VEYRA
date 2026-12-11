import { supabaseClient } from "../lib/supabaseClient";
import {
  parseActivityDashboard,
  parseActivityQueue,
  type ActivityKind,
  type ActivityRange,
} from "./staffActivityParser";

function getClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff activity.");
  }
  return supabaseClient;
}

export async function getStaffActivityDashboard(
  range: ActivityRange,
) {
  const { data, error } = await getClient().rpc("get_staff_activity_dashboard", {
    p_from: range.from,
    p_to: range.to,
  });
  if (error) {
    throw new Error(`Dating activity could not be loaded: ${error.message}`);
  }
  return parseActivityDashboard(data);
}

export async function getStaffActivityQueue(input: {
  kind: ActivityKind;
  view: string;
  from: string;
  to: string;
  search: string;
  limit: number;
  offset: number;
  sortBy: "newest" | "oldest" | "updated";
}) {
  const { data, error } = await getClient().rpc("get_staff_activity_queue", {
    p_kind: input.kind,
    p_view: input.view,
    p_from: input.from || null,
    p_to: input.to || null,
    p_search: input.search.trim() || null,
    p_limit: input.limit,
    p_offset: input.offset,
    p_sort_by: input.sortBy,
  });
  if (error) {
    throw new Error(`Activity records could not be loaded: ${error.message}`);
  }
  return parseActivityQueue(data);
}

export async function auditStaffActivityExport(
  range: ActivityRange,
): Promise<void> {
  const { error } = await getClient().rpc("audit_staff_activity_export", {
    p_from: range.from,
    p_to: range.to,
    p_dataset: "aggregate_activity",
  });
  if (error) {
    throw new Error(`Activity export could not be authorized: ${error.message}`);
  }
}
