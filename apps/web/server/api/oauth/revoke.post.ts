// An app signs out (RFC 7009). Either of its tokens ends the whole connection.
export default defineEventHandler((event) =>
  answerProgram(event, async () => {
    await throttle(event, "oauth-token", { limit: 300, windowMs: 10 * 60_000, lockMs: 60_000 });
    requireOrigin();
    const { client, field } = await readProgramForm(event);
    await revokeToken(event, client.id, field("token"));
    return {};
  }),
);
