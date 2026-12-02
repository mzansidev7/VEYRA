export const PAYSTACK_API_BASE = "https://api.paystack.co";

export function isPaystackTestConfigured(
  mode: string | undefined,
  secretKey: string | undefined,
): secretKey is string {
  return mode === "test" && Boolean(secretKey?.startsWith("sk_test_"));
}

export async function verifyPaystackSignature(
  secretKey: string,
  rawBody: ArrayBuffer,
  signature: string | null,
): Promise<boolean> {
  if (!signature || !/^[0-9a-f]{128}$/i.test(signature)) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secretKey),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["verify"],
  );
  const signatureBytes = new Uint8Array(
    signature.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)),
  );
  return crypto.subtle.verify("HMAC", key, signatureBytes, rawBody);
}

export async function paystackRequest(
  secretKey: string,
  path: string,
  init: RequestInit,
): Promise<{ response: Response; body: Record<string, unknown> | null }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let response: Response;
  try {
    response = await fetch(`${PAYSTACK_API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
        ...init.headers,
      },
    });
  } finally {
    clearTimeout(timeout);
  }

  let body: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await response.json();
    if (isRecord(parsed)) body = parsed;
  } catch {
    body = null;
  }
  return { response, body };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
