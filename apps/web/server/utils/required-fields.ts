import { emptyFields, validateFieldValues, type FieldDefinitionInput } from "@flawtrail/core";
import type { FieldEntity } from "./library";

/** The organisation's own fields. A finding can have more: findingFieldsFor in @flawtrail/db. */
export async function ownFieldsOf(entity: FieldEntity) {
  return (await prisma.fieldDefinition.findMany({ where: { entity }, orderBy: { order: "asc" } })) as unknown as FieldDefinitionInput[];
}

/** `sent` over what a record had, each checked against what its field is for. What didn't change stays, also when the field changed since. */
export function mergeFields(defs: FieldDefinitionInput[], had: unknown, sent: Record<string, unknown>): Record<string, unknown> {
  const before = (had ?? {}) as Record<string, unknown>;
  const changed = Object.fromEntries(Object.entries(sent).filter(([k, v]) => v !== before[k]));
  const { values, errors } = validateFieldValues(defs, changed);
  if (errors.length) throw createError({ statusCode: 400, statusMessage: errors.join(". ").slice(0, 200) });
  // Emptied: kept as empty, not left as it was.
  const emptied = defs.filter((d) => changed[d.key] === null || changed[d.key] === "").map((d) => [d.key, null]);
  return { ...before, ...values, ...Object.fromEntries(emptied) };
}

/** Refuse to go on while required fields of an engagement, finding or system are empty. */
export function assertRequiredFields(defs: FieldDefinitionInput[], record: { fields: unknown }, what: string) {
  const missing = emptyFields(defs, record.fields);
  if (missing.length) {
    throw createError({ statusCode: 409, statusMessage: `Fill in ${missing.map((f) => f.label).join(", ")} before ${what}.`, data: { missing: missing.map((f) => f.key) } });
  }
}
