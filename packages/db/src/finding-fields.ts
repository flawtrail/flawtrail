import { askedFieldsSchema, findingFields, type AskedField, type FieldDefinitionInput, type FindingField } from "@flawtrail/core";
import type { Prisma, PrismaClient } from "./generated/client";

// What can be filled in on a finding. The organisation decides on its own
// fields, and the theme of the engagement's report can ask for more.

type Db = PrismaClient | Prisma.TransactionClient;

export interface ThemeAsking {
  id: string;
  name: string;
  isDefault: boolean;
  fields: AskedField[];
}

/** What published themes ask for, taken out of them by the database: with its code, a theme can be large. */
export async function themesAsking(db: Db): Promise<ThemeAsking[]> {
  const rows = await db.$queryRaw<(Omit<ThemeAsking, "fields"> & { fields: unknown })[]>`
    SELECT t.id, t.name, t."isDefault" AND NOT t.archived AS "isDefault", COALESCE(v.tokens, t.draft) -> 'findingFields' AS fields
    FROM "Theme" t LEFT JOIN "ThemeVersion" v ON v.id = t."latestVersionId"
    ORDER BY t.name`;
  return rows.map((r) => ({ ...r, fields: askedFieldsSchema.safeParse(r.fields).data ?? [] }));
}

/** The fields of the findings in an engagement with this report theme, which without one is the default theme. */
export async function findingFieldsFor(db: Db, themeId: string | null): Promise<{ fields: FindingField[]; theme: string }> {
  const [own, themes] = await Promise.all([db.fieldDefinition.findMany({ where: { entity: "finding" }, orderBy: [{ order: "asc" }, { label: "asc" }] }), themesAsking(db)]);
  const theme = themes.find((t) => t.id === themeId) ?? themes.find((t) => t.isDefault);
  const defs = own.map(({ key, label, type, options, required, help, order }) => ({ key, label, type, options, required, help, order }) as FieldDefinitionInput);
  return { fields: findingFields(defs, theme?.fields ?? []), theme: theme?.name ?? "" };
}
