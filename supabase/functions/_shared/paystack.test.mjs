import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isPaystackTestConfigured,
  verifyPaystackSignature,
} from "./paystack.ts";

test("requires explicit Test Mode and a test secret key", () => {
  assert.equal(isPaystackTestConfigured("test", "sk_test_example"), true);
  assert.equal(isPaystackTestConfigured("live", "sk_test_example"), false);
  assert.equal(isPaystackTestConfigured("test", "sk_live_example"), false);
  assert.equal(isPaystackTestConfigured("test", undefined), false);
});

test("accepts only a valid HMAC-SHA512 signature for the exact body", async () => {
  const secret = "sk_test_unit_test_secret";
  const body = new TextEncoder().encode('{"event":"charge.success"}');
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, body);
  const hexSignature = [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  assert.equal(
    await verifyPaystackSignature(secret, body.buffer, hexSignature),
    true,
  );
  assert.equal(
    await verifyPaystackSignature(secret, body.buffer, hexSignature.toUpperCase()),
    true,
  );

  const changedBody = new TextEncoder().encode('{"event":"charge.failed"}');
  assert.equal(
    await verifyPaystackSignature(secret, changedBody.buffer, hexSignature),
    false,
  );
  assert.equal(await verifyPaystackSignature(secret, body.buffer, "invalid"), false);
});
