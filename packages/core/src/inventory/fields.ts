import { z } from "zod";
import { fieldDefinitionInputSchema, validateFieldValues } from "../fields";
import { parseIp, parseNetwork } from "./address";
import { isNothing } from "./decide";
import { domainKey } from "./names";
import { instant, instantOf } from "./report";
import { SOURCE_KINDS, THING_TYPES, type SourceKind, type ThingType } from "./words";

// The fields of assets. The same definitions as those of engagements, findings and
// systems (../fields.ts), with more kinds of value. Forms, files, the API and plugins
// all go through readField.

export const ASSET_FIELD_TYPES = ["text", "longtext", "number", "date", "timestamp", "boolean", "url", "select", "multiselect", "person", "group", "system", "asset", "ip", "cidr", "domain"] as const;
export type AssetFieldType = (typeof ASSET_FIELD_TYPES)[number];
/** Those that can have several values. A multiselect always has. */
export const CAN_BE_MANY: readonly AssetFieldType[] = ["text", "url", "person", "group", "system", "asset", "ip", "cidr", "domain"];

export const fieldRulesSchema = z.object({
  min: z.number().optional(),
  max: z.number().optional(),
  maxLength: z.number().int().min(1).max(20_000).optional(),
  /** Begins with, ends with or has: no patterns, because a bad one can keep a server busy. */
  startsWith: z.string().max(100).optional(),
});

export const assetFieldInputSchema = fieldDefinitionInputSchema
  .extend({
    type: z.enum(ASSET_FIELD_TYPES).default("text"),
    options: z.array(z.string().trim().min(1).max(80)).max(200).default([]),
    appliesTo: z.array(z.enum(THING_TYPES)).default([]),
    multiple: z.boolean().default(false),
    preset: z.unknown().optional(),
    unit: z.string().trim().max(20).default(""),
    rules: fieldRulesSchema.default({}),
    shared: z.boolean().default(false),
    filterable: z.boolean().default(false),
    sources: z.array(z.enum(SOURCE_KINDS)).default([]),
  })
  .superRefine((f, ctx) => {
    if ((f.type === "select" || f.type === "multiselect") && !f.options.length) ctx.addIssue({ code: "custom", path: ["options"], message: "Add at least one choice" });
    if (new Set(f.options.map((o) => o.toLowerCase())).size !== f.options.length) ctx.addIssue({ code: "custom", path: ["options"], message: "Two choices are the same" });
    if (f.rules.min !== undefined && f.rules.max !== undefined && f.rules.min > f.rules.max) ctx.addIssue({ code: "custom", path: ["rules", "max"], message: "The largest value is below the smallest one" });
  });
export type AssetFieldInput = z.output<typeof assetFieldInputSchema>;
export type AssetField = AssetFieldInput & { id: string; builtIn: boolean; archivedAt: Date | string | null };

export const appliesTo = (f: Pick<AssetFieldInput, "appliesTo">, type: ThingType): boolean => !f.appliesTo.length || f.appliesTo.includes(type);
export const mayFill = (f: Pick<AssetFieldInput, "sources">, kind: SourceKind): boolean => kind === "manual" || !f.sources.length || f.sources.includes(kind);
export const isWho = (type: string): boolean => type === "person" || type === "group";

/** One of those a person or group field has. A name that nobody has matched stays a name. */
export type Who = { user: string } | { group: string } | { name: string };
export const whoKey = (w: Who): string => ("user" in w ? `user:${w.user}` : "group" in w ? `group:${w.group}` : `name:${w.name.toLowerCase()}`);

/** What finds the ids behind a name. The database's part of it is in packages/db/src/inventory. */
export interface Finder {
  who(name: string, type: "person" | "group"): string | null;
  system(name: string): string | null;
  asset(name: string): string | null;
}
export type FieldRead = { value: unknown; warning?: string } | { error: string };

/**
 * A value as it is kept, or what is wrong with it. Empty: { value: null }. `warning` is for one that is kept but
 * needs somebody: a name that isn't known here.
 */
export function readField(f: Pick<AssetFieldInput, "key" | "label" | "type" | "options" | "multiple" | "rules">, raw: unknown, find: Finder): FieldRead {
  if (isNothing(raw)) return { value: null };
  const many = f.type === "multiselect" || (f.multiple && CAN_BE_MANY.includes(f.type));
  const given = Array.isArray(raw) ? raw.filter((v) => !isNothing(v)) : [raw];
  if (!many && given.length > 1) return { error: `${f.label} takes one value` };
  const out: unknown[] = [];
  let warning: string | undefined;
  for (const one of given.slice(0, 100)) {
    const r = readOne(f, one, find);
    if ("error" in r) return r;
    warning ??= r.warning;
    if (!out.some((v) => JSON.stringify(v) === JSON.stringify(r.value))) out.push(r.value);
  }
  // People and groups are always a list: that is how they are kept (InventoryContact).
  return { value: many || isWho(f.type) ? out : (out[0] ?? null), ...(warning && { warning }) };
}

function readOne(f: Pick<AssetFieldInput, "key" | "label" | "type" | "options" | "rules">, raw: unknown, find: Finder): FieldRead {
  const text = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  const wrong = (what: string): FieldRead => ({ error: `${f.label} must be ${what}` });
  switch (f.type) {
    case "person":
    case "group": {
      const who = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
      if (typeof who?.user === "string" && find.who(who.user, "person") === who.user) return { value: { user: who.user } };
      if (typeof who?.group === "string" && find.who(who.group, "group") === who.group) return { value: { group: who.group } };
      const [name, kind] = typeof who?.person === "string" ? [who.person, "person" as const] : typeof who?.group === "string" ? [who.group, "group" as const] : typeof who?.name === "string" ? [who.name, null] : [text, null];
      if (!name.trim()) return wrong("a person or a group");
      // The kind of the field comes first. An owner can be a group too.
      for (const type of kind ? [kind] : f.type === "person" ? (["person", "group"] as const) : (["group"] as const)) {
        const id = find.who(name, type);
        if (id) return { value: type === "person" ? { user: id } : { group: id } };
      }
      return { value: { name: name.trim().slice(0, 200) }, warning: `Nobody here is called ${name.trim().slice(0, 200)}` };
    }
    case "system":
    case "asset": {
      const id = text ? find[f.type](text) : null;
      return id ? { value: id } : wrong(f.type === "system" ? "a system that exists for this customer" : "an asset that exists for this customer");
    }
    case "ip": {
      const ip = parseIp(text);
      return ip ? { value: ip.text } : wrong("an IP address");
    }
    case "cidr": {
      const n = parseNetwork(text);
      return n ? { value: n.text } : wrong("a network such as 10.42.0.0/16");
    }
    case "domain": {
      const d = domainKey(text);
      return d ? { value: d } : wrong("a domain name");
    }
    case "timestamp":
      return instant.safeParse(text).success ? { value: instantOf(text).toISOString() } : wrong("a date with a time");
    case "select":
    case "multiselect": {
      // "production" from a scanner is Production.
      const option = f.options.find((o) => o === text) ?? f.options.find((o) => o.toLowerCase() === text.toLowerCase());
      return option ? { value: option } : wrong(`one of ${f.options.join(", ")}`);
    }
    case "boolean":
      if (typeof raw === "boolean") return { value: raw };
      return /^(?:true|yes|1)$/i.test(text) ? { value: true } : /^(?:false|no|0)$/i.test(text) ? { value: false } : wrong("yes or no");
    case "longtext":
      return text.length > (f.rules.maxLength ?? 20_000) ? wrong(`at most ${f.rules.maxLength ?? 20_000} characters`) : { value: text };
    default: {
      if (typeof raw === "object") return wrong("a single value");
      const { values, errors } = validateFieldValues([{ ...f, type: f.type, required: false, help: "", order: 0 }], { [f.key]: f.type === "number" ? text.replace(",", ".") : text });
      if (errors.length) return { error: errors[0]! };
      const value = values[f.key];
      if (typeof value === "number") {
        if (f.rules.min !== undefined && value < f.rules.min) return wrong(`at least ${f.rules.min}`);
        if (f.rules.max !== undefined && value > f.rules.max) return wrong(`at most ${f.rules.max}`);
      } else if (typeof value === "string") {
        if (f.rules.maxLength && value.length > f.rules.maxLength) return wrong(`at most ${f.rules.maxLength} characters`);
        if (f.rules.startsWith && !value.startsWith(f.rules.startsWith)) return wrong(`something that begins with ${f.rules.startsWith}`);
      }
      return { value: value ?? null };
    }
  }
}

/** Whether what is filled in stays readable when a field becomes another kind. Every value is tried before anything changes. */
export function canBecome(from: AssetFieldType, to: AssetFieldType): boolean {
  if (from === to) return true;
  // Anything can be read as text, apart from what points at something.
  if (to === "text" || to === "longtext") return !["person", "group", "system", "asset", "multiselect"].includes(from);
  if (from === "text") return !isWho(to) && to !== "system" && to !== "asset";
  return (from === "select" && to === "multiselect") || (from === "date" && to === "timestamp");
}
