import type { PluginJob } from "@flawtrail/db";
import { activePlugin } from "../../../utils/plugins/active";
import { PluginError, runPlugin } from "../../../utils/plugins/run";

// The worker starts a plugin for an event or a schedule (apps/worker/src/
// plugins.ts). The token is good for this one job, and the job has to be one
// the worker is working on.
export default defineEventHandler(async (event) => {
  const id = param(event);
  if (verifyToken(/^Bearer (\S+)$/.exec(getHeader(event, "authorization") ?? "")?.[1] ?? null) !== `plugin-job:${id}`) throw createError({ statusCode: 401, statusMessage: "Only the worker can do this." });
  const job = await prisma.job.findFirst({ where: { id, type: "plugin", status: "running" }, select: { payload: true } });
  if (!job) notFound("That job");
  const { pluginId, kind, name, input } = job.payload as unknown as PluginJob;
  const plugin = await activePlugin(pluginId);
  const m = plugin?.package.manifest;
  // Turned off or changed since it was queued: nothing to do any more.
  if (!plugin || !m || !(kind === "event" ? (m.events as string[]).includes(name) : m.schedules.some((s) => s.id === name))) return { ok: true, skipped: true };

  const turn = { pluginId_name: { pluginId, name } };
  const last = kind === "schedule" ? ((await prisma.pluginSchedule.findUnique({ where: turn }))?.lastRunAt ?? null) : null;
  const started = new Date();
  try {
    await runPlugin(plugin, { kind, name, input: kind === "event" ? input : { last: last?.toISOString() ?? null }, person: null, event: null });
  } catch (e) {
    if (e instanceof PluginError) return { ok: false, error: e.message, again: e.again };
    throw e;
  }
  // Only a turn that worked counts, so the next one picks up what this one missed.
  if (kind === "schedule") await prisma.pluginSchedule.updateMany({ where: { pluginId, name }, data: { lastRunAt: started } });
  return { ok: true };
});
