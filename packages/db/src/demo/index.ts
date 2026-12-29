import { isUsed } from "../backup/queue";
import { and, or } from "@prisma/orm-postgres/orm-client";
import type { Db } from "../client";
import { addAll, count, holds } from "../query";
import { addExamples } from "../seed/examples";
import { SetupError } from "../setup/error";
import { asIs, sql } from "../sql";
import { removeUnneededFiles } from "../storage";
import { demoResetEvery, demoResets } from "./state";

// Fills a demo, and empties it again every half hour. Only a database with a row in
// "Demo" is ever emptied. It gets that row here, while there is nothing in it that
// belongs to anybody.

/** Whoever began this long ago and didn't finish was stopped. */
const STUCK_MS = 5 * 60_000;
/** The database and the reports people made. Then it starts over early; the example data is a fraction of it. */
const TOO_BIG = 500 * 1024 * 1024;
/** Stays: what this is, how the services have been, and who is trying too often. */
const KEPT = ["_prisma_migrations", "Demo", "ServiceCheck", "BackupPlan", "Counter"];

/** `pnpm db:setup` with DEMO=true: makes an installation that nobody uses a demo, and fills it. */
export async function setUpDemo(db: Db): Promise<void> {
  demoResetEvery();
  if (!(await count(db.Demo))) {
    // Everything that anybody ever did here is an event. The first is the setup's own.
    const [events, own] = await Promise.all([count(db.ActivityEvent), count(db.ActivityEvent.where((e) => holds(e.metadata, { setup: true })))]);
    if (events > own || (await isUsed(db)) || (await count(db.System)) || (await count(db.Customer))) {
      throw new SetupError("DEMO is set, but this installation is in use. A demo lets everybody in and is emptied again and again, so it needs a database of its own. Nothing was changed.");
    }
    await addAll(db, "Demo", [{ id: "demo", startedAt: new Date(0) }], { skip: true });
  }
  if (await startOver(db, new Date(0))) console.log("The demo is filled.");
}

/**
 * `pnpm db:setup` without DEMO=true on a database that was a demo: it is an
 * ordinary installation from now on. Whoever walked in is out, and it can't be
 * emptied again by setting DEMO. Returns whether it was one.
 */
export async function endDemo(db: Db): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.UserSession.where({ method: "demo" }).deleteAndCount();
    return (await tx.Demo.where({ id: "demo" }).deleteAndCount()) > 0;
  });
}

/** Every few seconds, from every worker: starts over when it is time. Returns whether this one did. */
export async function startOverWhenDue(db: Db): Promise<boolean> {
  const [row] = await db.rows(sql`SELECT pg_database_size(current_database()) + (SELECT coalesce(sum("size"), 0) FROM "Asset")::bigint AS size`, { size: "bigint" });
  return startOver(db, row!.size > TOO_BIG ? new Date() : demoResets().last);
}

/** Empties a demo that was filled before that moment, or never quite, and fills it again. */
export async function startOver(db: Db, before: Date): Promise<boolean> {
  // Whoever changes the row does it.
  const mine = await db.Demo.where((d) => or(d.filledAt.lt(before), and(d.filledAt.isNull(), d.startedAt.lt(new Date(Date.now() - STUCK_MS))))).updateAndCount({ filledAt: null, startedAt: new Date() });
  if (!mine) return false;
  try {
    const files = await db.Asset.select("path").all();
    await empty(db);
    await removeUnneededFiles(files.map((f) => f.path));
    await addExamples(db, { passwordHash: null });
    // Nobody has a password, and the page that asks for one stays closed.
    await db.OrgSettings.where({ id: "org" }).updateFirst({ passwordLogin: false, passkeyLogin: false, updateCheck: false, pluginCatalog: false, timeAway: true, customerLetter: true });
    await db.Demo.where({ id: "demo" }).updateFirst({ filledAt: new Date() });
    return true;
  } catch (e) {
    await db.Demo.where({ id: "demo" }).updateFirst({ startedAt: new Date(0) }).catch(() => undefined);
    throw e;
  }
}

async function empty(db: Db): Promise<void> {
  const tables = await db.rows(sql`SELECT format('%I', tablename) AS name FROM pg_tables WHERE schemaname = current_schema() AND NOT tablename = ANY(${KEPT}::text[])`, { name: "text" });
  await db.transaction(async (tx) => {
    await tx.run(sql`SET LOCAL lock_timeout = '20s'`);
    await tx.run(sql`TRUNCATE ${asIs(tables.map((t) => t.name).join(", "))}`);
  });
}
