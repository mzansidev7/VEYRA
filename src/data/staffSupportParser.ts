export type SupportTicketStatus = "open" | "pending" | "resolved" | "closed";
export type SupportTicketPriority = "low" | "normal" | "high" | "urgent";
export type SupportTicketCategory =
  | "account"
  | "technical"
  | "safety"
  | "verification"
  | "other";
export type SupportTicketView =
  | "all"
  | "unassigned"
  | "mine"
  | "escalated"
  | SupportTicketStatus;

export type SupportAgent = {
  id: string;
  name: string;
  roles: string[];
  isSenior: boolean;
  workload: number;
};

export type SupportTicketRow = {
  id: string;
  memberId: string;
  memberName: string;
  email: string | null;
  category: SupportTicketCategory;
  subject: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  assignedStaffMemberId: string | null;
  assignedStaffName: string | null;
  escalatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastResponseAt: string;
  replyCount: number;
};

export type SupportTicketDetail = SupportTicketRow & {
  message: string;
  messages: {
    id: string;
    body: string;
    sender: "member" | "staff";
    senderName: string;
    createdAt: string;
  }[];
  internalNotes: {
    id: string;
    note: string;
    authorName: string;
    createdAt: string;
  }[] | null;
  events: {
    id: string;
    action: string;
    oldStatus: string | null;
    newStatus: string | null;
    oldPriority: string | null;
    newPriority: string | null;
    oldAssigneeId: string | null;
    newAssigneeId: string | null;
    details: Record<string, unknown>;
    actorName: string;
    createdAt: string;
  }[];
};

export type SupportDashboard = {
  generatedAt: string;
  dateRange: { from: string; to: string };
  tickets: {
    total: number;
    open: number;
    pending: number;
    resolved: number;
    closed: number;
    escalated: number;
    receivedToday: number;
    urgentOpen: number;
    overdue: number | null;
  };
  averageFirstResponseMinutes: number | null;
  averageResolutionMinutes: number | null;
  categoryBreakdown: { category: SupportTicketCategory; count: number }[];
  priorityBreakdown: { priority: SupportTicketPriority; count: number }[];
  agentWorkload: { agentId: string; agentName: string; openCount: number }[];
};

export type SupportTicketQueue = {
  tickets: SupportTicketRow[];
  total: number;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Support data is invalid: ${field}.`);
  }
  return value;
}

function nullableString(value: unknown, field: string): string | null {
  if (value === null) return null;
  return requiredString(value, field);
}

function requiredCount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Support data is invalid: ${field}.`);
  }
  return value;
}

function nullableMinutes(value: unknown, field: string): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Support data is invalid: ${field}.`);
  }
  return value;
}

function parseStatus(value: unknown, field: string): SupportTicketStatus {
  if (
    value !== "open" &&
    value !== "pending" &&
    value !== "resolved" &&
    value !== "closed"
  ) {
    throw new Error(`Support data is invalid: ${field}.`);
  }
  return value;
}

function parsePriority(value: unknown, field: string): SupportTicketPriority {
  if (
    value !== "low" &&
    value !== "normal" &&
    value !== "high" &&
    value !== "urgent"
  ) {
    throw new Error(`Support data is invalid: ${field}.`);
  }
  return value;
}

function parseCategory(value: unknown, field: string): SupportTicketCategory {
  if (
    value !== "account" &&
    value !== "technical" &&
    value !== "safety" &&
    value !== "verification" &&
    value !== "other"
  ) {
    throw new Error(`Support data is invalid: ${field}.`);
  }
  return value;
}

function parseTicket(value: unknown, field: string): SupportTicketRow {
  if (!isRecord(value)) {
    throw new Error(`Support data is invalid: ${field}.`);
  }
  const email = value.email;
  if (email !== null && typeof email !== "string") {
    throw new Error(`Support data is invalid: ${field}.email.`);
  }
  return {
    id: requiredString(value.id, `${field}.id`),
    memberId: requiredString(value.member_id, `${field}.member_id`),
    memberName: requiredString(value.member_name, `${field}.member_name`),
    email,
    category: parseCategory(value.category, `${field}.category`),
    subject: requiredString(value.subject, `${field}.subject`),
    status: parseStatus(value.status, `${field}.status`),
    priority: parsePriority(value.priority, `${field}.priority`),
    assignedStaffMemberId: nullableString(
      value.assigned_staff_member_id,
      `${field}.assigned_staff_member_id`,
    ),
    assignedStaffName: nullableString(
      value.assigned_staff_name,
      `${field}.assigned_staff_name`,
    ),
    escalatedAt: nullableString(value.escalated_at, `${field}.escalated_at`),
    createdAt: requiredString(value.created_at, `${field}.created_at`),
    updatedAt: requiredString(value.updated_at, `${field}.updated_at`),
    lastResponseAt: requiredString(
      value.last_response_at,
      `${field}.last_response_at`,
    ),
    replyCount: requiredCount(value.reply_count, `${field}.reply_count`),
  };
}

function parseBreakdown<T extends string>(
  value: unknown,
  field: string,
  parseKey: (value: unknown, field: string) => T,
): { key: T; count: number }[] {
  if (!Array.isArray(value)) {
    throw new Error(`Support data is invalid: ${field}.`);
  }
  return value.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`Support data is invalid: ${field}[${index}].`);
    }
    return {
      key: parseKey(entry.category ?? entry.priority, `${field}[${index}]`),
      count: requiredCount(entry.count, `${field}[${index}].count`),
    };
  });
}

export function parseSupportAgents(value: unknown): {
  agents: SupportAgent[];
  currentStaffMemberId: string | null;
} {
  if (!isRecord(value) || !Array.isArray(value.agents)) {
    throw new Error("Support agents returned an invalid response.");
  }
  return {
    currentStaffMemberId: nullableString(
      value.current_staff_member_id,
      "current_staff_member_id",
    ),
    agents: value.agents.map((entry, index) => {
      if (!isRecord(entry) || !Array.isArray(entry.roles)) {
        throw new Error(`Support agent is invalid at row ${index + 1}.`);
      }
      return {
        id: requiredString(entry.id, `agents[${index}].id`),
        name: requiredString(entry.name, `agents[${index}].name`),
        roles: entry.roles.map((role, roleIndex) =>
          requiredString(role, `agents[${index}].roles[${roleIndex}]`)),
        isSenior: entry.is_senior === true,
        workload: requiredCount(entry.workload, `agents[${index}].workload`),
      };
    }),
  };
}

export function parseSupportDashboard(value: unknown): SupportDashboard {
  if (!isRecord(value) || !isRecord(value.tickets) || !isRecord(value.date_range)) {
    throw new Error("Support dashboard returned an invalid response.");
  }
  const tickets = value.tickets;
  if (!Array.isArray(value.agent_workload)) {
    throw new Error("Support dashboard returned incomplete data.");
  }
  const agentWorkload = value.agent_workload.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`Agent workload is invalid at row ${index + 1}.`);
    }
    return {
      agentId: requiredString(entry.agent_id, `agent_workload[${index}].agent_id`),
      agentName: requiredString(
        entry.agent_name,
        `agent_workload[${index}].agent_name`,
      ),
      openCount: requiredCount(
        entry.open_count,
        `agent_workload[${index}].open_count`,
      ),
    };
  });
  const overdue = tickets.overdue === null
    ? null
    : requiredCount(tickets.overdue, "tickets.overdue");
  return {
    generatedAt: requiredString(value.generated_at, "generated_at"),
    dateRange: {
      from: requiredString(value.date_range.from, "date_range.from"),
      to: requiredString(value.date_range.to, "date_range.to"),
    },
    tickets: {
      total: requiredCount(tickets.total, "tickets.total"),
      open: requiredCount(tickets.open, "tickets.open"),
      pending: requiredCount(tickets.pending, "tickets.pending"),
      resolved: requiredCount(tickets.resolved, "tickets.resolved"),
      closed: requiredCount(tickets.closed, "tickets.closed"),
      escalated: requiredCount(tickets.escalated, "tickets.escalated"),
      receivedToday: requiredCount(tickets.received_today, "tickets.received_today"),
      urgentOpen: requiredCount(tickets.urgent_open, "tickets.urgent_open"),
      overdue,
    },
    averageFirstResponseMinutes: nullableMinutes(
      value.average_first_response_minutes,
      "average_first_response_minutes",
    ),
    averageResolutionMinutes: nullableMinutes(
      value.average_resolution_minutes,
      "average_resolution_minutes",
    ),
    categoryBreakdown: parseBreakdown(
      value.category_breakdown,
      "category_breakdown",
      parseCategory,
    ).map(({ key, count }) => ({ category: key, count })),
    priorityBreakdown: parseBreakdown(
      value.priority_breakdown,
      "priority_breakdown",
      parsePriority,
    ).map(({ key, count }) => ({ priority: key, count })),
    agentWorkload,
  };
}

export function parseSupportTicketQueue(value: unknown): SupportTicketQueue {
  if (!isRecord(value) || !Array.isArray(value.tickets)) {
    throw new Error("Support ticket queue returned an invalid response.");
  }
  return {
    total: requiredCount(value.total, "total"),
    tickets: value.tickets.map((ticket, index) =>
      parseTicket(ticket, `tickets[${index}]`)),
  };
}

export function parseSupportTicketDetail(value: unknown): SupportTicketDetail {
  if (
    !isRecord(value) ||
    !isRecord(value.ticket) ||
    !Array.isArray(value.messages) ||
    !Array.isArray(value.events) ||
    (value.internal_notes !== null && !Array.isArray(value.internal_notes))
  ) {
    throw new Error("Support ticket detail returned an invalid response.");
  }
  const ticket = parseTicket(value.ticket, "ticket");
  const messages = value.messages.map((entry, index) => {
    if (
      !isRecord(entry) ||
      (entry.sender !== "member" && entry.sender !== "staff")
    ) {
      throw new Error(`Support message is invalid at row ${index + 1}.`);
    }
    const sender: "member" | "staff" = entry.sender;
    return {
      id: requiredString(entry.id, `messages[${index}].id`),
      body: requiredString(entry.body, `messages[${index}].body`),
      sender,
      senderName: requiredString(
        entry.sender_name,
        `messages[${index}].sender_name`,
      ),
      createdAt: requiredString(
        entry.created_at,
        `messages[${index}].created_at`,
      ),
    };
  });
  const internalNotes = value.internal_notes === null
    ? null
    : value.internal_notes.map((entry, index) => {
        if (!isRecord(entry)) {
          throw new Error(`Internal note is invalid at row ${index + 1}.`);
        }
        return {
          id: requiredString(entry.id, `internal_notes[${index}].id`),
          note: requiredString(entry.note, `internal_notes[${index}].note`),
          authorName: requiredString(
            entry.author_name,
            `internal_notes[${index}].author_name`,
          ),
          createdAt: requiredString(
            entry.created_at,
            `internal_notes[${index}].created_at`,
          ),
        };
      });
  const events = value.events.map((entry, index) => {
    if (!isRecord(entry) || !isRecord(entry.details)) {
      throw new Error(`Ticket event is invalid at row ${index + 1}.`);
    }
    return {
      id: requiredString(entry.id, `events[${index}].id`),
      action: requiredString(entry.action, `events[${index}].action`),
      oldStatus: nullableString(
        entry.old_status,
        `events[${index}].old_status`,
      ),
      newStatus: nullableString(
        entry.new_status,
        `events[${index}].new_status`,
      ),
      oldPriority: nullableString(
        entry.old_priority,
        `events[${index}].old_priority`,
      ),
      newPriority: nullableString(
        entry.new_priority,
        `events[${index}].new_priority`,
      ),
      oldAssigneeId: nullableString(
        entry.old_assigned_staff_member_id,
        `events[${index}].old_assigned_staff_member_id`,
      ),
      newAssigneeId: nullableString(
        entry.new_assigned_staff_member_id,
        `events[${index}].new_assigned_staff_member_id`,
      ),
      details: entry.details,
      actorName: requiredString(entry.actor_name, `events[${index}].actor_name`),
      createdAt: requiredString(entry.created_at, `events[${index}].created_at`),
    };
  });
  return {
    ...ticket,
    message: requiredString(value.ticket.message, "ticket.message"),
    messages,
    internalNotes,
    events,
  };
}
