import { z } from "zod";

const body = z.object({ password: z.string().max(500).default("") });

// Ten new recovery codes. The old ones stop working.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const { password } = await readValid(event, body);
  await confirmIdentity(event, me, password);
  const recoveryCodes = await prisma.$transaction(async (tx) => {
    // Locked, so turning it off at the same moment can't leave codes behind.
    const [on] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${me.id} AND "totpSince" IS NOT NULL FOR UPDATE`;
    if (!on) throw createError({ statusCode: 409, statusMessage: "Turn on your second step first." });
    return replaceRecoveryCodes(tx, me.id);
  });
  await recordActivity(event, { actor: me.id, action: "made_recovery_codes", entityType: "user", entityId: me.id });
  return { recoveryCodes };
});
