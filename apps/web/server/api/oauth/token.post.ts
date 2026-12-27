// An app trades its code for tokens, and later its refresh token for new ones.
export default defineEventHandler((event) =>
  answerProgram(event, async () => {
    await throttle(event, "oauth-token", { limit: 300, windowMs: 10 * 60_000, lockMs: 60_000 });
    const origin = requireOrigin();
    const { client, field } = await readProgramForm(event);
    const resource = askedResource(field("resource"), origin);
    // A scope asked for here changes nothing. What the person gave holds, and the answer says what that is.
    if (field("grant_type") === "authorization_code") return redeemCode(event, client.id, resource, field("code"), field("code_verifier"), field("redirect_uri"));
    if (field("grant_type") === "refresh_token") return refreshTokens(event, client.id, resource, field("refresh_token"));
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  }),
);
