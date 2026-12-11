import assert from "node:assert/strict";
import test from "node:test";
import { parseStaffDashboardMetrics } from "../src/data/staffDashboardParser.ts";

function dashboard(overrides = {}) {
  return {
    generated_at: "2026-12-06T09:00:00.000Z",
    overview: {
      total_members: 100,
      registrations_today: 4,
      registrations_this_week: 12,
      registrations_this_month: 32,
      verified_members: null,
      active_accounts: 98,
      suspended_accounts: 2,
      total_matches: 51,
      new_reports_in_range: null,
    },
    engagement: {
      likes: 30,
      matches: 8,
      messages: 120,
      video_discovery_sessions: 6,
      tracked_members: 15,
    },
    moderation: {
      pending_reports: null,
      resolved_reports: null,
      reported_messages_awaiting_moderation: null,
    },
    support: {
      open_tickets: null,
      pending_tickets: null,
      resolved_tickets: null,
    },
    member_activity: {
      daily_active_members: 14,
      monthly_active_members: null,
    },
    recent_activity: [
      {
        kind: "registration",
        label: "New member registered",
        occurred_at: "2026-12-06T08:30:00.000Z",
      },
    ],
    ...overrides,
  };
}

test("parses overview metrics and keeps permission-restricted counts unavailable", () => {
  const result = parseStaffDashboardMetrics(dashboard());

  assert.equal(result.overview.total_members, 100);
  assert.equal(result.member_activity.daily_active_members, 14);
  assert.equal(result.moderation.pending_reports, null);
  assert.equal(result.support.open_tickets, null);
  assert.equal(result.recent_activity[0]?.kind, "registration");
});

test("rejects malformed or negative dashboard counts", () => {
  const invalid = dashboard({
    overview: {
      ...dashboard().overview,
      active_accounts: -1,
    },
  });

  assert.throws(() => parseStaffDashboardMetrics(invalid), /active_accounts/);
});
