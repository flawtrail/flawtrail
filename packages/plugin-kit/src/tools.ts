import { z } from "zod";
import { ALL_TOOL_LEVELS, type ToolLevel } from "./levels.ts";
import type { PluginMethod } from "./permissions.ts";
import type { PluginRunKind } from "./results.ts";

// Tools of a plugin for AI agents. An agent sees them beside Flawtrail's own,
// over MCP and over the REST API. What one may do is its level. Flawtrail holds
// the code to that, so it doesn't matter what the plugin says about itself.

const line = (max: number) => z.string().trim().min(1).max(max);

export * from "./levels.ts";

const field = {
  key: z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/, "Start with a small letter; then only letters and digits (nextStep)."),
  /** What people see above it, before they say yes to a tool that asks first. */
  label: line(60),
  /** For the agent: what belongs in it. */
  description: line(500),
  optional: z.boolean().default(false),
  /** An agent may leave it out, and the plugin's `reviews` fills it in. It can't be sent without. */
  filled: z.boolean().default(false),
};
export const toolFieldSchema = z.discriminatedUnion("type", [
  /** `long`: several lines. Plain text or Markdown, as the description says. */
  z.strictObject({ ...field, type: z.literal("text"), long: z.boolean().default(false), max: z.number().int().min(1).max(60_000).default(2_000) }),
  z.strictObject({ ...field, type: z.literal("number"), min: z.number().optional(), max: z.number().optional(), whole: z.boolean().default(false) }),
  z.strictObject({ ...field, type: z.literal("boolean") }),
  z.strictObject({ ...field, type: z.literal("choice"), options: z.array(line(60)).min(1).max(40) }),
  z.strictObject({ ...field, type: z.literal("list"), max: z.number().int().min(1).max(200).default(50) }),
  z.strictObject({ ...field, type: z.literal("date") }),
  // Flawtrail checks that whoever calls it can reach these, before the plugin runs.
  z.strictObject({ ...field, type: z.literal("finding") }),
  z.strictObject({ ...field, type: z.literal("engagement") }),
]);
export type ToolField = z.infer<typeof toolFieldSchema>;

/** What becomes of something a tool of level "ask" was asked for. "cancelled": the agent took it back before anybody had decided. */
export const REQUEST_STATES = ["waiting", "done", "refused", "cancelled"] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const toolSchema = z.strictObject({
  /** Agents see it after the plugin's own id: `bounty_list_reports`. */
  id: z.string().max(40).regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, "Use small letters, digits and _ (list_reports)."),
  title: line(60),
  /** For the agent: what it does and when to use it. Administrators read it too. */
  description: line(1_000),
  level: z.enum(ALL_TOOL_LEVELS),
  /** What the button says once a person has read it, like "Send". A tool that writes only has one when people can start it too. */
  button: line(24).optional(),
  /** For a tool that asks first, who can say yes: whoever may edit the finding or engagement it is about, or whoever may fix the finding. */
  who: z.enum(["edit", "remediate"]).default("edit"),
  input: z.array(toolFieldSchema).max(20).default([]),
});
export type PluginTool = z.infer<typeof toolSchema>;

/** Longer names are cut or refused by some clients, which put a name of their own in front. */
export const TOOL_NAME_MAX = 48;
/** A plugin's id has no "_", so the name says whose tool it is and no two plugins can have the same one. */
export const toolName = (plugin: string, tool: string): string => `${plugin}_${tool}`;
export function readToolName(name: string): { plugin: string; tool: string } | null {
  const at = name.indexOf("_");
  return at > 0 ? { plugin: name.slice(0, at), tool: name.slice(at + 1) } : null;
}

const recordId = z.string().min(1).max(64);
const describe = (f: ToolField) => [f.description, f.type === "finding" && "The id of a finding.", f.type === "engagement" && "The id of an engagement.", f.filled && "Leave it out to have it filled in."].filter(Boolean).join(" ");
function schemaOf(f: ToolField): z.ZodType {
  switch (f.type) {
    case "text":
      return f.optional ? z.string().trim().max(f.max) : z.string().trim().min(1).max(f.max);
    case "number": {
      let n = f.whole ? z.number().int() : z.number();
      if (f.min !== undefined) n = n.min(f.min);
      if (f.max !== undefined) n = n.max(f.max);
      return n;
    }
    case "boolean":
      return z.boolean();
    case "choice":
      return z.enum(f.options as [string, ...string[]]);
    case "list":
      return f.optional ? z.array(line(2_000)).max(f.max) : z.array(line(2_000)).min(1).max(f.max);
    case "date":
      return z.iso.date();
    case "finding":
    case "engagement":
      return recordId;
  }
}
/** What a tool takes. Anything it doesn't know is refused. `asked`: from an agent, which may leave out what the plugin fills in. */
export const toolInputSchema = (tool: Pick<PluginTool, "input">, asked = false): z.ZodObject =>
  z.strictObject(Object.fromEntries(tool.input.map((f) => [f.key, f.optional || (asked && f.filled) ? schemaOf(f).describe(describe(f)).optional() : schemaOf(f).describe(describe(f))])));
export type ToolInput = Record<string, string | number | boolean | string[] | undefined>;

/** The finding or engagement a call is about. */
export const toolPlace = (tool: Pick<PluginTool, "input">, input: ToolInput): { findingId: string | null; engagementId: string | null } => {
  const of = (type: ToolField["type"]) => {
    const key = tool.input.find((f) => f.type === type)?.key;
    return (key && (input[key] as string | undefined)) || null;
  };
  return { findingId: of("finding"), engagementId: of("engagement") };
};

const STORES = new Set<PluginMethod>(["storage.set", "storage.add", "storage.delete"]);
/** Calls that change something in Flawtrail. What a plugin keeps for itself isn't among them. */
const CHANGES = new Set<PluginMethod>(["engagements.create", "engagements.syncScope", "engagements.leaveScope", "people.syncAway", "findings.update", "findings.requestRetest", "comments.add", "notes.add", "triage.add", "triage.accept", "inbox.add", "inbox.attach", "inbox.dismiss", "templates.add", "inventory.report"]);

/**
 * Why a call isn't allowed at this level, or null. A tool that reads changes
 * nothing. One that writes changes only what is in Flawtrail: outside, both can
 * just fetch. A tool that asks first runs once a person has said yes, so
 * nothing is kept from it here. `forReports`: the keys in its storage that reports show.
 */
export function refusedAt(level: ToolLevel | undefined, method: PluginMethod, args: unknown, forReports: readonly string[] = []): string | null {
  if (!level || level === "ask") return null;
  const inReport = STORES.has(method) && Array.isArray(args) && forReports.includes(args[0]);
  if (level === "read" && (CHANGES.has(method) || inReport)) return `This tool only reads, so it can't use ${method}. Give it the level "write" in plugin.json.`;
  if (method !== "http.fetch") return null;
  const how = (Array.isArray(args) ? (args[1] as { method?: unknown } | null)?.method : undefined) ?? "GET";
  return how === "GET" ? null : `This tool may only fetch with GET, so it can't send a ${String(how).slice(0, 10)}. Give it the level "ask" in plugin.json, and a person says yes first.`;
}

/** These start by themselves, for somebody who only opened a page. */
const OPENING: ReadonlySet<PluginRunKind> = new Set(["panel", "widget", "check", "review"]);
const DECISIONS: ReadonlySet<PluginMethod> = new Set(["triage.accept", "inbox.dismiss", "inventory.report"]);
/** Why a run of this kind may not make this call: what somebody decides, or has to pay for, takes more than opening a page that the plugin has something on. */
export function refusedInKind(kind: PluginRunKind, method: PluginMethod): string | null {
  if ((method === "inventory.serviceStates" || method === "inventory.observe") && kind !== "schedule") return "Inventory comparisons are available during a scheduled sync only.";
  return OPENING.has(kind) && DECISIONS.has(method) ? "That is somebody's decision, so it can't happen while a page opens. Do it when they press a button." : null;
}
