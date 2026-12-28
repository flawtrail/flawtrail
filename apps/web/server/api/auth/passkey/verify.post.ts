import { always } from "@flawtrail/db";

// Finish signing in with a passkey. Every refusal reads the same, so it never
// tells whether an account or passkey exists.
export default defineEventHandler(async (event) => {
  const takeBack = await throttle(event, "passkey-sign-in", { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const site = await requirePasskeySite(event);
  const response = await readValid(event, authenticationResponse);
  const challenge = await takeChallenge(event, "sign_in");
  const passkey = await db.Passkey.where({ credentialId: response.id }).include("user", (u) => always(u.select("isActive", "kind"))).first();

  let ok = false;
  if (challenge && passkey?.user.isActive && passkey.user.kind === "human") {
    const counter = await verifyPasskeySignIn(site, challenge, response, passkey);
    if (counter !== null) {
      // Matches nothing if the passkey was removed or used elsewhere meanwhile.
      const used = await db.Passkey.where({ id: passkey.id, counter: passkey.counter }).updateAndCount({ counter: BigInt(counter), lastUsedAt: new Date() });
      ok = used === 1;
    }
  }
  if (!passkey || !ok) {
    await recordActivity(event, { actor: passkey?.userId ?? null, action: "sign_in_failed", entityType: "user", entityId: passkey?.userId ?? null, metadata: { method: "passkey" } });
    throw sayError(401, "passkeys.failed");
  }

  await takeBack();
  await startUserSession(event, passkey.userId, "passkey");
  await recordActivity(event, { actor: passkey.userId, action: "signed_in", entityType: "user", entityId: passkey.userId, metadata: { method: "passkey" } });
  return { ok: true };
});
