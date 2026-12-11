import assert from "node:assert/strict";
import test from "node:test";
import {
  parseActivityDashboard,
  parseActivityQueue,
} from "../src/data/staffActivityParser.ts";

const dashboard = {
  generated_at: "2026-12-06T10:00:00.000Z",
  date_range: { from: "2026-11-07", to: "2026-12-06" },
  current: {
    likes_sent: "9",
    likes_received: 9,
    matches: 3,
    active_matches: 2,
    video_sessions: 1,
    video_accepted: 1,
    video_connected: 1,
    video_completed: 1,
    video_not_connected: 0,
    average_video_duration_seconds: "63.5",
    video_acceptance_rate: 100,
    video_connection_rate: 100,
    active_members: 5,
  },
  previous: {
    likes_sent: 6,
    likes_received: 6,
    matches: 2,
    video_sessions: 0,
    video_connected: 0,
    video_completed: 0,
  },
  lifetime_visitors: { recorded_visits: 12, unique_visitor_profiles: 7 },
  today: { new_likes: 2, new_matches: 1 },
  series: [
    {
      date: "2026-12-06",
      likes_sent: 2,
      likes_received: 2,
      matches: 1,
      profile_visitor_records: 1,
      video_sessions: 0,
      active_members: 3,
    },
  ],
};

test("parses activity totals, comparisons, nullable video values, and daily series", () => {
  const parsed = parseActivityDashboard(dashboard);

  assert.equal(parsed.current.likesSent, 9);
  assert.equal(parsed.current.averageVideoDurationSeconds, 63.5);
  assert.equal(parsed.lifetimeVisitors.uniqueVisitorProfiles, 7);
  assert.equal(parsed.series[0].profileVisitorRecords, 1);
});

test("rejects malformed or negative aggregate metrics", () => {
  assert.throws(
    () => parseActivityDashboard({
      ...dashboard,
      current: { ...dashboard.current, likes_sent: -1 },
    }),
    /current\.likes_sent/,
  );
  assert.throws(
    () => parseActivityDashboard({
      ...dashboard,
      series: [{ ...dashboard.series[0], active_members: "not-a-count" }],
    }),
    /series\[0\]\.active_members/,
  );
});

test("parses privacy-filtered visitor and video session metadata", () => {
  const result = parseActivityQueue({
    total: 2,
    rows: [
      {
        kind: "visitors",
        id: "viewer-1:profile-1",
        first_user_id: "viewer-1",
        first_user_name: "Visitor",
        second_user_id: "profile-1",
        second_user_name: "Profile",
        status: "pending",
        created_at: "2026-12-01T10:00:00.000Z",
        updated_at: "2026-12-02T10:00:00.000Z",
        first_viewed_at: "2026-12-01T10:00:00.000Z",
        visit_count: 3,
        connected_at: null,
        ended_at: null,
        duration_seconds: null,
        end_reason: null,
      },
      {
        kind: "video",
        id: "session-1",
        first_user_id: "member-1",
        first_user_name: "Member One",
        second_user_id: "member-2",
        second_user_name: "Member Two",
        status: "completed",
        created_at: "2026-12-01T10:00:00.000Z",
        updated_at: "2026-12-01T10:05:00.000Z",
        first_viewed_at: null,
        visit_count: null,
        connected_at: "2026-12-01T10:01:00.000Z",
        ended_at: "2026-12-01T10:05:00.000Z",
        duration_seconds: 240,
        end_reason: "completed",
      },
    ],
  });

  assert.equal(result.total, 2);
  assert.equal(result.rows[0].visitCount, 3);
  assert.equal(result.rows[1].durationSeconds, 240);
  assert.equal(result.rows[1].connectedAt, "2026-12-01T10:01:00.000Z");
});

test("rejects unknown activity kinds and invalid result counts", () => {
  assert.throws(
    () => parseActivityQueue({
      total: 1,
      rows: [{ kind: "messages" }],
    }),
    /kind is invalid/,
  );
  assert.throws(
    () => parseActivityQueue({ total: -1, rows: [] }),
    /total/,
  );
});
