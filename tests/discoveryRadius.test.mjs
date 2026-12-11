import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_DISCOVERY_RADIUS_KM,
  isValidDiscoveryRadiusKm,
  normalizeDiscoveryRadiusKm,
} from "../src/data/discoveryRadius.ts";

test("discovery radius accepts Anywhere and 5 km increments through 500 km", () => {
  for (const radius of [0, 5, 15, 30, 500]) {
    assert.equal(isValidDiscoveryRadiusKm(radius), true);
    assert.equal(normalizeDiscoveryRadiusKm(radius), radius);
  }
});

test("discovery radius rejects values outside the contract", () => {
  for (const radius of [-5, 1, 6, 501, 505, 1000, 5.5, "15", null]) {
    assert.equal(isValidDiscoveryRadiusKm(radius), false);
  }
});

test("invalid legacy radius values normalize to the existing 50 km default", () => {
  for (const radius of [-5, 1, 6, 501, 505, null]) {
    assert.equal(
      normalizeDiscoveryRadiusKm(radius),
      DEFAULT_DISCOVERY_RADIUS_KM,
    );
  }
});
