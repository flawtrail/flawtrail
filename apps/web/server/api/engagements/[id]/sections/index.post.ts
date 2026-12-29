import { sectionRoleSchema } from "@flawtrail/core";
import { z } from "zod";

const body = z.object({ title: z.string().trim().min(1).max(200), role: sectionRoleSchema.default(""), after: z.string().max(64).nullable().optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const b = await readValid(event, body);
  const s = await db.transaction((tx) => insertSection(tx, id, b, (all) => (b.after ? all.findIndex((x) => x.id === b.after) + 1 : all.length)));
  await recordActivity(event, { actor: a.user, action: "edited_report", entityType: "engagement", entityId: id, engagementId: id, metadata: { added: b.title } });
  return { id: s.id };
});
