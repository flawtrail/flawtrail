import { z } from "zod";
import { there } from "@flawtrail/db";

const body = z.object({ title: z.string().trim().min(1).max(200) });

export default defineEventHandler(async (event) => {
  const { section: s, user } = await requireSection(event, "write");
  const b = await readValid(event, body);
  there(await db.ReportSection.where({ id: s.id }).updateFirst({ title: b.title }));
  await recordActivity(event, { actor: user, action: "edited_report", entityType: "engagement", entityId: s.engagementId, engagementId: s.engagementId, metadata: { renamed: { from: s.title, to: b.title } } });
  return { ok: true };
});
