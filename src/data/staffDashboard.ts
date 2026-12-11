import { supabaseClient } from "../lib/supabaseClient";
import {
  parseStaffDashboardMetrics,
  type StaffDashboardMetrics,
} from "./staffDashboardParser";

export type StaffDashboardDateRange = {
  from: string;
  to: string;
};

export async function getStaffDashboardMetrics(
  dateRange: StaffDashboardDateRange,
): Promise<StaffDashboardMetrics> {
  if (!supabaseClient) {
    throw new Error("Staff dashboard is not configured.");
  }

  const { data, error } = await supabaseClient.rpc(
    "get_support_dashboard_metrics",
    { p_from: dateRange.from, p_to: dateRange.to },
  );
  if (error) {
    throw new Error(`Could not load the staff overview: ${error.message}`);
  }

  return parseStaffDashboardMetrics(data);
}
