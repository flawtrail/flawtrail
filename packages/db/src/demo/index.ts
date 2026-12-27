import { isUsed, lastTime } from "../backup/queue";
import type { PrismaClient } from "../generated/client";
import { addExamples } from "../seed/examples";
import { SetupError } from "../setup/error";
import { removeUnneededFiles } from "../storage";
import { demoResetAt } from "./state";

// Fills a demo, and empties it again every night. Only a database with a row in
// "Demo" is ever emptied. It gets that row here, while there is nothing in it that
// belongs to anybody.

/** Whoever began this long ago and didn't finish was stopped. */
const STUCK_MS = 5 * 60_000;
/** The database and the reports people made. Then it starts over before the night; the example data is a fraction of it. */
const TOO_BIG = 500 * 1024 * 1024;
/** Stays: what this is, how the services have been, and who is trying too often. */
const KEPT = ["_prisma_migrations", "Demo", "ServiceCheck", "BackupPlan", "Counter"];

/** `pnpm db:setup` with DEMO=true: makes an installation that nobody uses a demo, and fills it. */
export async function setUpDemo(prisma: PrismaClient): Promise<void> {
  demoResetAt();
  if (!(await prisma.demo.count())) {
    // Everything that anybody ever did here is an event. The first is the setup's own.
    const [events, own] = await Promise.all([prisma.activityEvent.count(), prisma.activityEvent.count({ where: { metadata: { path: ["setup"], equals: true } } })]);
    if (events > own || (await isUsed(prisma)) || (await prisma.system.count()) || (await prisma.customer.count())) {
      throw new SetupError("DEMO is set, but this installation is in use. A demo lets everybody in and is emptied every night, so it needs a database of its own. Nothing was changed.");
    }
    await prisma.demo.createMany({ data: { startedAt: new Date(0) }, skipDuplicates: true });
  }
  if (await startOver(prisma, new Date(0))) console.log("The demo is filled.");
}

/**
 * `pnpm db:setup` without DEMO=true on a database that was a demo: it is an
 * ordinary installation from now on. Whoever walked in is out, and it can't be
 * emptied again by setting DEMO. Returns whether it was one.
 */
export async function endDemo(prisma: PrismaClient): Promise<boolean> {
  const [{ count }] = await prisma.$transaction([prisma.demo.deleteMany(), prisma.userSession.deleteMany({ where: { method: "demo" } })]);
  return count > 0;
}

/** Once a minute, from every worker: starts over when it is time. Returns whether this one did. */
export async function startOverWhenDue(prisma: PrismaClient): Promise<boolean> {
  const [{ size }] = await prisma.$queryRaw<[{ size: bigint }]>`SELECT pg_database_size(current_database()) + (SELECT coalesce(sum("size"), 0) FROM "Asset")::bigint AS size`;
  return startOver(prisma, size > TOO_BIG ? new Date() : lastTime(demoResetAt()));
}

/** Empties a demo that was filled before that moment, or never quite, and fills it again. */
export async function startOver(prisma: PrismaClient, before: Date): Promise<boolean> {
  // Whoever changes the row does it.
  const { count } = await prisma.demo.updateMany({
    where: { OR: [{ filledAt: { lt: before } }, { filledAt: null, startedAt: { lt: new Date(Date.now() - STUCK_MS) } }] },
    data: { filledAt: null, startedAt: new Date() },
  });
  if (!count) return false;
  try {
    const files = await prisma.asset.findMany({ select: { path: true } });
    await empty(prisma);
    await removeUnneededFiles(files.map((f) => f.path));
    await addExamples(prisma, { passwordHash: null });
    // Nobody has a password, and the page that asks for one stays closed.
    await prisma.orgSettings.update({ where: { id: "org" }, data: { passwordLogin: false, passkeyLogin: false, updateCheck: false, pluginCatalog: false, timeAway: true, customerLetter: true } });
    await prisma.demo.updateMany({ data: { filledAt: new Date() } });
    return true;
  } catch (e) {
    await prisma.demo.updateMany({ data: { startedAt: new Date(0) } }).catch(() => undefined);
    throw e;
  }
}

async function empty(prisma: PrismaClient): Promise<void> {
  const tables = await prisma.$queryRaw<{ name: string }[]>`SELECT format('%I', tablename) AS name FROM pg_tables WHERE schemaname = current_schema() AND NOT tablename = ANY(${KEPT})`;
  await prisma.$transaction([prisma.$executeRaw`SET LOCAL lock_timeout = '20s'`, prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => t.name).join(", ")}`)]);
}
