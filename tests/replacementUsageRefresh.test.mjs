import assert from "node:assert/strict";
import test from "node:test";
import {
  createReplacementUsageRefreshCoordinator,
} from "../src/data/replacementUsageRefresh.ts";

function createHarness() {
  const states = [];
  const errors = [];
  const coordinator = createReplacementUsageRefreshCoordinator(
    (state) => states.push(state),
    (error) => errors.push(error),
  );
  return { coordinator, states, errors };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test("a successful midnight refresh reaches ready", async () => {
  const { coordinator, states } = createHarness();

  await coordinator.run(async () => true);

  assert.deepEqual(states, ["refreshing", "ready"]);
});

test("a failed entitlement refresh reaches unavailable instead of staying busy", async () => {
  const { coordinator, states, errors } = createHarness();
  const error = new Error("offline");

  await coordinator.run(async () => {
    throw error;
  });

  assert.deepEqual(states, ["refreshing", "unavailable"]);
  assert.deepEqual(errors, [error]);
});

test("a later refresh recovers after a failed attempt", async () => {
  const { coordinator, states } = createHarness();

  await coordinator.run(async () => false);
  await coordinator.run(async () => true);

  assert.deepEqual(states, [
    "refreshing",
    "unavailable",
    "refreshing",
    "ready",
  ]);
});

test("overlapping refresh triggers are serialized and coalesced", async () => {
  const { coordinator, states } = createHarness();
  const first = deferred();
  let secondStarted = false;

  const firstRun = coordinator.run(() => first.promise);
  const secondRun = coordinator.run(async () => {
    secondStarted = true;
    return true;
  });

  assert.equal(secondStarted, false);
  first.resolve(false);
  await Promise.all([firstRun, secondRun]);

  assert.equal(secondStarted, true);
  assert.deepEqual(states, [
    "refreshing",
    "unavailable",
    "refreshing",
    "ready",
  ]);
});

test("an invalidated older failure cannot override a newer successful refresh", async () => {
  const { coordinator, states } = createHarness();
  const older = deferred();

  const olderRun = coordinator.run(() => older.promise);
  coordinator.invalidate();
  const newerRun = coordinator.run(async () => true);
  older.resolve(false);
  await Promise.all([olderRun, newerRun]);

  assert.equal(states.at(-1), "ready");
  assert.deepEqual(states, [
    "refreshing",
    "ready",
    "refreshing",
    "ready",
  ]);
});
