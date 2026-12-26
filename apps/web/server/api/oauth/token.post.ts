// An app trades its code for tokens, and later its refresh token for new ones.
export default defineEventHandler((event) =>
  answerProgram(event, async () => {
    await throttle(event, "oauth-token", { limit: 300, windowMs: 10 * 60_000, lockMs: 60_000 });
    const origin = requireOrigin();
    const { client, field } = await readProgramForm(event);
    const resource = field("resource");
    if (resource && URL.parse(resource)?.href !== origin + MCP_PATH) throw new OAuthError("invalid_target", `Tokens from here are only for ${origin}${MCP_PATH}.`);
    if (field("grant_type") === "authorization_code") return redeemCode(event, client.id, field("code"), field("code_verifier"), field("redirect_uri"));
    if (field("grant_type") === "refresh_token") return refreshTokens(event, client.id, field("refresh_token"));
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  }),
);
