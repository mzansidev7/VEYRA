import assert from "node:assert/strict";
import test from "node:test";
import {
  parseVerificationDetail,
  parseVerificationOverview,
  parseVerificationQueue,
} from "../src/data/staffVerificationParser.ts";

const submission = {
  id: "submission-1",
  user_id: "member-1",
  verification_type: "identity",
  status: "pending",
  assigned_staff_member_id: null,
  submitted_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-01T10:00:00.000Z",
  reviewed_at: null,
  member_name: "Member One",
  assigned_staff_name: null,
};

test("parses verification overview metrics and recent submissions", () => {
  const result = parseVerificationOverview({
    total: 4,
    pending: 2,
    in_review: 1,
    approved: 1,
    rejected: 0,
    resubmissions: 0,
    average_review_minutes: 24.5,
    recent: [{
      id: submission.id,
      user_id: submission.user_id,
      verification_type: submission.verification_type,
      status: submission.status,
      submitted_at: submission.submitted_at,
      member_name: submission.member_name,
    }],
    agent_workload: [{ id: "staff-1", name: "Reviewer", open_count: 2 }],
  });

  assert.equal(result.pending, 2);
  assert.equal(result.average_review_minutes, 24.5);
  assert.equal(result.recent[0].member_name, "Member One");
  assert.equal(result.agent_workload[0].open_count, 2);
});

test("parses paged submissions and rejects invalid statuses or counts", () => {
  const result = parseVerificationQueue({
    total: 1,
    submissions: [submission],
  });
  assert.equal(result.total, 1);
  assert.equal(result.submissions[0].status, "pending");

  assert.throws(
    () => parseVerificationQueue({
      total: -1,
      submissions: [submission],
    }),
    /total/,
  );
  assert.throws(
    () => parseVerificationQueue({
      total: 1,
      submissions: [{ ...submission, status: "unknown" }],
    }),
    /status/,
  );
});

test("parses secure evidence metadata and keeps storage paths out of UI data", () => {
  const result = parseVerificationDetail({
    submission: {
      ...submission,
      email_verified: true,
      account_status: "active",
      reviewed_by: null,
      member_message: null,
      photo_status: "not_started",
      identity_status: "pending",
    },
    evidence: [{
      id: "evidence-1",
      content_type: "image/jpeg",
      file_size_bytes: 4096,
      created_at: "2026-12-01T10:01:00.000Z",
      storage_path: "private/member-1/evidence.jpg",
    }],
    attempts: [{
      id: "attempt-1",
      status: "pending",
      submitted_at: submission.submitted_at,
      reviewed_at: null,
      member_message: null,
    }],
    events: [],
    status_history: [],
    internal_notes: null,
  });

  assert.equal(result.submission.email_verified, true);
  assert.equal(result.evidence[0].content_type, "image/jpeg");
  assert.equal("storage_path" in result.evidence[0], false);
  assert.equal(result.internal_notes, null);
});

test("rejects unsupported evidence content types", () => {
  assert.throws(
    () => parseVerificationDetail({
      submission: {
        ...submission,
        email_verified: true,
        account_status: "active",
        reviewed_by: null,
        member_message: null,
        photo_status: null,
        identity_status: null,
      },
      evidence: [{
        id: "evidence-1",
        content_type: "text/plain",
        file_size_bytes: 20,
        created_at: "2026-12-01T10:01:00.000Z",
      }],
      attempts: [],
      events: [],
      status_history: [],
      internal_notes: [],
    }),
    /content_type/,
  );
});
