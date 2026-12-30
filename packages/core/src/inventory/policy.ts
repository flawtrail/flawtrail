import { z } from "zod";
import { canonical } from "./clean";
import { ASSET_TYPES, ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, THING_TYPES, type AssetType, type SourceKind, type ThingType } from "./words";

// How the inventory works, as an administrator set it: for everybody, and what is
// different for one customer. And what each source may do.

/** auto: it counts at once. review: somebody decides. never: it is left out. */
export const MODES = ["auto", "review", "never"] as const;
export type Mode = (typeof MODES)[number];

const months = z.number().int().min(0).max(240);
const COLUMNS = ["hostname", "exposure", "owner", "tags", "lastSeen", "environment", "system", "provider", "region", "asn", "country", "os", "ports", "screenshot", "firstSeen"] as const;
export const LIST_COLUMNS = COLUMNS;
/** A column that comes with Flawtrail, or field:<key>. */
const column = z.string().max(60).refine((c) => (COLUMNS as readonly string[]).includes(c) || /^field:[a-z][a-z0-9_]{0,40}$/.test(c));

const typeSchema = z.object({
  shown: z.boolean().default(true),
  columns: z.array(column).max(12).default(["hostname", "exposure", "owner", "tags", "lastSeen"]),
  /** The order of the facts at the top of its page: built-in ones and fields. Those that aren't named come last. */
  details: z.array(z.string().max(60)).max(60).default([]),
  /** Not seen for so many days: it is marked as old. 0: never. */
  staleDays: z.number().int().min(0).max(3650).default(30),
  /** Not seen for so many days: it goes to the archive by itself. 0: never. */
  archiveDays: z.number().int().min(0).max(3650).default(0),
});

/** What a finding can say about an asset without anybody reading its text. "software": which port, product and version. */
export const FINDING_GIVES = ["hostname", "software", "system", "tags"] as const;
/** What an engagement can say, besides the fields of assets: what somebody corrected in its scope. */
export const ENGAGEMENT_GIVES = ["hostname", "system", ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, "tags"] as const;

/** What findings, or engagements, may give to the inventory. */
export const givesSchema = z.object({
  mode: z.enum(["off", "review", "auto"]).default("off"),
  /** Empty: every one of them. "own" for the organisation's own. */
  customers: z.array(z.string().max(64)).max(1000).default([]),
  fields: z.array(z.string().max(60)).max(100).default(["hostname", "software", "system"]),
  types: z.array(z.enum(ASSET_TYPES)).default(["ip", "host", "domain", "application"]),
  /** Findings: from which states on. */
  states: z.array(z.enum(["ready", "released"])).default(["ready", "released"]),
  /** Whether it may suggest an asset that isn't there yet. */
  creates: z.boolean().default(false),
});
export type Gives = z.output<typeof givesSchema>;
const engagementsGiveSchema = givesSchema.extend({ fields: givesSchema.shape.fields.unwrap().default(["system", ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, "tags"]) });

export const policySchema = z.object({
  types: z.partialRecord(z.enum(THING_TYPES), typeSchema).default({}),
  history: z
    .object({
      /** The last so many changes of each asset | those of the last so many months | all of them */
      keep: z.enum(["changes", "months", "all"]).default("changes"),
      changes: z.number().int().min(1).max(100_000).default(100),
      months: z.number().int().min(1).max(240).default(12),
    })
    .prefault({}),
  records: z
    .object({
      keep: z.boolean().default(true),
      /** The largest one, in kB. */
      maxKb: z.number().int().min(16).max(4096).default(256),
      /** 0: as long as the asset. */
      months: months.default(12),
    })
    .prefault({}),
  images: z
    .object({
      formats: z.array(z.enum(["png", "jpeg", "webp", "gif"])).min(1).default(["png", "jpeg", "webp"]),
      maxMb: z.number().int().min(1).max(25).default(10),
      months: months.default(0),
      /** How many days the picture from before something was blacked out is kept after that. 0: as long as the other one. */
      originalDays: z.number().int().min(0).max(3650).default(0),
      /** Agents, scans and plugins may add them. */
      fromSources: z.boolean().default(true),
      /** Copies may go to findings, engagements and reports, each time with somebody's yes. */
      share: z.boolean().default(true),
      /** Only a copy where something was blacked out, or that somebody checked and approved as it is. */
      shareRedactedOnly: z.boolean().default(true),
    })
    .prefault({}),
  tags: z
    .object({
      /** What stands on a network also counts for what is in it. */
      inherit: z.boolean().default(true),
      suggested: z.array(z.string().trim().min(1).max(60)).max(100).default(["Production", "Staging", "Office", "CI"]),
    })
    .prefault({}),
  exposure: z
    .object({
      /** What nobody confirmed for so many days doesn't count any more, and it is unknown again. 0: it always counts. */
      staleDays: z.number().int().min(0).max(3650).default(90),
      /** An address on the internet with an open port counts as exposed without anybody saying so. */
      publicIsExposed: z.boolean().default(true),
    })
    .prefault({}),
  findings: givesSchema.prefault({}),
  engagements: engagementsGiveSchema.prefault({}),
  /** Reading a scan for findings also adds what it says about assets, where somebody ticks that. */
  scans: z.object({ offer: z.boolean().default(true), ticked: z.boolean().default(false) }).prefault({}),
});
export type Policy = z.output<typeof policySchema>;
export type PolicyInput = z.input<typeof policySchema>;
export type TypePolicy = z.output<typeof typeSchema>;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** What is different for a customer, over what holds for all. A list takes the place of the one before. */
export function mergePolicy(base: unknown, over: unknown): unknown {
  if (!isObject(base) || !isObject(over)) return over === undefined ? base : over;
  return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(over)])].map((k) => [k, mergePolicy(base[k], over[k])]));
}
/** What counts. Something that an older or a newer version wrote never stops the inventory: then the part it is in is as it comes. */
export function effectivePolicy(org: unknown, customer?: unknown): Policy {
  const merged = mergePolicy(isObject(org) ? org : {}, isObject(customer) ? customer : {});
  const whole = policySchema.safeParse(merged);
  if (whole.success) return whole.data;
  const parts = Object.entries(policySchema.shape).map(([key, schema]) => {
    const read = (schema as z.ZodType).safeParse((merged as Record<string, unknown>)[key]);
    return [key, read.success ? read.data : (schema as z.ZodType).parse(undefined)];
  });
  return Object.fromEntries(parts) as Policy;
}
/** Names have no hostname, and most have no tags: what they point to says more, and needs the room. */
const USUAL: Partial<Record<string, z.input<typeof typeSchema>>> = { domain: { columns: ["exposure", "owner", "lastSeen"] }, application: { columns: ["exposure", "system", "owner", "tags", "lastSeen"] } };
export const typePolicy = (p: Policy, type: ThingType): TypePolicy => p.types[type] ?? typeSchema.parse(USUAL[type] ?? {});
/** The kinds of asset that lists, searches and forms leave out. What is there is kept, and sources go on adding to it. */
export const hiddenTypes = (p: Policy): AssetType[] => ASSET_TYPES.filter((t) => !typePolicy(p, t).shown);

/**
 * What can be different for one customer, a decision each: a customer has the usual one, or all of it of its own. So a
 * later change for everybody never mixes with half of what somebody chose for one customer.
 */
export const POLICY_PARTS = ["history", "records", "images", "tags", "exposure", "findings", "engagements", "scans", ...THING_TYPES.map((t) => `types.${t}` as const)] as const;
export type PolicyPart = (typeof POLICY_PARTS)[number];
export type PolicyParts = Partial<Record<PolicyPart, unknown>>;
const typeOf = (part: PolicyPart): ThingType | null => (part.startsWith("types.") ? (part.slice(6) as ThingType) : null);
/** One part of it, whole. */
export function partOf(p: Policy, part: PolicyPart): unknown {
  const type = typeOf(part);
  return type ? typePolicy(p, type) : p[part as "history"];
}
/** Which parts a customer has of its own. */
export function ownParts(raw: unknown): PolicyPart[] {
  const has = isObject(raw) ? raw : {};
  const types = isObject(has.types) ? has.types : {};
  return POLICY_PARTS.filter((part) => { const type = typeOf(part); return type ? type in types : part in has; });
}
/** These parts read and complete, or what is wrong with them. */
export function readParts(parts: PolicyParts): { parts: PolicyParts } | { error: string } {
  const read = policySchema.safeParse(asKept({}, parts));
  if (!read.success) return { error: read.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  return { parts: Object.fromEntries((Object.keys(parts) as PolicyPart[]).map((part) => [part, partOf(read.data, part)])) };
}
/** Settings as they are kept, with these parts in place of the ones before. Undefined takes a part out. */
export function asKept(raw: unknown, parts: PolicyParts): Record<string, unknown> {
  const { types: before, ...rest } = isObject(raw) ? raw : {};
  const types: Record<string, unknown> = { ...(isObject(before) ? before : {}) };
  for (const [part, value] of Object.entries(parts)) {
    const type = typeOf(part as PolicyPart);
    const [on, key] = type ? [types, type] : [rest, part];
    if (value === undefined) delete on[key];
    else on[key] = value;
  }
  return { ...rest, ...(Object.keys(types).length && { types }) };
}
/** Of what a customer would have of its own, only what isn't the same as for everybody. */
export const onlyOwn = (usual: Policy, parts: PolicyParts): PolicyParts =>
  Object.fromEntries((Object.entries(parts) as [PolicyPart, unknown][]).map(([part, value]) => [part, canonical(value) === canonical(partOf(usual, part)) ? undefined : value]));

/** What one engagement gives, where that is less than the settings allow. */
export const engagementGivesSchema = z.object({
  findings: z.boolean().default(true),
  engagement: z.boolean().default(true),
  /** Only these fields. Empty: all that the settings allow. */
  fields: z.array(z.string().max(60)).max(100).default([]),
});

// ── Sources ──

export const sourceRulesSchema = z.object({
  /** Whose inventory it reaches: ids of customers, "own", or "*" for all of them. */
  customers: z.array(z.string().max(64)).max(1000).default([]),
  /** An administrator changed whose it reaches. A new key or app doesn't add to that by itself any more. */
  chosen: z.boolean().default(false),
  /** Which kinds of asset. Empty: all. */
  types: z.array(z.enum(ASSET_TYPES)).default([]),
  /** Assets that aren't there yet. */
  creates: z.enum(MODES).default("review"),
  /** What was seen on known assets: ports, software, names, DNS and certificates. */
  sees: z.enum(MODES).default("auto"),
  exposure: z.enum(MODES).default("review"),
  tags: z.enum(MODES).default("review"),
  /** The fields that are named, and all others. */
  fields: z.record(z.string().max(60), z.enum(MODES)).default({}),
  others: z.enum(MODES).default("review"),
  /** Fields that are this source's: what it says counts, over what others say and whenever they say it. Not over what a person holds. */
  leads: z.array(z.string().max(60)).max(100).default([]),
  /** Not heard of an asset for so many days: what it said is marked as old. 0: never. */
  staleDays: z.number().int().min(0).max(3650).default(30),
  /** Plugins: how often it looks. 0: only when somebody asks. */
  everyMinutes: z.number().int().min(0).max(43_200).default(0),
});
export type SourceRules = z.output<typeof sourceRulesSchema>;

/** What a new source may do until somebody says otherwise. A person's own file has been looked at by that person. */
export function usualRules(kind: SourceKind): SourceRules {
  const auto = { creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" } as const;
  if (kind === "manual") return sourceRulesSchema.parse({ ...auto, customers: ["*"], staleDays: 0 });
  if (kind === "import") return sourceRulesSchema.parse({ ...auto, customers: ["*"], exposure: "review" });
  return sourceRulesSchema.parse({ customers: kind === "finding" || kind === "engagement" ? ["*"] : [] });
}
export const readRules = (raw: unknown, kind: SourceKind): SourceRules => {
  const usual = usualRules(kind);
  const read = sourceRulesSchema.safeParse({ ...usual, ...(isObject(raw) ? raw : {}) });
  return read.success ? read.data : usual;
};
export const modeOf = (rules: SourceRules, field: string): Mode => rules.fields[field] ?? rules.others;

/** Which of a source's own fields goes where: { "support_group": { to: "support_team", values: { "Plattform": "Platform" } } }. */
export const mappingSchema = z.object({
  fields: z.array(z.object({ from: z.string().min(1).max(120), to: z.string().min(1).max(60), values: z.record(z.string().max(200), z.string().max(200)).default({}) })).max(100).default([]),
  /** Names from there that are people or groups here. */
  people: z.array(z.object({ name: z.string().min(1).max(200), userId: z.string().max(64).optional(), groupId: z.string().max(64).optional() })).max(5000).default([]),
});
export type SourceMapping = z.output<typeof mappingSchema>;

/** What an administrator can allow by name, before any field of their own. */
export const NAMED_FIELDS = ["hostname", "system", ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, "provider", "region", "asn", "asnName", "country", "os"] as const;
