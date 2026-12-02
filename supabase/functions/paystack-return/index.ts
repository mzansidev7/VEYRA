const REFERENCE_PATTERN = /^veyra_[0-9a-f]{32}$/i;

Deno.serve((request: Request) => {
  if (request.method !== "GET") {
    return new Response("Method not allowed.", { status: 405 });
  }

  const url = new URL(request.url);
  const reference = url.searchParams.get("reference") ??
    url.searchParams.get("trxref");
  const callbackUrl = new URL("veyra://subscription-return");
  if (reference && REFERENCE_PATTERN.test(reference)) {
    callbackUrl.searchParams.set("reference", reference);
  }
  const destination = callbackUrl.toString();

  return new Response(null, {
    status: 302,
    headers: {
      Location: destination,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
});
