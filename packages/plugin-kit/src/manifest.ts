import { z } from "zod";
import { ALL_PLUGIN_EVENTS, PLUGIN_EVENTS } from "./events.ts";
import { ALL_PLUGIN_PERMISSIONS } from "./permissions.ts";
import { INVENTORY_LOOKUPS } from "./inventory.ts";
import { TOOL_NAME_MAX, toolName, toolSchema } from "./tools.ts";

// plugin.json: who made the plugin, what it asks for and where it appears.
// Everything an administrator approves is in here, so nothing the code does
// later can go beyond it.

/** The version of the plugin API. Goes up when something existing changes or goes away. */
export const PLUGIN_API = 1;
export const MAX_PACKAGE_BYTES = 36 * 1024 * 1024;

export const PLUGIN_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** Words Flawtrail uses in its own addresses under /api/plugins. */
const RESERVED = new Set(["catalog", "checks", "hooks", "inspect", "jobs", "new", "policy", "refresh", "repositories", "ui", "updates"]);
/** What the names of Flawtrail's own tools for agents start with. A plugin's tool can't pass for one of them. */
export const CORE_TOOL_WORDS: ReadonlySet<string> = new Set(["add", "cancel", "check", "create", "get", "import", "list", "log", "preview", "read", "remove", "report", "search", "submit", "update", "write", "flawtrail"]);

const line = (max: number) => z.string().trim().min(1).max(max);
const id = z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/, "Start with a small letter; then only letters and digits (createTicket).");
const icon = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "Use the name of a Lucide icon, like ticket or shield-check.");
/** Characters of one value for reports, as JSON. A report takes the values of all its findings along. */
export const REPORT_VALUE_MAX = 16 * 1024;
export const versionSchema = z.string().regex(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(-[0-9A-Za-z.-]{1,40})?$/, "Use a version like 1.4.0.");
const link = z.url({ protocol: /^https$/, error: "Use an address that starts with https://." }).max(300);

/**
 * Where a plugin may send requests: an exact host, every subdomain of one, or
 * {site}: the host in the address someone typed into the setting "site".
 */
const host = z.string().regex(/^(?:\{[a-z][a-zA-Z0-9]{0,39}\}|(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9])$/, "Use a host like api.example.com, *.example.com, or {setting}.");

const field = { key: id, label: line(80), help: z.string().max(300).optional(), placeholder: z.string().max(120).optional() };
export const settingSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...field, type: z.literal("text"), required: z.boolean().default(false), default: z.string().max(500).optional() }),
  z.strictObject({ ...field, type: z.literal("textarea"), required: z.boolean().default(false), default: z.string().max(5000).optional() }),
  z.strictObject({ ...field, type: z.literal("url"), required: z.boolean().default(false), default: z.string().max(500).optional() }),
  z.strictObject({ ...field, type: z.literal("number"), required: z.boolean().default(false), default: z.number().optional(), min: z.number().optional(), max: z.number().optional() }),
  z.strictObject({ ...field, type: z.literal("boolean"), default: z.boolean().default(false) }),
  z.strictObject({ ...field, type: z.literal("select"), options: z.array(z.strictObject({ value: line(80), label: line(80) })).min(1).max(40), default: z.string().max(80) }),
  // Never handed to the plugin: Flawtrail adds it to requests to these hosts.
  z.strictObject({ ...field, type: z.literal("secret"), required: z.boolean().default(false), hosts: z.array(host).max(10).optional() }),
  // A whole address that is itself the secret (an incoming webhook).
  z.strictObject({ ...field, type: z.literal("secretUrl"), required: z.boolean().default(false), hosts: z.array(host).min(1).max(10) }),
  // Keys that Flawtrail makes and keeps. The plugin encrypts, decrypts and signs with them (flawtrail.keys) and never sees them.
  z.strictObject({ key: id, label: line(80), help: z.string().max(300).optional(), type: z.literal("keys") }),
]);
export type SettingDefinition = z.infer<typeof settingSchema>;

/** team: people who can open the engagement in full. everyone: owners too, for released findings. */
const audience = z.enum(["team", "everyone"]).default("team");

export const manifestSchema = z
  .strictObject({
    $schema: z.string().optional(),
    id: z.string().min(2).max(40).regex(PLUGIN_ID, "Use small letters, digits and dashes (cve-lookup)."),
    name: line(60),
    version: versionSchema,
    api: z.literal(PLUGIN_API, { error: `This version of Flawtrail runs plugins with "api": ${PLUGIN_API}.` }),
    /** The oldest Flawtrail it works in, when it uses something that came later than the first one. */
    minFlawtrail: versionSchema.optional(),
    description: line(300),
    publisher: line(80),
    license: line(60),
    homepage: link.optional(),
    source: link.optional(),
    icon: icon.default("blocks"),
    category: z.enum(["tickets", "messages", "scanners", "bounty", "export", "intelligence", "tools", "other"]).default("other"),

    permissions: z.array(z.enum(ALL_PLUGIN_PERMISSIONS)).max(20).default([]),
    /** All views share one browser bundle. Omitted for classic screens. */
    application: z.literal(true).optional(),
    collections: z.array(z.strictObject({
      id, owners: z.array(z.enum(["customer", "engagement", "finding"])).min(1).max(3),
      history: z.boolean().default(false),
      fields: z.record(id, z.enum(["string", "number", "boolean", "array", "object"])).refine(fields => Object.keys(fields).length <= 64),
      snapshot: z.strictObject({ view: id, label: line(80) }).optional(),
    })).min(1).max(12).optional(),
    hosts: z.array(host).max(20).default([]),
    settings: z.array(settingSchema).max(40).default([]),

    /** Backend: what makes the plugin run. */
    events: z.array(z.enum(ALL_PLUGIN_EVENTS)).max(ALL_PLUGIN_EVENTS.length).default([]),
    schedules: z.array(z.strictObject({ id, label: line(120), every: z.string().regex(/^[1-9]\d{0,2}[mhd]$/, "Use a time like 15m, 6h or 1d.") })).max(10).default([]),
    checks: z.array(z.strictObject({ id, label: line(120), at: z.enum(["qa", "delivery"]) })).max(10).default([]),
    hooks: z.array(z.strictObject({ id, label: line(120), help: z.string().max(300).optional(), methods: z.array(z.enum(["GET", "POST"])).min(1).default(["POST"]) })).max(5).default([]),
    importers: z
      .array(
        z.strictObject({
          id,
          label: line(60),
          accepts: line(160),
          extensions: z.array(z.string().regex(/^\.[a-z0-9.]{1,15}$/)).min(1).max(10),
          /** How Flawtrail recognises the file: the root element of XML, or words near the start. */
          detect: z.strictObject({ root: z.array(line(80)).max(10).default([]), contains: z.array(line(200)).max(10).default([]) }).default({ root: [], contains: [] }),
          /** The export can be a ZIP with several files. The handler gets their names and reads them one at a time. */
          archive: z.boolean().optional(),
          /** People make formats of their own in the plugin's screen. It stores each under this word, a colon and an id (formats.ts), and they are offered in place of the importer itself. */
          formats: id.optional(),
          /** For a file about assets: it is offered where files go into the asset inventory, and not among the scans. */
          gives: z.literal("assets").optional(),
        }),
      )
      .max(20)
      .default([]),
    exporters: z.array(z.strictObject({ id, label: line(60), description: line(200), icon: icon.default("file-down") })).max(10).default([]),

    /** Frontend: where it appears. */
    actions: z
      .array(
        z.strictObject({
          id,
          label: line(60),
          icon: icon.default("blocks"),
          /** Left out: only under the plugin's own panels and widgets, when one offers it. */
          places: z.array(z.enum(["finding", "engagement", "palette", "asset"])).default([]),
          /** On the page of an asset: for which kinds. Left out: for all that the plugin can look up. */
          assets: z.array(z.enum(INVENTORY_LOOKUPS)).min(1).optional(),
          /** Whose button it is. view: whoever sees the record. edit: who may write it. remediate: who may track the fix (owners, fixers and leads). */
          who: z.enum(["view", "edit", "remediate"]).default("edit"),
          confirm: z.string().max(300).optional(),
        }),
      )
      .max(20)
      .default([]),
    panels: z.array(z.strictObject({ id, title: line(60), icon: icon.optional(), place: z.enum(["finding", "engagement"]), audience })).max(10).default([]),
    /** For the home page. People add the ones they want and put them where they like. */
    widgets: z
      .array(
        z.strictObject({
          id,
          title: line(60),
          /** One line under its name, where people choose their widgets. */
          about: line(160),
          icon: icon.default("blocks"),
          /** Where it goes when somebody adds it: the wide column, or the narrow one beside it. */
          column: z.enum(["main", "side"]).default("side"),
          audience,
          /** Also on the page of whoever hasn't arranged their own. */
          standard: z.boolean().default(false),
        }),
      )
      .max(10)
      .default([]),
    views: z
      .array(
        z.strictObject({
          id,
          title: line(60),
          icon: icon.default("blocks"),
          /** settings: a page behind the plugin's own page in Settings, for whoever manages plugins. */
          place: z.enum(["customer", "sidebar", "engagement", "finding", "settings"]),
          /** What it shows, in one sentence, under its title. For a screen in the menu. */
          about: line(160).optional(),
          audience,
          /** One of `calls` that answers with a number: what waits for whoever is looking, beside the screen's name in the menu. */
          count: id.optional(),
        }),
      )
      .max(10)
      .default([]),
    /** For AI agents, beside Flawtrail's own tools. See tools.ts. */
    tools: z.array(toolSchema).max(30).default([]),
    /** What its own screens may call. */
    calls: z.array(id).max(40).default([]),
    /** What only its screens in Settings may call. */
    settingsCalls: z.array(id).max(40).default([]),
    /** Report components, as Flawtrail's own component editor saves them. The name starts with the plugin's id. */
    components: z.array(z.looseObject({ name: z.string().max(41), label: line(80), template: z.string().max(64 * 1024) })).max(20).default([]),
    /** What it stores with a finding or an engagement for reports to show: the key in its storage, and what people call it. */
    report: z.array(z.strictObject({ key: id, label: line(60) })).max(5).default([]),
  })
  .superRefine((m, ctx) => {
    const say = (path: PropertyKey[], message: string) => ctx.addIssue({ code: "custom", path, message });
    if (RESERVED.has(m.id)) say(["id"], `"${m.id}" is a word Flawtrail uses itself. Choose another id.`);

    for (const key of ["schedules", "checks", "hooks", "importers", "exporters", "actions", "panels", "widgets", "tools", "views"] as const) {
      const seen = new Set<string>();
      m[key].forEach((x, i) => (seen.has(x.id) ? say([key, i, "id"], `"${x.id}" is used twice.`) : seen.add(x.id)));
    }
    if (new Set(m.report.map((r) => r.key)).size !== m.report.length) say(["report"], "Two values for reports have the same key.");
    const settings = new Map(m.settings.map((s) => [s.key, s]));
    if (settings.size !== m.settings.length) say(["settings"], "Two settings have the same key.");

    if (m.application && !m.views.length) say(["application"], "An application needs a screen.");
    const collections = new Set<string>();
    m.collections?.forEach((c, i) => {
      const problem = (s: string) => say(["collections", i], s);
      if (collections.has(c.id)) problem("Duplicate collection.");
      collections.add(c.id);
      for (const permission of ["read:documents", ...c.owners.map(o => "read:" + o + "s")] as const) {
        if (!m.permissions.some(p => p === permission)) problem("Missing permission " + permission);
      }
      if (c.snapshot && !m.views.some(v => v.id === c.snapshot!.view && v.place === "sidebar" && v.audience === "team")) problem("A snapshot needs a team sidebar screen.");
    });
    if (m.views.some(v => v.place === "customer") && !m.permissions.includes("read:customers")) say(["views"], "Customer screens require read:customers.");
    m.views.forEach((v, i) => {
      if (v.count && v.place !== "sidebar") say(["views", i, "count"], "Only a screen in the menu shows a number.");
      else if (v.count && !m.calls.includes(v.count)) say(["views", i, "count"], `"${v.count}" isn't in calls.`);
    });

    if (m.settingsCalls.length && !m.views.some((v) => v.place === "settings")) say(["settingsCalls"], 'Only a screen with the place "settings" can use these.');
    m.settingsCalls.forEach((c, i) => {
      if (m.calls.includes(c)) say(["settingsCalls", i], `"${c}" is in calls too, so every screen could use it.`);
    });
    m.importers.forEach((x, i) => {
      if (!x.formats) return;
      if (x.gives) say(["importers", i, "formats"], "An importer for assets can't have formats of people's own.");
      if (x.archive) say(["importers", i, "formats"], "An importer that takes a ZIP can't have formats of people's own.");
      if (m.importers.some((o, k) => k < i && o.formats === x.formats)) say(["importers", i, "formats"], `"${x.formats}" is used twice.`);
    });

    const checkHost = (h: string, path: PropertyKey[]) => {
      const key = /^\{(.+)\}$/.exec(h)?.[1];
      if (key && settings.get(key)?.type !== "url") say(path, `${h} needs a setting "${key}" of type url.`);
    };
    m.hosts.forEach((h, i) => checkHost(h, ["hosts", i]));
    m.settings.forEach((s, i) => {
      // The dialog says somebody types it. A plugin that brings its own would choose where things go.
      if (s.type === "url" && s.default !== undefined && m.hosts.includes(`{${s.key}}`)) say(["settings", i, "default"], `Requests go to the address in "${s.key}", so an administrator has to type it. Leave out the default, and use a placeholder to show an example.`);
      if (s.type === "select" && !s.options.some((o) => o.value === s.default)) say(["settings", i, "default"], "The default isn't one of the options.");
      if (s.type !== "secret" && s.type !== "secretUrl") return;
      s.hosts?.forEach((h, k) => {
        checkHost(h, ["settings", i, "hosts", k]);
        if (!m.hosts.includes(h)) say(["settings", i, "hosts", k], `Add ${h} to the plugin's hosts too.`);
      });
      if (s.type === "secret" && !s.hosts && m.hosts.length > 1) say(["settings", i, "hosts"], "With several hosts, say which of them this secret is for.");
    });

    m.events.forEach((e, i) => {
      const { needs } = PLUGIN_EVENTS[e];
      if (!m.permissions.includes(needs)) say(["events", i], `${e} needs the permission ${needs}.`);
    });
    m.actions.forEach((a, i) => {
      if (!a.places.length && !m.panels.length && !m.widgets.length) say(["actions", i, "places"], "Say where the button is, or offer it in a panel or a widget.");
      if (a.places.includes("asset") && !m.permissions.includes("read:inventory")) say(["actions", i, "places"], "A button on the page of an asset needs the permission read:inventory.");
      if (a.assets && !a.places.includes("asset")) say(["actions", i, "assets"], "Only a button on the page of an asset is for some kinds of asset.");
    });
    if (m.tools.length && CORE_TOOL_WORDS.has(m.id.split("-")[0]!)) say(["id"], `Tools that start with "${m.id.split("-")[0]}" are Flawtrail's own. Choose another id.`);
    m.tools.forEach((t, i) => {
      if (toolName(m.id, t.id).length > TOOL_NAME_MAX) say(["tools", i, "id"], `Agents see ${toolName(m.id, t.id)}, which is longer than ${TOOL_NAME_MAX} characters.`);
      if (new Set(t.input.map((f) => f.key)).size !== t.input.length) say(["tools", i, "input"], "Two fields have the same key.");
      if (t.button && t.level === "read") say(["tools", i, "button"], "Nobody has to say yes to a tool that only reads, so it has no button.");
      for (const f of t.input) {
        if (f.filled && t.level !== "ask" && !t.button) say(["tools", i, "input"], `Nobody sees the form of this tool, so nothing can be filled in under "${f.key}". Make it optional.`);
        if (f.filled && (f.optional || f.type === "finding" || f.type === "engagement")) say(["tools", i, "input"], `"${f.key}" can't be filled in: ${f.optional ? "it may stay empty" : "it says what the tool is about"}.`);
      }
      if (t.who === "remediate" && !t.input.some((f) => f.type === "finding" && !f.optional)) say(["tools", i, "who"], "Whoever fixes a finding can only say yes to a tool that is about one: give it a finding.");
      for (const type of ["finding", "engagement"] as const) if (t.input.filter((f) => f.type === type).length > 1) say(["tools", i, "input"], `A tool is about one ${type}, so it takes one.`);
    });
    m.importers.forEach((x, i) => {
      if (x.gives && !m.permissions.includes("write:inventory")) say(["importers", i, "gives"], "An importer for assets needs the permission write:inventory.");
    });
    if (m.permissions.includes("read:drafts") && !m.permissions.includes("read:findings")) say(["permissions"], "read:drafts also needs read:findings.");
    m.schedules.forEach((s, i) => {
      const minutes = everyMs(s.every) / 60_000;
      if (minutes < 5 || minutes > 31 * 24 * 60) say(["schedules", i, "every"], "Between 5 minutes and 31 days.");
    });
    m.components.forEach((c, i) => {
      if (!c.name.startsWith(`${m.id}-`)) say(["components", i, "name"], `The name has to start with ${m.id}-.`);
    });
  });

export type PluginManifest = z.infer<typeof manifestSchema>;
/** What people write in plugin.json: everything with a default can be left out. */
export type PluginManifestInput = z.input<typeof manifestSchema>;

export function everyMs(every: string): number {
  return Number(every.slice(0, -1)) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[every.slice(-1) as "m" | "h" | "d"];
}

/** 1.10.0 after 1.9.0; a pre-release before its release. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => {
    const [core = "", ...pre] = v.split("-");
    return { n: core.split(".").map(Number), pre: pre.join("-") };
  }) as [{ n: number[]; pre: string }, { n: number[]; pre: string }];
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return (x.n[i] ?? 0) - (y.n[i] ?? 0);
  if (!x.pre || !y.pre) return x.pre ? -1 : y.pre ? 1 : 0;
  return x.pre.localeCompare(y.pre, "en", { numeric: true });
}

/** Whether a plugin that needs `min` works in this version of Flawtrail. */
export const worksIn = (flawtrail: string, min: string | undefined) => !min || compareVersions(flawtrail, min) >= 0;
export const needsWords = (min: string) => `Needs Flawtrail ${min} or newer.`;

/** The first problem, in words that name the place: "settings.0.key: …". */
export function explainIssue(error: z.ZodError, what: string): string {
  const i = error.issues[0];
  return i ? `${[what, i.path.join(".")].filter(Boolean).join(" ")}: ${i.message}` : `${what} isn't valid.`;
}
