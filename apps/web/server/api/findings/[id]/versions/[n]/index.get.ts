export default defineEventHandler(async (event) => {
  const id = param(event);
  const n = Number(param(event, "n"));
  const a = await requireFinding(event, id);
  if (a.view !== "full") notFound("That finding");
  const v = await db.FindingVersion.first({ findingId: id, number: n });
  if (!v) notFound("That version");
  return { number: v.number, kind: v.kind, date: v.createdAt.toISOString(), snapshot: v.snapshot };
});
