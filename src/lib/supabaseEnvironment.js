const PROJECT_REFS = {
  development: "psciqgbthnidsdemkebc",
  production: "moemphrlmafvmrmltrxd",
};

const ENVIRONMENT_VARIABLE_PREFIXES = {
  development: "SUPABASE_DEVELOPMENT",
  production: "SUPABASE_PRODUCTION",
};

const EAS_PROFILE_ENVIRONMENTS = {
  development: "development",
  preview: "development",
  production: "production",
};

export function validateSupabaseBuildEnvironment(
  environmentValue,
  buildProfile,
) {
  const expectedEnvironment = buildProfile
    ? EAS_PROFILE_ENVIRONMENTS[buildProfile]
    : undefined;
  if (
    buildProfile &&
    (!expectedEnvironment || environmentValue !== expectedEnvironment)
  ) {
    throw new Error(
      `EAS build profile "${buildProfile}" must use VEYRA_ENVIRONMENT="${expectedEnvironment ?? "a supported environment"}".`,
    );
  }
  if (environmentValue === "production" && buildProfile !== "production") {
    throw new Error(
      'VEYRA_ENVIRONMENT="production" is only allowed for the production EAS build profile.',
    );
  }
}

export function resolveSupabaseEnvironment(environmentValue, variables) {
  if (
    environmentValue !== "development" &&
    environmentValue !== "production"
  ) {
    throw new Error(
      "Set VEYRA_ENVIRONMENT explicitly to development or production.",
    );
  }

  const prefix = ENVIRONMENT_VARIABLE_PREFIXES[environmentValue];
  return validateSupabaseEnvironment(
    environmentValue,
    variables[`${prefix}_URL`],
    variables[`${prefix}_ANON_KEY`],
  );
}

export function validateSupabaseEnvironment(
  environmentValue,
  urlValue,
  anonKeyValue,
) {
  if (
    environmentValue !== "development" &&
    environmentValue !== "production"
  ) {
    throw new Error(
      "Supabase environment metadata is missing or invalid. Rebuild with an explicit VEYRA_ENVIRONMENT.",
    );
  }

  const prefix = ENVIRONMENT_VARIABLE_PREFIXES[environmentValue];
  if (typeof urlValue !== "string" || !urlValue.trim()) {
    throw new Error(
      `${prefix}_URL is required for the selected ${environmentValue} environment.`,
    );
  }
  if (typeof anonKeyValue !== "string" || !anonKeyValue.trim()) {
    throw new Error(
      `${prefix}_ANON_KEY is required for the selected ${environmentValue} environment.`,
    );
  }

  const url = validateUrl(environmentValue, urlValue.trim());
  const anonKey = validatePublicKey(anonKeyValue.trim(), prefix);

  return {
    environment: environmentValue,
    projectRef: PROJECT_REFS[environmentValue],
    url,
    anonKey,
  };
}

function validateUrl(environment, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`The configured ${environment} Supabase URL is invalid.`);
  }

  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      `The configured ${environment} Supabase URL must be a project API origin without credentials or extra paths.`,
    );
  }

  const projectRef = PROJECT_REFS[environment];
  if (
    url.protocol !== "https:" ||
    url.hostname.toLowerCase() !== `${projectRef}.supabase.co`
  ) {
    throw new Error(
      `The ${environment} Supabase URL must use the configured ${environment} project (${projectRef}).`,
    );
  }
  return url.origin;
}

function validatePublicKey(value, prefix) {
  if (value.startsWith("sb_secret_")) {
    throw new Error(
      `${prefix}_ANON_KEY must be a public anon/publishable key; secret keys are forbidden in the mobile app.`,
    );
  }

  if (value.startsWith("sb_publishable_")) {
    if (!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(value)) {
      throw new Error(
        `${prefix}_ANON_KEY must be a valid Supabase publishable key.`,
      );
    }
    return value;
  }

  const parts = value.split(".");
  if (
    parts.length !== 3 ||
    parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))
  ) {
    throw new Error(
      `${prefix}_ANON_KEY must be a Supabase anon JWT or publishable key.`,
    );
  }

  let header;
  let claims;
  try {
    header = JSON.parse(decodeBase64Url(parts[0]));
    claims = JSON.parse(decodeBase64Url(parts[1]));
    decodeBase64Url(parts[2]);
  } catch {
    throw new Error(
      `${prefix}_ANON_KEY is not a valid public Supabase key.`,
    );
  }

  if (
    typeof header !== "object" ||
    header === null ||
    !("alg" in header) ||
    typeof header.alg !== "string" ||
    typeof claims !== "object" ||
    claims === null ||
    !("role" in claims) ||
    claims.role !== "anon"
  ) {
    throw new Error(
      `${prefix}_ANON_KEY must have the anon role. Service-role credentials are forbidden in the mobile app.`,
    );
  }
  return value;
}

function decodeBase64Url(value) {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    throw new Error("Invalid base64url.");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  let buffer = 0;
  let bitCount = 0;
  let decoded = "";

  for (const character of normalized) {
    if (character === "=") break;
    const digit = alphabet.indexOf(character);
    if (digit < 0) throw new Error("Invalid base64url.");
    buffer = (buffer << 6) | digit;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      decoded += String.fromCharCode((buffer >> bitCount) & 0xff);
    }
  }
  return decoded;
}
