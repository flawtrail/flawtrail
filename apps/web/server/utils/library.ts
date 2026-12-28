import { BUILTIN_COMPONENT_NAMES, customComponentInputSchema, fieldDefinitionInputSchema, type DocNode } from "@flawtrail/core";
import { normalizeDocument } from "@flawtrail/editor/collab";
import { compileCustomTemplate, sanitizeComponentCss } from "@flawtrail/renderer/custom";
import { z } from "zod";
import type { H3Event } from "h3";
import { always, everything, sql } from "@flawtrail/db";

/**
 * Where each component is used: report sections, delivered report versions,
 * finding narratives and finding templates (the stored JSON in jsonb text form).
 */
export async function componentUsage(names: string[]): Promise<Record<string, number>> {
  if (!names.length) return {};
  const rows = await db.rows(sql`
    WITH c AS (SELECT name, ('%"name": "' || name || '"%') AS pat FROM unnest(${names}::text[]) AS t(name))
    SELECT c.name,
      (SELECT COUNT(*) FROM "ReportSection" s WHERE s.content::text LIKE c.pat)
      + (SELECT COUNT(*) FROM "ReportVersion" v WHERE v.content::text LIKE c.pat)
      + (SELECT COUNT(*) FROM "Finding" f WHERE concat_ws(' ', f.description::text, f.impact::text, f.steps::text, f.recommendation::text) LIKE c.pat)
      + (SELECT COUNT(*) FROM "FindingTemplate" t WHERE concat_ws(' ', t.description::text, t.impact::text, t.steps::text, t.recommendation::text) LIKE c.pat)
      AS n
    FROM c`, { name: "text", n: "bigint" });
  return Object.fromEntries(rows.map((r) => [r.name, Number(r.n)]));
}

/** Names of the installed plugins these components come from. What a removed plugin left behind is the organisation's own. */
export async function pluginNames(rows: { pluginId: string | null }[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((r) => r.pluginId ?? []))];
  const plugins = ids.length ? await db.Plugin.where((p) => p.id.in(ids)).select("id").include("account", (u) => always(u.select("name"))).all() : [];
  return new Map(plugins.map((p) => [p.id, p.account.name]));
}

/** Components, snippets and templates are read by everyone who writes findings or keeps the library. */
export async function requireLibraryRead(event: H3Event) {
  const user = await requireUser(event);
  if (!(["findings.write", "library.manage", "components.manage", "themes.manage"] as const).some((p) => can(user, p))) {
    throw createError({ statusCode: 403, statusMessage: "Your role doesn't allow this. Ask an administrator." });
  }
  return user;
}

/** Validate a custom component and check that its template compiles. */
export async function validComponent(input: unknown, selfId: string | null) {
  const r = customComponentInputSchema.safeParse(input);
  if (!r.success) {
    const i = r.error.issues[0];
    throw createError({ statusCode: 400, statusMessage: i ? `${i.path.join(".") || "Component"}: ${i.message}` : "That component isn't valid." });
  }
  const c = r.data;
  if ((BUILTIN_COMPONENT_NAMES as readonly string[]).includes(c.name)) throw createError({ statusCode: 409, statusMessage: `"${c.name}" is a built-in component. Choose another name.` });
  const clash = await db.ComponentDefinition.first({ name: c.name });
  if (clash && clash.id !== selfId) throw createError({ statusCode: 409, statusMessage: `A component called "${c.name}" already exists.` });
  const others = await db.ComponentDefinition.where(selfId ? (c) => c.id.neq(selfId) : everything).select("name").all();
  const compiled = compileCustomTemplate(c.template, { componentNames: [...BUILTIN_COMPONENT_NAMES, ...others.map((o) => o.name)] });
  if (!compiled.ok) {
    const e = compiled.errors[0]!;
    throw createError({ statusCode: 400, statusMessage: `Template, line ${e.line}: ${e.message}`, data: { errors: compiled.errors } });
  }
  const keys = new Set<string>();
  for (const a of c.args) {
    if (keys.has(a.key)) throw createError({ statusCode: 400, statusMessage: `Two properties are called "${a.key}".` });
    keys.add(a.key);
  }
  return { ...c, css: sanitizeComponentCss(c.css) };
}

export const FIELD_ENTITIES = ["engagement", "finding", "system"] as const;
export type FieldEntity = (typeof FIELD_ENTITIES)[number];
const fieldEntitySchema = z.enum(FIELD_ENTITIES);

export function validField(input: unknown) {
  const r = fieldDefinitionInputSchema.safeParse(input);
  if (!r.success) {
    const i = r.error.issues[0];
    throw createError({ statusCode: 400, statusMessage: i ? `${i.path.join(".") || "Field"}: ${i.message}` : "That field isn't valid." });
  }
  const e = fieldEntitySchema.safeParse((input as { entity?: unknown } | null)?.entity ?? "engagement");
  if (!e.success) throw createError({ statusCode: 400, statusMessage: "entity: Choose engagement, finding or system." });
  return { ...r.data, entity: e.data };
}

/** A ProseMirror document as stored: only what the editor itself could have made. */
export const docContentSchema = z
  .object({ type: z.literal("doc"), content: z.array(z.record(z.string(), z.unknown())).max(5000) })
  .refine((d) => JSON.stringify(d).length < 4 * 1024 * 1024, "That content is too large.")
  .transform((d, ctx) => {
    try {
      return normalizeDocument(d);
    } catch {
      ctx.addIssue({ code: "custom", message: "The editor can't open that text." });
      return z.NEVER;
    }
  });

export function asDoc(v: unknown): DocNode {
  return v as DocNode;
}
