import { and } from "@prisma/orm-postgres/orm-client";
import type { Db } from "./client";
import { addAll, has, json } from "./query";
import { sql } from "./sql";
import { webhookDetails } from "./webhooks";

// What starts a plugin without anyone pressing a button: events and
// schedules. Both only put a job in the queue. The worker picks it up and
// asks the web app to run it, because that is where a plugin's calls are
// answered (apps/web/server/utils/plugins).

const MINUTE = 60_000;
/** How long to wait after each failed attempt. */
export const PLUGIN_PAUSES = [30_000, 5 * MINUTE, 30 * MINUTE];
const RUNS_KEPT_MS = 14 * 24 * 60 * MINUTE;
/** How long agents and people can still look up what was decided. */
const DECIDED_KEPT_MS = 90 * 24 * 60 * MINUTE;

/** What a job of type "plugin" carries. */
export interface PluginJob {
  pluginId: string;
  kind: "event" | "schedule";
  name: string;
  /** event: the plugin's input, made when it happened. */
  input?: PluginEventInput;
}
export interface PluginEventInput {
  id: string;
  event: string;
  time: string;
  actor: { name: string; kind: string } | null;
  engagementId: string | null;
  findingId: string | null;
  systemId: string | null;
  details: Record<string, string | number>;
}

export interface PluginEventRow {
  id: string;
  action: string;
  createdAt: Date;
  actorId: string | null;
  engagementId: string | null;
  findingId: string | null;
  systemId: string | null;
  metadata: unknown;
}

/**
 * Queue an activity event, just written, for the plugins that listen to it.
 * Never throws: what happened has already happened. One small query when no
 * plugin wants it. A plugin doesn't hear about what it did itself.
 */
export async function queuePluginEvents(db: Db, row: PluginEventRow): Promise<void> {
  try {
    const plugins = await db.Plugin.where({ enabled: true }).where((p) => has(p.events, row.action)).select("id", "accountId").all();
    const via = (row.metadata as { plugin?: unknown } | null)?.plugin;
    const listeners = plugins.filter((p) => p.accountId !== row.actorId && p.id !== via);
    if (!listeners.length) return;
    const [org, engagement, actor] = await Promise.all([
      db.OrgSettings.where({ id: "org" }).select("pluginsEnabled").first(),
      row.engagementId ? db.Engagement.where({ id: row.engagementId }).select("pluginsExcluded").first() : null,
      row.actorId ? db.User.where({ id: row.actorId }).select("name", "kind").first() : null,
    ]);
    if (org?.pluginsEnabled === false || engagement?.pluginsExcluded) return;
    const input: PluginEventInput = {
      id: row.id,
      event: row.action,
      time: row.createdAt.toISOString(),
      actor,
      engagementId: row.engagementId,
      findingId: row.findingId,
      systemId: row.systemId,
      details: webhookDetails(row.action, row.metadata),
    };
    await addAll(db, "Job", listeners.map((p) => ({ type: "plugin", payload: json({ pluginId: p.id, kind: "event", name: row.action, input } satisfies PluginJob), maxAttempts: PLUGIN_PAUSES.length + 1 })));
  } catch (e) {
    console.error("[plugins] could not queue", row.action, e);
  }
}

/**
 * Queue the schedules that are due, or one of them right now. When that one
 * began less than a minute ago, or is still at it, its next turn comes as soon
 * as it can instead: what somebody wants fetched may be newer than what it is
 * reading. Safe from several workers at once: each turn is taken by one of them.
 */
export async function queuePluginSchedules(db: Db, now?: { pluginId: string; name: string }): Promise<number> {
  const which = now
    ? sql`s."pluginId" = ${now.pluginId} AND s.name = ${now.name} AND (s."startedAt" IS NULL OR s."startedAt" <= now() AT TIME ZONE 'UTC' - ${MINUTE}::int * interval '1 millisecond')`
    : sql`s."nextRunAt" <= now() AT TIME ZONE 'UTC'`;
  const due = await db.rows(
    sql`
    UPDATE "PluginSchedule" s SET "startedAt" = now() AT TIME ZONE 'UTC', "nextRunAt" = now() AT TIME ZONE 'UTC' + s."everyMs" * interval '1 millisecond'
    FROM "Plugin" p
    WHERE p.id = s."pluginId" AND p.enabled AND ${which}
      AND NOT EXISTS (SELECT 1 FROM "OrgSettings" o WHERE NOT o."pluginsEnabled")
      -- Not again while the last turn is still waiting or working.
      AND NOT EXISTS (
        SELECT 1 FROM "Job" j WHERE j.type = 'plugin' AND j.status IN ('queued', 'running')
          AND j.payload->>'pluginId' = s."pluginId" AND j.payload->>'kind' = 'schedule' AND j.payload->>'name' = s.name
      )
    RETURNING s."pluginId", s.name`,
    { pluginId: "text", name: "text" },
  );
  // The next turn comes soon enough; one retry is plenty.
  if (due.length) await addAll(db, "Job", due.map((d) => ({ type: "plugin", payload: { ...d, kind: "schedule" } satisfies PluginJob, maxAttempts: 2 })));
  else if (now) await db.run(sql`UPDATE "PluginSchedule" SET "nextRunAt" = LEAST("nextRunAt", "startedAt" + ${MINUTE}::int * interval '1 millisecond') WHERE "pluginId" = ${now.pluginId} AND name = ${now.name}`);
  return due.length;
}

/** Drops old runs, finished jobs, requests that were over long ago and stored values whose time is up. */
export async function tidyPlugins(db: Db): Promise<void> {
  const before = new Date(Date.now() - RUNS_KEPT_MS);
  await db.PluginRun.where((r) => r.createdAt.lt(before)).deleteAndCount();
  await db.PluginStore.where((s) => s.expiresAt.lt(new Date())).deleteAndCount();
  await db.PluginRequest.where((r) => and(r.state.notIn(["waiting", "running"]), r.updatedAt.lt(new Date(Date.now() - DECIDED_KEPT_MS)))).deleteAndCount();
  await db.Job.where((j) => and(j.type.eq("plugin"), j.status.in(["done", "failed"]), j.finishedAt.lt(before))).deleteAndCount();
}
