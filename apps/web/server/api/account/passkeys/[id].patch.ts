import { z } from "zod";

const body = z.object({ name: z.string().trim().min(1).max(60) });

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await throttleKey(`passkey-edit:${me.id}`, { limit: 60, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const id = param(event);
  const { name } = await readValid(event, body);
  const r = await prisma.passkey.updateMany({ where: { id, userId: me.id }, data: { name } });
  if (!r.count) throw sayError(404, "missing.passkey");
  await recordActivity(event, { actor: me.id, action: "updated_profile", entityType: "passkey", entityId: id, metadata: { name, changed: ["passkey name"] } });
  return { ok: true };
});
