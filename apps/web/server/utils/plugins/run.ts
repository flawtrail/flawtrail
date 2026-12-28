import type { H3Event } from "h3";
import { PLUGIN_RESULTS, plainSettings, type PluginRunKind, type ToolLevel } from "@flawtrail/plugin-kit";
import { RunBytes } from "@flawtrail/plugin-kit/bytes";
import { RUN_LIMITS } from "@flawtrail/plugin-kit/limits";
import { timed } from "@flawtrail/telemetry";
import type { SessionUser } from "../auth";
import type { ActivePlugin } from "./active";
import { answerCall, publicOrigin } from "./calls";
import { runOnHost } from "./host";
import type { ScanFiles } from "./scan-files";

// Runs one handler of a plugin and checks what it hands back.

export class PluginError extends Error {
  constructor(
    message: string,
    /** Trying the same again may work. */
    readonly again: boolean,
  ) {
    super(message);
    this.name = "PluginError";
  }
}

export type ResultOf<K extends PluginRunKind> = ReturnType<(typeof PLUGIN_RESULTS)[K]["parse"]>;

/** These run every time someone opens a page, so only the ones that say something are kept. */
const QUIET = new Set<PluginRunKind>(["panel", "widget", "call", "check", "review"]);

interface Run<K extends PluginRunKind> {
  kind: K;
  name: string;
  input: unknown;
  person: SessionUser | null;
  event: H3Event | null;
  files?: ScanFiles;
  /** For a tool of an agent: what it may do (refusedAt in the kit). */
  level?: ToolLevel;
}

export const runPlugin = <K extends PluginRunKind>(plugin: ActivePlugin, o: Run<K>): Promise<ResultOf<K>> =>
  timed("app.plugin.duration", `plugin ${o.kind}`, { "plugin.id": plugin.id, "plugin.run": o.kind }, () => run(plugin, o));

async function run<K extends PluginRunKind>(plugin: ActivePlugin, o: Run<K>): Promise<ResultOf<K>> {
  const { manifest, server } = plugin.package;
  const org = await orgSettings();
  const started = Date.now();
  const log: { level: string; message: string }[] = [];
  const over = new AbortController();
  const scope = { plugin, person: o.person, event: o.event, files: o.files, level: o.level, kind: o.kind, over: over.signal, fetches: 0, bytes: new RunBytes() };
  let calls = 0;
  const outcome = await runOnHost(
    {
      code: server,
      kind: o.kind,
      name: o.name,
      input: JSON.stringify(o.input ?? null),
      limits: RUN_LIMITS[o.kind]!,
      context: {
        plugin: { id: plugin.id, version: manifest.version },
        settings: Object.fromEntries(plainSettings(manifest).map((s) => [s.key, plugin.settings[s.key] ?? null])),
        person: o.person && { id: o.person.id, name: o.person.name, agent: o.person.kind === "agent", canPlan: can(o.person, "engagements.manage"), canTriage: maySortInbox(o.person), managesPlugins: can(o.person, "plugins.manage") },
        organisation: org.orgName,
        origin: publicOrigin(),
      },
    },
    {
      answer: (method, args) => {
        calls++;
        return answerCall(scope, method, args);
      },
      log: (level, message) => void log.push({ level, message }),
    },
  );
  over.abort();

  // What people should know before they say yes is optional.
  if (o.kind === "review" && !outcome.ok && outcome.kind === "missing") return null as ResultOf<K>;
  let error = outcome.ok ? "" : outcome.message;
  let again = !outcome.ok && (outcome.kind === "handler" || outcome.kind === "host");
  let result: unknown;
  if (outcome.ok) {
    const checked = PLUGIN_RESULTS[o.kind].safeParse(JSON.parse(outcome.result));
    if (checked.success) result = checked.data;
    else {
      const issue = checked.error.issues[0];
      error = `Its answer isn't right${issue ? ` (${[issue.path.join("."), issue.message].filter(Boolean).join(": ")})` : ""}.`;
      again = false;
    }
  }
  if (!QUIET.has(o.kind) || error || log.length) {
    const row = { pluginId: plugin.id, kind: o.kind, name: o.name, ok: !error, error: error.slice(0, 1000), log, ms: Date.now() - started, cpuMs: outcome.cpuMs, calls, personId: o.person?.id ?? null };
    // It may have been removed while it ran.
    await db.PluginRun.create(row).catch(() => undefined);
  }
  if (error) throw new PluginError(error, again);
  return result as ResultOf<K>;
}

/** A failed run as an answer to the person who started it. */
export function pluginHttpError(plugin: ActivePlugin, e: unknown): never {
  if (e instanceof PluginError) throw createError({ statusCode: 422, statusMessage: `${plugin.package.manifest.name}: ${e.message}`.slice(0, 300) });
  throw e;
}
