import assert from "node:assert/strict";
import test from "node:test";
import {
  parseSupportDashboard,
  parseSupportTicketDetail,
  parseSupportTicketQueue,
} from "../src/data/staffSupportParser.ts";

const ticket = {
  id: "ticket-1",
  member_id: "member-1",
  member_name: "Member One",
  email: "member@example.test",
  category: "account",
  subject: "Unable to update my profile",
  status: "open",
  priority: "high",
  assigned_staff_member_id: null,
  assigned_staff_name: null,
  escalated_at: null,
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-01T10:00:00.000Z",
  last_response_at: "2026-12-01T10:00:00.000Z",
  reply_count: 0,
};

test("parses support dashboard metrics, breakdowns, and nullable SLA fields", () => {
  const dashboard = parseSupportDashboard({
    generated_at: "2026-12-03T10:00:00.000Z",
    date_range: { from: "2026-11-04", to: "2026-12-03" },
    tickets: {
      total: 4,
      open: 1,
      pending: 1,
      resolved: 1,
      closed: 1,
      escalated: 0,
      received_today: 1,
      urgent_open: 0,
      overdue: null,
    },
    average_first_response_minutes: 25.5,
    average_resolution_minutes: null,
    category_breakdown: [{ category: "account", count: 2 }],
    priority_breakdown: [{ priority: "high", count: 1 }],
    agent_workload: [
      { agent_id: "staff-1", agent_name: "Agent One", open_count: 1 },
    ],
  });

  assert.equal(dashboard.tickets.open, 1);
  assert.equal(dashboard.tickets.overdue, null);
  assert.equal(dashboard.averageResolutionMinutes, null);
  assert.equal(dashboard.categoryBreakdown[0].category, "account");
  assert.equal(dashboard.agentWorkload[0].openCount, 1);
});

test("rejects malformed queue rows instead of exposing invalid ticket data", () => {
  assert.throws(
    () => parseSupportTicketQueue({ total: 1, tickets: [{ ...ticket, status: "waiting" }] }),
    /tickets\[0\]\.status/,
  );
  assert.throws(
    () => parseSupportTicketQueue({ total: -1, tickets: [] }),
    /total/,
  );
});

test("parses a permission-filtered ticket detail with private notes omitted", () => {
  const detail = parseSupportTicketDetail({
    ticket: { ...ticket, message: "I need help with my profile." },
    messages: [
      {
        id: "message-1",
        body: "We can help with that.",
        sender: "staff",
        sender_name: "Support Agent",
        created_at: "2026-12-01T10:05:00.000Z",
      },
    ],
    internal_notes: null,
    events: [],
  });

  assert.equal(detail.messages[0].sender, "staff");
  assert.equal(detail.internalNotes, null);
  assert.equal(detail.message, "I need help with my profile.");
});

test("rejects invalid conversation sender values", () => {
  assert.throws(
    () => parseSupportTicketDetail({
      ticket: { ...ticket, message: "Help" },
      messages: [
        {
          id: "message-1",
          body: "Reply",
          sender: "unknown",
          sender_name: "Someone",
          created_at: "2026-12-01T10:05:00.000Z",
        },
      ],
      internal_notes: [],
      events: [],
    }),
    /invalid at row 1/,
  );
});
