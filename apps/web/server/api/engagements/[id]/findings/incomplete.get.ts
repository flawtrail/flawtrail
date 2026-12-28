import { emptyFields, findingRef } from "@flawtrail/core";
import { findingFieldsFor, and } from "@flawtrail/db";

// Findings that go into the next report without something they should have: a
// theme that asks for more can be chosen after they passed QA.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  const { fields } = await findingFieldsFor(db, a.engagement);
  const rows = fields.some((f) => f.required) ? await db.Finding.where((f) => and(f.engagementId.eq(id), f.state.eq("ready"), f.number.isNotNull())).orderBy((f) => f.number.asc()).select("id", "number", "fields").all() : [];
  return { items: rows.map((f) => ({ id: f.id, ref: findingRef(f.number!), labels: emptyFields(fields, f.fields).map((d) => d.label) })).filter((f) => f.labels.length) };
});
