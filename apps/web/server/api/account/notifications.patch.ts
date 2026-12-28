import { EMAIL_KIND_KEYS } from "@flawtrail/core";
import { z } from "zod";
import { sql } from "@flawtrail/db";

const body = z.object({ kind: z.enum(EMAIL_KIND_KEYS), on: z.boolean() });

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const { kind, on } = await readValid(event, body);
  // In one step, so two switches flipped at once don't undo each other.
  if (on) await db.run(sql`UPDATE "User" SET "emailOff" = array_remove("emailOff", ${kind}) WHERE id = ${me.id}`);
  else await db.run(sql`UPDATE "User" SET "emailOff" = array_append("emailOff", ${kind}) WHERE id = ${me.id} AND NOT (${kind} = ANY("emailOff"))`);
  await recordActivity(event, { actor: me.id, action: "updated_profile", entityType: "user", entityId: me.id, metadata: { changed: ["emailOff"] } });
  return { ok: true };
});
