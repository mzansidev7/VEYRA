import assert from "node:assert/strict";
import test from "node:test";
import {
  parseSafetyOverview,
  parseSafetyReportDetail,
  parseSafetyReportPage,
} from "../src/data/staffSafetyParser.ts";

const report = {
  id: "report-1",
  reporter_id: "reporter-1",
  reporter_name: "Reporter",
  reported_user_id: "member-1",
  reported_member_name: "Reported member",
  reason: "harassment",
  content_type: "message",
  status: "pending",
  priority: "high",
  created_at: "2026-12-06T08:00:00.000Z",
  reviewed_at: null,
  assigned_staff_member_id: null,
  assigned_staff_name: null,
  escalated_at: null,
};

test("parses moderation overview counts and recent actions", () => {
  const overview = parseSafetyOverview({
    date_range: { from: "2026-11-07", to: "2026-12-06" },
    reports: {
      total: 4,
      new: 2,
      awaiting_review: 2,
      under_investigation: 1,
      escalated: 0,
      resolved: 1,
    },
    suspended_accounts: 1,
    active_restrictions_supported: false,
    category_breakdown: [{ category: "harassment", count: 2 }],
    recent_actions: [
      {
        report_id: "report-1",
        action: "report.updated",
        created_at: "2026-12-06T08:00:00.000Z",
        actor_name: "Moderator",
        reported_member_name: "Reported member",
      },
    ],
  });

  assert.equal(overview.reports.awaitingReview, 2);
  assert.equal(overview.activeRestrictionsSupported, false);
  assert.equal(overview.recentActions[0].actorName, "Moderator");
});

test("parses the production metrics shape returned by the hosted overview RPC", () => {
  const overview = parseSafetyOverview({
    date_range: { from: "2026-11-07", to: "2026-12-06" },
    metrics: {
      total_reports: 5,
      new_reports: 2,
      awaiting_review: 2,
      under_investigation: 1,
      escalated_reports: 1,
      resolved_reports: 1,
      suspended_accounts: 3,
      active_restrictions: null,
    },
    categories: { harassment: 2, spam: 3 },
    recent_actions: [],
  });

  assert.equal(overview.reports.total, 5);
  assert.equal(overview.reports.escalated, 1);
  assert.equal(overview.suspendedAccounts, 3);
  assert.equal(overview.activeRestrictionsSupported, null);
  assert.equal(overview.categoryBreakdown.length, 2);
});

test("rejects malformed queue report status and negative totals", () => {
  assert.throws(
    () => parseSafetyReportPage({ total: 0, reports: [{ ...report, status: "open" }] }),
    /reports\[0\]\.status/,
  );
  assert.throws(
    () => parseSafetyReportPage({ total: -1, reports: [] }),
    /reports.total/,
  );
});

test("only accepts HTTPS URLs in permission-filtered report evidence", () => {
  const detail = {
    report: {
      ...report,
      resolution: null,
      conversation_id: null,
      reported_account_status: "active",
      reported_banned_until: null,
      profile_evidence: { bio: "Reported bio", photos: ["https://example.test/a.jpg"] },
      reported_message: {
        id: "message-1",
        sender_id: "member-1",
        body: "Reported text",
        created_at: "2026-12-06T08:00:00.000Z",
      },
    },
    events: [],
    internal_notes: [],
  };

  assert.equal(parseSafetyReportDetail(detail).report.reportedMessage?.body, "Reported text");
  assert.throws(
    () =>
      parseSafetyReportDetail({
        ...detail,
        report: {
          ...detail.report,
          profile_evidence: { bio: null, photos: ["http://example.test/a.jpg"] },
        },
      }),
    /signed evidence photo URL/,
  );
});
