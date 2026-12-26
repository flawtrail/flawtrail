// An app introduces itself (RFC 7591). Anybody can, so nothing is stored: the
// client_id is what it said, signed. It gives no access to anything.
export default defineEventHandler((event) =>
  answerProgram(event, async () => {
    await throttle(event, "oauth-register", { limit: 60, windowMs: 10 * 60_000, lockMs: 60_000 });
    requireOrigin();
    const metadata = await readBody<{ redirect_uris?: string[] } | undefined>(event).catch(() => undefined);
    const client = registerClient(metadata);
    setResponseStatus(event, 201);
    return {
      client_id: client.id,
      client_name: client.name,
      redirect_uris: metadata!.redirect_uris!.filter((u) => !opensAnApp(u)),
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }),
);
