import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isMfaTestingIssuer } from "../src/auth/staffMfaTesting.js";
import { resolveSupabaseEnvironment } from "../src/lib/supabaseEnvironment.js";

const testingUrl = "https://psciqgbthnidsdemkebc.supabase.co";
const productionUrl = "https://moemphrlmafvmrmltrxd.supabase.co";
const localUrl = "http://127.0.0.1:54321";
const publicKey = jwtWithRole("anon");

function jwtWithRole(role) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signature = Buffer.from("synthetic-signature").toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode({ role })}.${signature}`;
}

function jwtWithIssuer(issuer) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode({ iss: issuer })}.c2ln`;
}

function config(values = {}) {
  return {
    SUPABASE_LOCAL_URL: localUrl,
    SUPABASE_LOCAL_ANON_KEY: publicKey,
    SUPABASE_TESTING_URL: testingUrl,
    SUPABASE_TESTING_ANON_KEY: publicKey,
    SUPABASE_PRODUCTION_URL: productionUrl,
    SUPABASE_PRODUCTION_ANON_KEY: publicKey,
    ...values,
  };
}

test("local selects only local Supabase configuration", () => {
  const selected = resolveSupabaseEnvironment("local", config());
  assert.equal(selected.environment, "local");
  assert.equal(selected.projectRef, null);
  assert.equal(selected.url, localUrl);
  assert.equal(selected.anonKey, publicKey);
});

test("testing selects and validates the testing project", () => {
  const selected = resolveSupabaseEnvironment("testing", config());
  assert.equal(selected.environment, "testing");
  assert.equal(selected.projectRef, "psciqgbthnidsdemkebc");
  assert.equal(selected.url, testingUrl);
});

test("production selects and validates the production project", () => {
  const selected = resolveSupabaseEnvironment("production", config());
  assert.equal(selected.environment, "production");
  assert.equal(selected.projectRef, "moemphrlmafvmrmltrxd");
  assert.equal(selected.url, productionUrl);
});

test("missing environment fails instead of selecting a default", () => {
  assert.throws(() => resolveSupabaseEnvironment(undefined, config()), /VEYRA_ENVIRONMENT/);
});

test("missing selected URL fails", () => {
  assert.throws(
    () => resolveSupabaseEnvironment("testing", config({ SUPABASE_TESTING_URL: "" })),
    /SUPABASE_TESTING_URL is required/,
  );
});

test("missing selected public key fails", () => {
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "production",
        config({ SUPABASE_PRODUCTION_ANON_KEY: "" }),
      ),
    /SUPABASE_PRODUCTION_ANON_KEY is required/,
  );
});

test("testing rejects a production URL", () => {
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "testing",
        config({ SUPABASE_TESTING_URL: productionUrl }),
      ),
    /testing project/,
  );
});

test("production rejects a testing URL", () => {
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "production",
        config({ SUPABASE_PRODUCTION_URL: testingUrl }),
      ),
    /production project/,
  );
});

test("local never falls back to hosted configuration", () => {
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "local",
        config({
          SUPABASE_LOCAL_URL: "",
          SUPABASE_LOCAL_ANON_KEY: "",
        }),
      ),
    /SUPABASE_LOCAL_URL is required/,
  );
});

test("local rejects hosted URLs and service-role credentials", () => {
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "local",
        config({ SUPABASE_LOCAL_URL: testingUrl }),
      ),
    /Hosted URLs are not allowed/,
  );
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "local",
        config({ SUPABASE_LOCAL_ANON_KEY: jwtWithRole("service_role") }),
      ),
    /anon role/,
  );
});

test("local rejects hostnames that only resemble private IPv6 prefixes", () => {
  for (const hostname of [
    "fc.example.com",
    "fd.example.com",
    "fe80.example.com",
    "feb.example.com",
  ]) {
    assert.throws(
      () =>
        resolveSupabaseEnvironment(
          "local",
          config({ SUPABASE_LOCAL_URL: `http://${hostname}:54321` }),
        ),
      /Local Supabase must use an HTTP loopback or private-network URL/,
      hostname,
    );
  }
});

test("local accepts localhost, loopback, and private LAN addresses", () => {
  for (const url of [
    "http://localhost:54321",
    "http://127.0.0.1:54321",
    "http://[::1]:54321",
    "http://192.168.1.20:54321",
    "http://[fd12:3456::1]:54321",
    "http://[fe80::1]:54321",
  ]) {
    assert.equal(
      resolveSupabaseEnvironment(
        "local",
        config({ SUPABASE_LOCAL_URL: url }),
      ).url,
      new URL(url).origin,
    );
  }
});

test("local rejects public IPv4 and IPv6 addresses", () => {
  for (const url of [
    "http://8.8.8.8:54321",
    "http://[2001:4860:4860::8888]:54321",
  ]) {
    assert.throws(
      () =>
        resolveSupabaseEnvironment(
          "local",
          config({ SUPABASE_LOCAL_URL: url }),
        ),
      /Local Supabase must use an HTTP loopback or private-network URL/,
    );
  }
});

test("local rejects malformed URLs and unsupported protocols", () => {
  for (const url of ["not-a-url", "http://[::1", "https://127.0.0.1:54321"]) {
    assert.throws(() =>
      resolveSupabaseEnvironment(
        "local",
        config({ SUPABASE_LOCAL_URL: url }),
      ),
    );
  }
});

test("public key validation accepts anon JWTs and publishable keys", () => {
  const publishableKey = `sb_publishable_${"a".repeat(32)}`;
  assert.equal(
    resolveSupabaseEnvironment(
      "testing",
      config({ SUPABASE_TESTING_ANON_KEY: publicKey }),
    ).anonKey,
    publicKey,
  );
  assert.equal(
    resolveSupabaseEnvironment(
      "testing",
      config({ SUPABASE_TESTING_ANON_KEY: publishableKey }),
    ).anonKey,
    publishableKey,
  );
});

test("public key validation rejects empty, malformed, and secret keys", () => {
  for (const key of ["", "  "]) {
    assert.throws(
      () =>
        resolveSupabaseEnvironment(
          "testing",
          config({ SUPABASE_TESTING_ANON_KEY: key }),
        ),
      /SUPABASE_TESTING_ANON_KEY is required/,
    );
  }

  for (const key of [
    "sb_publishable_",
    "sb_publishable_short",
    "sb_publishable_invalid!",
    "sb_secret_synthetic_test_value",
  ]) {
    let caught;
    try {
      resolveSupabaseEnvironment(
        "testing",
        config({ SUPABASE_TESTING_ANON_KEY: key }),
      );
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof Error);
    assert.equal(caught.message.includes(key), false);
  }
});

test("public key validation rejects malformed JWTs and service-role JWTs", () => {
  for (const key of [
    "not.a.jwt",
    jwtWithRole("service_role"),
  ]) {
    assert.throws(
      () =>
        resolveSupabaseEnvironment(
          "testing",
          config({ SUPABASE_TESTING_ANON_KEY: key }),
        ),
    );
  }
});

test("local MFA issuer exception is limited to the local environment", () => {
  const localIssuer = jwtWithIssuer("http://127.0.0.1:54321/auth/v1");
  assert.equal(isMfaTestingIssuer(localIssuer, "local"), true);
  assert.equal(isMfaTestingIssuer(localIssuer, "testing"), false);
  assert.equal(isMfaTestingIssuer(localIssuer, "production"), false);
});

test("hosted testing MFA issuer exception is limited to testing", () => {
  const testingIssuer = jwtWithIssuer(
    "https://psciqgbthnidsdemkebc.supabase.co/auth/v1",
  );
  assert.equal(isMfaTestingIssuer(testingIssuer, "testing"), true);
  assert.equal(isMfaTestingIssuer(testingIssuer, "local"), false);
  assert.equal(isMfaTestingIssuer(testingIssuer, "production"), false);
});

test("missing and unknown environments fail closed for MFA exceptions", () => {
  const localIssuer = jwtWithIssuer("http://127.0.0.1:54321/auth/v1");
  const testingIssuer = jwtWithIssuer(
    "https://psciqgbthnidsdemkebc.supabase.co/auth/v1",
  );
  for (const environment of [undefined, "staging", ""]) {
    assert.equal(isMfaTestingIssuer(localIssuer, environment), false);
    assert.equal(isMfaTestingIssuer(testingIssuer, environment), false);
  }
});

test("EAS profiles map to matching environments without credential fallbacks", async () => {
  const eas = JSON.parse(
    await readFile(new URL("../eas.json", import.meta.url), "utf8"),
  );
  const mappings = {
    development: { easEnvironment: "development", appEnvironment: "local" },
    preview: { easEnvironment: "preview", appEnvironment: "testing" },
    production: { easEnvironment: "production", appEnvironment: "production" },
  };

  for (const [profileName, mapping] of Object.entries(mappings)) {
    const profile = eas.build[profileName];
    assert.equal(profile.environment, mapping.easEnvironment);
    assert.deepEqual(profile.env, {
      VEYRA_ENVIRONMENT: mapping.appEnvironment,
    });
  }

  const appConfig = await readFile(
    new URL("../app.config.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    appConfig,
    /resolveSupabaseEnvironment\(\s*process\.env\.VEYRA_ENVIRONMENT,\s*process\.env/,
  );
});

test("production EAS workflow explicitly selects the production profile", async () => {
  const workflow = await readFile(
    new URL("../.eas/workflows/create-production-builds.yml", import.meta.url),
    "utf8",
  );
  const androidJob = workflow.split("  build_android:")[1]?.split("  build_ios:")[0];
  const iosJob = workflow.split("  build_ios:")[1];
  assert.match(androidJob ?? "", /profile:\s*production/);
  assert.match(iosJob ?? "", /profile:\s*production/);
});

test("environment example has placeholders only and README uses current setup", async () => {
  const example = await readFile(
    new URL("../.env.example", import.meta.url),
    "utf8",
  );
  for (const name of [
    "VEYRA_ENVIRONMENT",
    "SUPABASE_LOCAL_URL",
    "SUPABASE_LOCAL_ANON_KEY",
    "SUPABASE_TESTING_URL",
    "SUPABASE_TESTING_ANON_KEY",
    "SUPABASE_PRODUCTION_URL",
    "SUPABASE_PRODUCTION_ANON_KEY",
  ]) {
    assert.match(example, new RegExp(`^${name}=<[^>]+>$`, "m"));
  }
  assert.match(example, /does not configure EAS/i);

  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  assert.equal(
    /EXPO_PUBLIC_SUPABASE_(?:URL|ANON_KEY)/.test(readme),
    false,
    "README must not instruct developers to configure obsolete variables",
  );
  assert.ok(readme.includes("EAS Dashboard → Environment variables"));
  assert.ok(readme.includes("create or populate EAS variables"));
});

test("staff MFA test bypass uses only the validated selected environment", async () => {
  const gate = await readFile(
    new URL("../src/components/staff/StaffSecurityGate.tsx", import.meta.url),
    "utf8",
  );
  const helper = await readFile(
    new URL("../src/auth/staffMfaTesting.js", import.meta.url),
    "utf8",
  );
  assert.match(
    gate,
    /isMfaTestingIssuer\(session\.access_token,\s*supabaseEnvironment\)/,
  );
  assert.equal(/process\.env|fetch\s*\(/.test(helper), false);
});

test("mobile client does not read a service-role environment variable", async () => {
  const source = await readFile(
    new URL("../src/lib/supabaseClient.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /SERVICE_ROLE_KEY|service_role/i);
});
