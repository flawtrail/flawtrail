import { IMPORT_TOOL_META, type ImportTool } from "@flawtrail/core/imports";

// Scanner imports into an engagement, newest first (the testing team only).
export default defineEventHandler(async (event) => {
  const id = param(event);
  await requireEngagement(event, id, "full");
  const batches = await prisma.importBatch.findMany({ where: { engagementId: id }, orderBy: { createdAt: "desc" }, take: 100 });
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(batches.map((b) => b.createdById).filter((x): x is string => !!x))] } }, select: { id: true, name: true, kind: true } });
  const byId = new Map(people.map((p) => [p.id, p]));
  return batches.map((b) => ({
    id: b.id,
    tool: b.tool,
    toolLabel: b.toolLabel || (IMPORT_TOOL_META[b.tool as ImportTool]?.label ?? b.tool),
    fileName: b.fileName,
    stats: b.stats,
    createdAt: b.createdAt.toISOString(),
    createdBy: b.createdById ? (byId.get(b.createdById) ?? null) : null,
  }));
});
