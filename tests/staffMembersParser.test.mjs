import assert from "node:assert/strict";
import test from "node:test";
import {
  parseStaffMemberDetails,
  parseStaffMemberDirectory,
} from "../src/data/staffMembersParser.ts";

test("parses the minimal member directory fields without retaining contact data", () => {
  const result = parseStaffMemberDirectory({
    page: 1,
    page_size: 25,
    total: 1,
    members: [
      {
        user_id: "member-1",
        display_name: "Member One",
        created_at: "2026-12-01T10:00:00.000Z",
        last_active_at: null,
        account_status: "active",
        email: "not-retained@example.test",
      },
    ],
  });

  assert.deepEqual(result.members[0], {
    userId: "member-1",
    displayName: "Member One",
    createdAt: "2026-12-01T10:00:00.000Z",
    lastActiveAt: null,
    accountStatus: "active",
  });
});

test("rejects invalid member statuses and pagination counts", () => {
  assert.throws(
    () =>
      parseStaffMemberDirectory({
        page: 1,
        page_size: 25,
        total: 1,
        members: [
          {
            user_id: "member-1",
            display_name: "Member One",
            created_at: "2026-12-01T10:00:00.000Z",
            last_active_at: null,
            account_status: "deleted",
          },
        ],
      }),
    /invalid member/,
  );
  assert.throws(
    () =>
      parseStaffMemberDirectory({
        page: 1,
        page_size: -1,
        total: 0,
        members: [],
      }),
    /page size/,
  );
});

test("parses permission-filtered member details and activity counts", () => {
  const result = parseStaffMemberDetails({
    member: {
      user_id: "member-1",
      display_name: "Member One",
      email: null,
      created_at: "2026-12-01T10:00:00.000Z",
      account_status: "active",
      last_active_at: null,
      city: "Cape Town",
      province: "Western Cape",
      country: "South Africa",
    },
    profile: { bio: null, interests: ["hiking"], intentions: ["relationship"] },
    verification: null,
    activity: { matches: 3 },
    safety: { block_count: 1, reports: null },
  });

  assert.equal(result.member.email, null);
  assert.equal(result.profile.interests[0], "hiking");
  assert.equal(result.activity.matches, 3);
  assert.equal(result.safety.reports, null);
});

test("rejects malformed member detail counts and verification data", () => {
  const details = {
    member: {
      user_id: "member-1",
      display_name: "Member One",
      email: null,
      created_at: "2026-12-01T10:00:00.000Z",
      account_status: "active",
      last_active_at: null,
      city: null,
      province: null,
      country: null,
    },
    profile: { bio: null, interests: [], intentions: [] },
    verification: null,
    activity: { matches: -1 },
    safety: { block_count: 0, reports: null },
  };

  assert.throws(() => parseStaffMemberDetails(details), /activity matches/);
  assert.throws(
    () =>
      parseStaffMemberDetails({
        ...details,
        activity: {},
        verification: { photo_status: "pending" },
      }),
    /verification data/,
  );
});
