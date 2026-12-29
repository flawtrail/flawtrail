import { sectionRoleSchema } from "@flawtrail/core";
import { z } from "zod";
import { there } from "@flawtrail/db";

const body = z.object({ title: z.string().trim().min(1).max(200), role: sectionRoleSchema }).partial();

export default defineEventHandler(async (event) => {
  const { section: s, user } = await requireSection(event, "write");
  const b = await readValid(event, body);
  const { title, role } = { title: s.title, role: s.role, ...b };
  if (title === s.title && role === s.role) return { ok: true };
  there(await db.ReportSection.where({ id: s.id }).updateFirst(b));
  const metadata = { ...(title !== s.title ? { renamed: { from: s.title, to: title } } : { section: title }), ...(role !== s.role && { role: { from: s.role, to: role } }) };
  await recordActivity(event, { actor: user, action: "edited_report", entityType: "engagement", entityId: s.engagementId, engagementId: s.engagementId, metadata });
  return { ok: true };
});
