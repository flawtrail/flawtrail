import { z } from "zod";
import { count, isTaken } from "@flawtrail/db";

const body = z.object({ name: z.string().trim().max(60).default(""), response: registrationResponse });

// Finish adding a passkey. The challenge proves this browser confirmed the
// person's identity (options.post.ts) within the last five minutes.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await throttleKey(`passkey-save:${me.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const site = await requirePasskeySite(event);
  const b = await readValid(event, body);
  const challenge = await takeChallenge(event, "register", me.id);
  const passkey = challenge && (await verifyNewPasskey(site, challenge, b.response));
  if (!passkey) throw sayError(400, "passkeys.notAdded");

  const name = b.name || describeAgent(userAgent(event));
  const { id } = await withPasskeysLocked(me.id, async (tx) => {
    if ((await count(tx.Passkey.where({ userId: me.id }))) >= PASSKEYS_MAX) throw sayError(409, "passkeys.tooMany", { max: PASSKEYS_MAX });
    return tx.Passkey.select("id").create({ ...passkey, counter: BigInt(passkey.counter), userId: me.id, name });
  }).catch((e) => {
    if (isTaken(e)) throw sayError(409, "passkeys.addedAlready");
    throw e;
  });
  await recordActivity(event, { actor: me.id, action: "added_passkey", entityType: "passkey", entityId: id, metadata: { name, synced: passkey.synced } });
  return { id };
});
