import { emptyFields, findingRef } from "@flawtrail/core";
import { findingFieldsFor } from "@flawtrail/db";

// Findings that go into the next report without something they should have: a
// theme that asks for more can be chosen after they passed QA.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  const { fields } = await findingFieldsFor(prisma, a.engagement.themeId);
  const rows = fields.some((f) => f.required) ? await prisma.finding.findMany({ where: { engagementId: id, state: "ready", number: { not: null } }, orderBy: { number: "asc" }, select: { id: true, number: true, fields: true } }) : [];
  return { items: rows.map((f) => ({ id: f.id, ref: findingRef(f.number!), labels: emptyFields(fields, f.fields).map((d) => d.label) })).filter((f) => f.labels.length) };
});
