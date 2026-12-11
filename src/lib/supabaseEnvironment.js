const PROJECT_REFS = {
  testing: "psciqgbthnidsdemkebc",
  production: "moemphrlmafvmrmltrxd",
};

const ENVIRONMENT_VARIABLE_PREFIXES = {
  local: "SUPABASE_LOCAL",
  testing: "SUPABASE_TESTING",
  production: "SUPABASE_PRODUCTION",
};

export function resolveSupabaseEnvironment(environmentValue, variables) {
  if (
    environmentValue !== "local" &&
    environmentValue !== "testing" &&
    environmentValue !== "production"
  ) {
    throw new Error(
      "Set VEYRA_ENVIRONMENT explicitly to local, testing, or production.",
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
    environmentValue !== "local" &&
    environmentValue !== "testing" &&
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
    projectRef:
      environmentValue === "local" ? null : PROJECT_REFS[environmentValue],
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

  if (environment === "local") {
    if (url.protocol !== "http:" || !isPrivateLocalHost(url.hostname)) {
      throw new Error(
        "Local Supabase must use an HTTP loopback or private-network URL. Hosted URLs are not allowed in the local environment.",
      );
    }
    return url.origin;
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

function isPrivateLocalHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    isPrivateIPv4(host) ||
    isPrivateIPv6(host)
  );
}

function isPrivateIPv4(host) {
  const octets = parseIPv4(host);
  if (!octets) return false;

  const [first, second] = octets;
  return (
    first === 10 ||
    first === 127 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  );
}

function parseIPv4(address) {
  const parts = address.split(".");
  if (
    parts.length !== 4 ||
    parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)
  ) {
    return null;
  }
  return parts.map(Number);
}

function isPrivateIPv6(host) {
  const groups = parseIPv6(host);
  if (!groups) return false;

  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) {
    return true;
  }

  const firstGroup = groups[0];
  if (
    (firstGroup >= 0xfc00 && firstGroup <= 0xfdff) ||
    (firstGroup >= 0xfe80 && firstGroup <= 0xfebf)
  ) {
    return true;
  }

  const isIPv4Mapped =
    groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (!isIPv4Mapped) return false;

  const mappedIPv4 = [
    groups[6] >> 8,
    groups[6] & 0xff,
    groups[7] >> 8,
    groups[7] & 0xff,
  ];
  return isPrivateIPv4(mappedIPv4.join("."));
}

function parseIPv6(address) {
  if (address.includes("%") || address.includes(":::")) return null;

  let normalized = address;
  const ipv4Suffix = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(normalized);
  if (ipv4Suffix) {
    const octets = parseIPv4(ipv4Suffix[1]);
    if (!octets) return null;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    normalized =
      normalized.slice(0, -ipv4Suffix[1].length) + `${high}:${low}`;
  }

  const compression = normalized.indexOf("::");
  if (
    compression !== -1 &&
    normalized.indexOf("::", compression + 2) !== -1
  ) {
    return null;
  }

  let groups;
  if (compression === -1) {
    groups = normalized.split(":");
    if (groups.length !== 8) return null;
  } else {
    const left = normalized.slice(0, compression).split(":").filter(Boolean);
    const right = normalized.slice(compression + 2).split(":").filter(Boolean);
    const zeroCount = 8 - left.length - right.length;
    if (zeroCount < 1) return null;
    groups = [...left, ...Array(zeroCount).fill("0"), ...right];
  }

  if (groups.length !== 8 || groups.some((group) => !/^[\da-f]{1,4}$/.test(group))) {
    return null;
  }
  return groups.map((group) => Number.parseInt(group, 16));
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
