// Finish signing in with a passkey. Every refusal reads the same, so it never
// tells whether an account or passkey exists.
export default defineEventHandler(async (event) => {
  const takeBack = await throttle(event, "passkey-sign-in", { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const site = await requirePasskeySite(event);
  const response = await readValid(event, authenticationResponse);
  const challenge = await takeChallenge(event, "sign_in");
  const passkey = await prisma.passkey.findUnique({ where: { credentialId: response.id }, include: { user: { select: { isActive: true, kind: true } } } });

  let ok = false;
  if (challenge && passkey?.user.isActive && passkey.user.kind === "human") {
    const counter = await verifyPasskeySignIn(site, challenge, response, passkey);
    if (counter !== null) {
      // Matches nothing if the passkey was removed or used elsewhere meanwhile.
      const used = await prisma.passkey.updateMany({ where: { id: passkey.id, counter: passkey.counter }, data: { counter, lastUsedAt: new Date() } });
      ok = used.count === 1;
    }
  }
  if (!passkey || !ok) {
    await recordActivity(event, { actor: passkey?.userId ?? null, action: "sign_in_failed", entityType: "user", entityId: passkey?.userId ?? null, metadata: { method: "passkey" } });
    throw createError({ statusCode: 401, statusMessage: "That passkey didn't work. Try again, or sign in another way." });
  }

  await takeBack();
  await startUserSession(event, passkey.userId, "passkey");
  await recordActivity(event, { actor: passkey.userId, action: "signed_in", entityType: "user", entityId: passkey.userId, metadata: { method: "passkey" } });
  return { ok: true };
});
