import { z } from "zod";
import { CONTRASTS, DENSITIES, TEXT_SIZES } from "@flawtrail/core";

const body = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().max(120).optional(),
  phone: phoneSchema.optional(),
  textSize: z.enum(TEXT_SIZES).optional(),
  density: z.enum(DENSITIES).optional(),
  contrast: z.enum(CONTRASTS).optional(),
});

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const b = await readValid(event, body);
  await prisma.user.update({ where: { id: me.id }, data: b });
  await recordActivity(event, { actor: me.id, action: "updated_profile", entityType: "user", entityId: me.id, metadata: { changed: Object.keys(b) } });
  return { ok: true };
});
