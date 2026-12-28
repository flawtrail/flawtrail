import { NOTE_MAX } from "@flawtrail/core";
import { z } from "zod";

// The note on somebody's home page. It is theirs alone: nothing else reads it.
const body = z.object({ note: z.string().max(NOTE_MAX) });

export default defineEventHandler(async (event) => {
  const { id: userId } = await requireUser(event);
  const { note } = await readValid(event, body);
  await db.Dashboard.upsert({ create: { userId, note }, update: { note }, conflictOn: ["userId"] });
  return { ok: true };
});
