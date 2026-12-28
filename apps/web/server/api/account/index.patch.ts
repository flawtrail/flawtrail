import { z } from "zod";
import { CONTRASTS, DENSITIES, languageSchema, TEXT_SIZES } from "@flawtrail/core";
import { there } from "@flawtrail/db";

const body = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().max(120).optional(),
  phone: phoneSchema.optional(),
  /** The language Flawtrail is in for them. Null: that of the organisation. */
  locale: languageSchema.nullable().optional(),
  textSize: z.enum(TEXT_SIZES).optional(),
  density: z.enum(DENSITIES).optional(),
  contrast: z.enum(CONTRASTS).optional(),
});

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const b = await readValid(event, body);
  if (b.locale) checkAppLanguage(b.locale, there(await db.User.where({ id: me.id }).select("locale").first()).locale);
  there(await db.User.where({ id: me.id }).updateFirst(b));
  await recordActivity(event, { actor: me.id, action: "updated_profile", entityType: "user", entityId: me.id, metadata: { changed: Object.keys(b) } });
  return { ok: true };
});
