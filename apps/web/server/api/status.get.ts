import { SERVICES, SERVICE_KEYS, STATUS_DAYS, serviceState } from "@flawtrail/core";
import { backupPlan, commandLine, filesToMove } from "@flawtrail/db";
import { checksPlugins, spellingServer } from "../utils/checked";

const DAY = 86_400_000;

// How each service is doing and how it did on each of the last days, with
// the job queue. For administrators: it names what the installation runs on.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const today = new Date(new Date().toISOString().slice(0, 10)).getTime();
  const from = new Date(today - (STATUS_DAYS - 1) * DAY);

  const [{ emailEnabled }, backups, plugins] = await Promise.all([orgSettings(), backupPlan(prisma), checksPlugins()]);
  /** What can be turned off again. Its old readings mean nothing then. */
  const unused = new Set<string>([!backups?.plan.place && !backups?.plan.problem && "backup", !plugins && "plugins", !spellingServer() && "spelling"].filter((k) => k !== false));
  // Email is only there to go wrong while it is on.
  const keys = SERVICE_KEYS.filter((key) => key !== "email" || emailEnabled);
  const [last, days, queue, failed, oldest, toMove, good] = await Promise.all([
    Promise.all(keys.map((service) => prisma.serviceCheck.findFirst({ where: { service }, orderBy: { at: "desc" } }))),
    prisma.$queryRaw<{ service: string; day: string; ok: number; total: number }[]>`
      SELECT service, to_char(at, 'YYYY-MM-DD') AS day, count(*) FILTER (WHERE ok)::int AS ok, count(*)::int AS total
      FROM "ServiceCheck" WHERE at >= ${from} GROUP BY 1, 2`,
    prisma.job.groupBy({ by: ["status"], where: { status: { in: ["queued", "running"] } }, _count: true }),
    prisma.job.count({ where: { status: "failed", finishedAt: { gte: new Date(Date.now() - DAY) } } }),
    prisma.job.findFirst({ where: { status: "queued", runAfter: { lte: new Date() } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    // When the storage itself is wrong, its own line says so.
    filesToMove().catch(() => false),
    prisma.backup.findFirst({ where: { status: "done" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  const byDay = new Map(days.map((d) => [`${d.service} ${d.day}`, d]));
  const count = (status: string) => queue.find((q) => q.status === status)?._count ?? 0;

  return {
    services: keys.map((key, i) => {
      const reading = unused.has(key) ? null : (last[i] ?? null);
      const history = Array.from({ length: STATUS_DAYS }, (_, n) => {
        const day = new Date(from.getTime() + n * DAY).toISOString().slice(0, 10);
        const d = byDay.get(`${key} ${day}`);
        return { day, ok: d?.ok ?? 0, total: d?.total ?? 0 };
      });
      return {
        key,
        label: SERVICES[key].label,
        description: SERVICES[key].description,
        state: serviceState(reading),
        ms: reading?.ms ?? null,
        error: reading?.error ?? null,
        checkedAt: reading?.at.toISOString() ?? null,
        history,
      };
    }),
    jobs: { queued: count("queued"), running: count("running"), failedToday: failed, waitingSince: oldest?.createdAt.toISOString() ?? null },
    lastBackup: good?.finishedAt?.toISOString() ?? null,
    /** The command that moves files from the folder to the bucket, while there are any. */
    moveFiles: toMove ? commandLine("files:move") : null,
  };
});
