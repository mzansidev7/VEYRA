import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isStaffMfaOptional } from "../src/auth/staffMfaPolicy.js";
import {
  resolveSupabaseEnvironment,
  validateSupabaseBuildEnvironment,
} from "../src/lib/supabaseEnvironment.js";

const developmentUrl = "https://psciqgbthnidsdemkebc.supabase.co";
const productionUrl = "https://moemphrlmafvmrmltrxd.supabase.co";
const publicKey = jwtWithRole("anon");

function jwtWithRole(role) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signature = Buffer.from("synthetic-signature").toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode({ role })}.${signature}`;
}

function config(values = {}) {
  return {
    SUPABASE_DEVELOPMENT_URL: developmentUrl,
    SUPABASE_DEVELOPMENT_ANON_KEY: publicKey,
    SUPABASE_PRODUCTION_URL: productionUrl,
    SUPABASE_PRODUCTION_ANON_KEY: publicKey,
    ...values,
  };
}

test("development selects only the fixed development project", () => {
  const selected = resolveSupabaseEnvironment("development", config());
  assert.equal(selected.environment, "development");
  assert.equal(selected.projectRef, "psciqgbthnidsdemkebc");
  assert.equal(selected.url, developmentUrl);
  assert.equal(selected.anonKey, publicKey);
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

test("legacy local and testing environment names are rejected", () => {
  for (const environment of ["local", "testing"]) {
    assert.throws(
      () => resolveSupabaseEnvironment(environment, config()),
      /development or production/,
    );
  }
});

test("EAS profiles enforce the development and production mapping", () => {
  for (const [profile, environment] of [
    ["development", "development"],
    ["preview", "development"],
    ["production", "production"],
  ]) {
    assert.doesNotThrow(() =>
      validateSupabaseBuildEnvironment(environment, profile),
    );
  }

  for (const [environment, profile] of [
    ["development", "production"],
    ["production", "development"],
    ["production", "preview"],
    ["development", "unknown"],
  ]) {
    assert.throws(
      () => validateSupabaseBuildEnvironment(environment, profile),
      /EAS build profile/,
    );
  }
  assert.throws(
    () => validateSupabaseBuildEnvironment("production", undefined),
    /only allowed for the production EAS build profile/,
  );
});

test("missing selected URL fails", () => {
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "development",
        config({ SUPABASE_DEVELOPMENT_URL: "" }),
      ),
    /SUPABASE_DEVELOPMENT_URL is required/,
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

test("development rejects production and local URLs", () => {
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "development",
        config({ SUPABASE_DEVELOPMENT_URL: productionUrl }),
      ),
    /development project/,
  );
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "development",
        config({ SUPABASE_DEVELOPMENT_URL: "http://127.0.0.1:54321" }),
      ),
    /development project/,
  );
});

test("production rejects a development URL", () => {
  assert.throws(
    () =>
      resolveSupabaseEnvironment(
        "production",
        config({ SUPABASE_PRODUCTION_URL: developmentUrl }),
      ),
    /production project/,
  );
});

test("public key validation accepts anon JWTs and publishable keys", () => {
  const publishableKey = `sb_publishable_${"a".repeat(32)}`;
  assert.equal(
    resolveSupabaseEnvironment(
      "development",
      config({ SUPABASE_DEVELOPMENT_ANON_KEY: publicKey }),
    ).anonKey,
    publicKey,
  );
  assert.equal(
    resolveSupabaseEnvironment(
      "development",
      config({ SUPABASE_DEVELOPMENT_ANON_KEY: publishableKey }),
    ).anonKey,
    publishableKey,
  );
});

test("public key validation rejects empty, malformed, and secret keys", () => {
  for (const key of ["", "  "]) {
    assert.throws(
      () =>
        resolveSupabaseEnvironment(
          "development",
          config({ SUPABASE_DEVELOPMENT_ANON_KEY: key }),
        ),
      /SUPABASE_DEVELOPMENT_ANON_KEY is required/,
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
        "development",
        config({ SUPABASE_DEVELOPMENT_ANON_KEY: key }),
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
          "development",
          config({ SUPABASE_DEVELOPMENT_ANON_KEY: key }),
        ),
    );
  }
});

test("development staff authentication skips MFA based on environment", () => {
  assert.equal(isStaffMfaOptional("development"), true);
});

test("production and invalid environments cannot skip staff MFA", () => {
  for (const environment of [
    "production",
    undefined,
    "",
    "staging",
    "local",
    "testing",
  ]) {
    assert.equal(isStaffMfaOptional(environment), false);
  }
});

test("staff MFA policy has no JWT-issuer or loopback exception", async () => {
  const policy = await readFile(
    new URL("../src/auth/staffMfaPolicy.js", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    policy,
    /accessToken|claims\.iss|127\.0\.0\.1|localhost|\[::1\]/,
  );
});

test("EAS profiles map to matching environments without credential fallbacks", async () => {
  const eas = JSON.parse(
    await readFile(new URL("../eas.json", import.meta.url), "utf8"),
  );
  const mappings = {
    development: {
      easEnvironment: "development",
      appEnvironment: "development",
    },
    preview: { easEnvironment: "development", appEnvironment: "development" },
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
  assert.match(appConfig, /validateSupabaseBuildEnvironment\(/);
  assert.match(appConfig, /process\.env\.EAS_BUILD_PROFILE/);

  const packageJson = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  for (const command of Object.values(packageJson.scripts)) {
    assert.doesNotMatch(command, /VEYRA_ENVIRONMENT=(?:local|testing)\b/);
  }
  assert.match(packageJson.scripts["start:development"], /VEYRA_ENVIRONMENT=development/);
  assert.match(packageJson.scripts["build:android:production"], /VEYRA_ENVIRONMENT=production/);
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
    "SUPABASE_DEVELOPMENT_URL",
    "SUPABASE_DEVELOPMENT_ANON_KEY",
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
  assert.match(readme, /Configure these\s+pairs in the Expo project's/);
  assert.match(readme, /app config rejects production selection/);
});

test("staff security gate preserves permission checks and production MFA", async () => {
  const gate = await readFile(
    new URL("../src/components/staff/StaffSecurityGate.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    gate,
    /isStaffMfaOptional\(supabaseEnvironment\)/,
  );
  const developmentPath =
    gate.split("if (isStaffMfaOptional(supabaseEnvironment))")[1]?.split(
      "supabaseClient.auth.mfa.listFactors()",
    )[0] ?? "";
  assert.match(developmentPath, /await getMyStaffAccess\(\)/);
  assert.match(developmentPath, /permissions\.includes\('dashboard\.view'\)/);
  assert.match(developmentPath, /setGateState\('ready'\)/);
  assert.match(gate, /supabaseClient\.auth\.getSession\(\)/);
  assert.match(gate, /supabaseClient\.auth\.mfa\.listFactors\(\)/);
  assert.match(gate, /getAuthenticatorAssuranceLevel\(\)/);
  assert.match(gate, /assurance\.currentLevel !== 'aal2'/);
});

test("local first-staff bootstrap remains disabled", async () => {
  const auth = await readFile(new URL("../src/auth/auth.ts", import.meta.url), "utf8");
  assert.match(auth, /localStaffSignupEnabled\s*=\s*false/);
  assert.match(auth, /if \(!localStaffSignupEnabled\)/);
});

test("mobile client does not read a service-role environment variable", async () => {
  const source = await readFile(
    new URL("../src/lib/supabaseClient.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /SERVICE_ROLE_KEY|service_role/i);
});
