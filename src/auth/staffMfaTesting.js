const LOCAL_MFA_TESTING_ISSUERS = new Set([
  "http://127.0.0.1:54321/auth/v1",
  "http://localhost:54321/auth/v1",
  "http://[::1]:54321/auth/v1",
]);

const TESTING_MFA_TESTING_ISSUERS = new Set([
  "https://psciqgbthnidsdemkebc.supabase.co/auth/v1",
]);

export function isMfaTestingIssuer(accessToken, environment) {
  const allowedIssuers =
    environment === "local"
      ? LOCAL_MFA_TESTING_ISSUERS
      : environment === "testing"
        ? TESTING_MFA_TESTING_ISSUERS
        : null;
  if (!allowedIssuers || typeof accessToken !== "string") return false;

  const encodedClaims = accessToken.split(".")[1];
  if (!encodedClaims) return false;

  try {
    const base64 = encodedClaims
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(encodedClaims.length / 4) * 4, "=");
    const claims = JSON.parse(globalThis.atob(base64));
    return (
      typeof claims === "object" &&
      claims !== null &&
      "iss" in claims &&
      typeof claims.iss === "string" &&
      allowedIssuers.has(claims.iss)
    );
  } catch {
    return false;
  }
}
