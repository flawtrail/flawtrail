import { z } from "zod";
import { Prisma } from "@flawtrail/db";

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
  if (!passkey) throw createError({ statusCode: 400, statusMessage: "That passkey couldn't be added. Start again." });

  const name = b.name || describeAgent(userAgent(event));
  const { id } = await withPasskeysLocked(me.id, async (tx) => {
    if ((await tx.passkey.count({ where: { userId: me.id } })) >= PASSKEYS_MAX) throw createError({ statusCode: 409, statusMessage: `You can have ${PASSKEYS_MAX} passkeys. Remove one first.` });
    return tx.passkey.create({ data: { ...passkey, userId: me.id, name }, select: { id: true } });
  }).catch((e) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw createError({ statusCode: 409, statusMessage: "That passkey was already added." });
    throw e;
  });
  await recordActivity(event, { actor: me.id, action: "added_passkey", entityType: "passkey", entityId: id, metadata: { name, synced: passkey.synced } });
  return { id };
});
