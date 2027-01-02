import { z } from "zod";
import type { ScopeTarget } from "./api.ts";
import type { InventoryAsset } from "./inventory.ts";
import { MAX_SCOPE } from "./scope.ts";

// What plugin code hands back. Flawtrail checks every answer against these
// before it uses it, and draws panels and messages itself: a plugin sends
// words and numbers, never markup.

const text = (max: number) => z.string().max(max);
/** Bytes that Flawtrail holds for the plugin while it runs (bytes.ts). */
export const heldBytes = z.object({ bytes: z.string().max(12) });
/** Where people can be sent: a page in Flawtrail, or an https address. */
const href = z.string().max(2000).refine((v) => /^\/(?![/\\])/.test(v) || URL.parse(v)?.protocol === "https:" || URL.parse(v)?.protocol === "http:", "Use a path in Flawtrail (/findings/…) or a full address.");
const tone = z.enum(["neutral", "info", "success", "warning", "danger"]);

/** Just the text, or text that links somewhere or has a colour. */
const cell = z.union([text(300), z.object({ text: text(300), href: href.optional(), tone: tone.optional() })]);

const panelBlock = z.discriminatedUnion("type", [
  /** Label and value, one per line. */
  z.object({ type: z.literal("facts"), items: z.array(z.object({ label: text(80), value: text(500), href: href.optional(), tone: tone.optional() })).max(30) }),
  z.object({ type: z.literal("text"), text: text(5000) }),
  z.object({ type: z.literal("note"), tone: tone.default("info"), text: text(1000) }),
  z.object({ type: z.literal("list"), title: text(80).optional(), items: z.array(z.object({ text: text(300), detail: text(300).optional(), href: href.optional(), tone: tone.optional() })).max(50) }),
  /** A few numbers beside each other, such as how much is open and how much is late. */
  z.object({ type: z.literal("numbers"), items: z.array(z.object({ value: z.union([z.number(), text(20)]), label: text(60), href: href.optional(), tone: tone.optional() })).min(1).max(6) }),
  /**
   * One bar for each line. `of` is what a full bar stands for; left out, that is
   * the longest one. `text` is said instead of the number: "12 of 20 days".
   */
  z.object({ type: z.literal("bars"), of: z.number().positive().optional(), items: z.array(z.object({ label: text(120), value: z.number().min(0), text: text(40).optional(), href: href.optional(), tone: tone.optional() })).max(30) }),
  z.object({ type: z.literal("table"), columns: z.array(text(60)).min(1).max(8), rows: z.array(z.array(cell).max(8)).max(100) }),
]);

const panel = z.object({
  blocks: z.array(panelBlock).max(20).default([]),
  /** Ids of the plugin's own actions to offer as buttons. */
  actions: z.array(z.string().max(40)).max(5).default([]),
});
/** A panel, drawn by Flawtrail. null: nothing to show here, so the panel stays away. */
export const panelResult = panel.nullable();
/** A widget. `href` is where the rest is: "View all" beside its title. It stays where people put it, so null says that there is nothing now. */
export const widgetResult = panel.extend({ href: href.optional() }).nullable();

/** Values for the fields of a tool, not checked yet: people see them in a form first. */
const filledIn = z.record(z.string().max(40), z.union([text(60_000), z.number(), z.boolean(), z.array(text(2_000)).max(200)]));

export const actionResult = z
  .object({
    message: text(300).optional(),
    /** Something to open afterwards. */
    href: href.optional(),
    /** Opens the window where people read and change what a tool will do: one of the plugin's tools that has a button, with this filled in, or what an agent asked for (requests.list). */
    review: z
      .union([z.object({ request: z.string().max(64) }), z.object({ tool: z.string().max(40), input: filledIn.default({}) })])
      .optional(),
  })
  .nullish();

/** What a tool tells the agent that used it: any JSON. */
export const toolResult = z.json().optional();

/** What people read above the form of a tool, what is filled in for them, and how it is done once they say yes. */
export const reviewResult = z
  .object({
    /** Takes the place of what was given. Asked for when an agent uses the tool or a person starts it, and not again when somebody opens an agent's request. */
    input: filledIn.optional(),
    /** What the button says: "Send to HackerOne". */
    button: text(40).min(1).optional(),
    notes: z.array(z.object({ tone: tone.default("info"), text: text(1000) })).max(5).default([]),
    /** For what no program can send: the button copies one of the fields and opens the page to paste it on. The handler then runs to remember that it was done. */
    byHand: z.object({ copy: z.string().max(40), open: href }).optional(),
    /** Ids of evidence that has to go along and that no program can send: pictures and files of the finding it is about. People see each one in the window, to copy or save. Needs read:evidence. */
    files: z.array(z.string().min(1).max(64)).max(20).optional(),
  })
  .nullish();

const proof = z.object({ caption: text(300).default(""), text: text(200_000).optional(), request: text(200_000).optional(), response: text(200_000).optional() });
const issue = z.object({
  /** The scanner's own name for the rule. With the target it decides what counts as the same finding. */
  rule: text(200),
  title: text(300).min(1),
  severity: z.enum(["critical", "high", "medium", "low", "info"]),
  cvss: text(200).optional(),
  cwe: z.union([z.string().max(20), z.number().int()]).optional(),
  affected: z.array(text(2000)).max(5000).default([]),
  /** Markdown. */
  description: text(60_000).optional(),
  impact: text(60_000).optional(),
  recommendation: text(60_000).optional(),
  references: z.array(text(2000)).max(200).default([]),
  evidence: z.array(proof).max(20).default([]),
  /** What else sets this finding apart, usually the host. Leave out to group the rule across hosts. */
  group: text(300).optional(),
  /** How sure the scanner is. Anything but "certain" is shown with the finding. */
  confidence: z.enum(["certain", "firm", "tentative"]).optional(),
});
export type PluginIssue = z.input<typeof issue>;
export type PluginAttackPath = z.input<typeof attackPath>;

const attackPath = z.object({
  title: text(200).min(1),
  /** The path as a whole. */
  severity: z.enum(["critical", "high", "medium", "low", "info"]),
  /** What someone has at the end of it. */
  outcome: text(500).default(""),
  steps: z
    .array(
      z.object({
        title: text(300).min(1),
        text: text(5000).default(""),
        /** The issue in this import that makes the step possible, by its rule and group. */
        issue: z.object({ rule: text(200), group: text(300).optional() }).optional(),
      }),
    )
    .min(1)
    .max(30),
});

export const importResult = z.object({
  issues: z.array(issue).max(5000),
  /** For an importer with `gives`, which has no issues. Each one is read again where it goes in, so one that is wrong doesn't stop the others. */
  assets: z.array(z.custom<InventoryAsset>((v) => !!v && typeof v === "object" && !Array.isArray(v), "An asset is an object.")).max(50_000).optional(),
  /** Attack paths to propose. They stay out of the report until someone puts them in. */
  attackPaths: z.array(attackPath).max(20).optional(),
  /** Items the plugin left out on purpose. */
  skipped: z.number().int().min(0).default(0),
  warnings: z.array(text(300)).max(20).default([]),
});
export const triageInput = z.object({ engagementId: z.string().max(64), issues: z.array(issue).min(1).max(500), source: text(80).optional() });

export const SCOPE_TARGET_KINDS = ["url", "domain", "host", "ip_range", "api", "mobile_app", "repository", "cloud_account", "other"] as const satisfies ScopeTarget["kind"][];
export const scopeInput = z.array(z.strictObject({ kind: z.enum(SCOPE_TARGET_KINDS), value: z.string().trim().min(1).max(500), notes: z.string().trim().max(2000).default(""), inScope: z.boolean().default(true) })).max(MAX_SCOPE);

/** Also a file, by the name it came with. */
const fileOrProof = proof.extend({ file: heldBytes.optional(), name: text(300).min(1).optional() }).refine((e) => !e.file || (!!e.name && !e.text && !e.request && !e.response), "A file has a name, and stands by itself.");
export type PluginEvidence = z.input<typeof fileOrProof>;
export const evidenceInput = z.array(fileOrProof).min(1).max(50);

const report = issue.extend({
  /** What sets this report apart from the plugin's others, such as its number elsewhere. */
  rule: text(200).min(1),
  /** What is known about where it came from and belongs. People who sort the inbox read it; the finding doesn't get it. */
  hint: text(500).optional(),
  evidence: z.array(fileOrProof).max(50).default([]),
});
export type PluginReport = z.input<typeof report>;
export const inboxInput = z.array(report).min(1).max(100);

const path = z.string().min(1).max(200).refine((p) => !/^[/\\]|(^|[/\\])\.\.?([/\\]|$)|[\\:*?"<>|\p{Cc}]/u.test(p), "Use a plain relative path like findings/F-01.md.");
export const exportResult = z.object({
  /** Without an ending: Flawtrail adds .zip, or keeps the one file's own. */
  fileName: text(120).min(1),
  /** One file is sent as it is; more become a ZIP. Screenshots are named by their evidence id and added by Flawtrail. */
  files: z.array(z.object({ path, text: z.string().max(20 * 1024 * 1024) }).or(z.object({ path, evidence: z.string().max(64) }))).min(1).max(5000),
});

export const checkResult = z.array(z.object({ message: text(300).min(1), tone: z.enum(["info", "warning"]).default("warning"), href: href.optional() })).max(20);

export const hookResult = z.object({
  status: z.number().int().min(200).max(599).default(200),
  /** Only these headers are passed on. */
  type: z.enum(["text/plain", "application/json", "text/calendar", "text/csv", "application/xml"]).default("text/plain"),
  body: z.string().max(2 * 1024 * 1024).default(""),
});

/** What a plugin's own screen gets back: any JSON. */
export const callResult = z.json().optional();

export type PanelResult = z.infer<typeof panelResult>;
export type WidgetResult = z.infer<typeof widgetResult>;
export type ActionResult = z.infer<typeof actionResult>;
export type ReviewResult = z.infer<typeof reviewResult>;
export type ImportResultOutput = z.infer<typeof importResult>;
export type ExportResult = z.infer<typeof exportResult>;
export type CheckResult = z.infer<typeof checkResult>;
export type HookResult = z.infer<typeof hookResult>;

export const PLUGIN_RESULTS = { event: z.unknown(), schedule: z.unknown(), action: actionResult, panel: panelResult, widget: widgetResult, call: callResult, check: checkResult, importer: importResult, exporter: exportResult, hook: hookResult, tool: toolResult, review: reviewResult } as const;
/** What a plugin run can be started for. */
export type PluginRunKind = keyof typeof PLUGIN_RESULTS;
