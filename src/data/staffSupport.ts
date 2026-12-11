import { supabaseClient } from "../lib/supabaseClient";
import {
  parseSupportAgents,
  parseSupportDashboard,
  parseSupportTicketDetail,
  parseSupportTicketQueue,
  type SupportDashboard,
  type SupportTicketCategory,
  type SupportTicketPriority,
  type SupportTicketStatus,
  type SupportTicketView,
} from "./staffSupportParser";

export type SupportQueueFilters = {
  view: SupportTicketView;
  status: SupportTicketStatus | "all";
  category: SupportTicketCategory | "all";
  priority: SupportTicketPriority | "all";
  assigneeId: string;
  from: string;
  to: string;
  search: string;
  sortBy: "newest" | "oldest" | "priority" | "updated";
  sortDirection: "asc" | "desc";
  limit: number;
  offset: number;
};

function getClient() {
  if (!supabaseClient) {
    throw new Error("Supabase is not configured for staff support.");
  }
  return supabaseClient;
}

export async function getStaffSupportAgents() {
  const { data, error } = await getClient().rpc("get_support_workspace_agents");
  if (error) {
    throw new Error(`Support agents could not be loaded: ${error.message}`);
  }
  return parseSupportAgents(data);
}

export async function getStaffSupportDashboard(input: {
  from: string;
  to: string;
}): Promise<SupportDashboard> {
  const { data, error } = await getClient().rpc(
    "get_support_workspace_dashboard",
    { p_from: input.from, p_to: input.to },
  );
  if (error) {
    throw new Error(`Support dashboard could not be loaded: ${error.message}`);
  }
  return parseSupportDashboard(data);
}

export async function getStaffSupportTicketQueue(
  filters: SupportQueueFilters,
) {
  const { data, error } = await getClient().rpc("get_support_ticket_queue", {
    p_view: filters.view,
    p_status: filters.status,
    p_category: filters.category,
    p_priority: filters.priority,
    p_assignee_id: filters.assigneeId || null,
    p_unassigned_only: filters.view === "unassigned",
    p_from: filters.from || null,
    p_to: filters.to || null,
    p_search: filters.search.trim() || null,
    p_sort_by: filters.sortBy,
    p_sort_direction: filters.sortDirection,
    p_limit: filters.limit,
    p_offset: filters.offset,
  });
  if (error) {
    throw new Error(`Support tickets could not be loaded: ${error.message}`);
  }
  return parseSupportTicketQueue(data);
}

export async function getStaffSupportTicketDetail(ticketId: string) {
  const { data, error } = await getClient().rpc(
    "get_support_ticket_workspace_detail",
    { p_ticket_id: ticketId },
  );
  if (error) {
    throw new Error(`Support ticket could not be loaded: ${error.message}`);
  }
  return parseSupportTicketDetail(data);
}

export async function updateStaffSupportTicket(input: {
  ticketId: string;
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
}): Promise<void> {
  const { error } = await getClient().rpc("update_support_ticket", {
    p_ticket_id: input.ticketId,
    p_status: input.status ?? null,
    p_priority: input.priority ?? null,
    p_assigned_staff_member_id: null,
  });
  if (error) {
    throw new Error(`Ticket could not be updated: ${error.message}`);
  }
}

export async function assignStaffSupportTicket(
  ticketId: string,
  assigneeId: string | null,
): Promise<void> {
  const { error } = await getClient().rpc("assign_support_ticket", {
    p_ticket_id: ticketId,
    p_assignee_id: assigneeId,
  });
  if (error) {
    throw new Error(`Ticket assignment could not be updated: ${error.message}`);
  }
}

export async function escalateStaffSupportTicket(input: {
  ticketId: string;
  reason: string;
  seniorAssigneeId: string;
}): Promise<void> {
  const reason = input.reason.trim();
  if (reason.length < 5 || reason.length > 2000) {
    throw new Error("Enter an escalation reason between 5 and 2,000 characters.");
  }
  const { error } = await getClient().rpc("escalate_support_ticket", {
    p_ticket_id: input.ticketId,
    p_reason: reason,
    p_senior_assignee_id: input.seniorAssigneeId,
  });
  if (error) {
    throw new Error(`Ticket could not be escalated: ${error.message}`);
  }
}

export async function addStaffSupportTicketNote(
  ticketId: string,
  note: string,
): Promise<void> {
  const trimmedNote = note.trim();
  if (!trimmedNote || trimmedNote.length > 4000) {
    throw new Error("Enter an internal note of 1–4,000 characters.");
  }
  const { error } = await getClient().rpc("add_support_ticket_internal_note", {
    p_ticket_id: ticketId,
    p_note: trimmedNote,
  });
  if (error) {
    throw new Error(`Internal note could not be saved: ${error.message}`);
  }
}

export async function sendStaffSupportReply(
  ticketId: string,
  message: string,
): Promise<void> {
  const trimmedMessage = message.trim();
  if (!trimmedMessage || trimmedMessage.length > 4000) {
    throw new Error("Enter a reply of 1–4,000 characters.");
  }
  const { error } = await getClient().rpc("send_support_ticket_reply", {
    p_ticket_id: ticketId,
    p_message: trimmedMessage,
  });
  if (error) {
    throw new Error(`Reply could not be sent: ${error.message}`);
  }
}
