import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { MIGRATIONS_TABLE } from "../backup/restore";
import { directUrl } from "../client";
import { SetupError } from "./error";
import { migrations, migrationSql } from "./migration-files";

// Brings the database to the schema of this version with the migrations in
// prisma/migrations. They only run forwards, and each one once. Each is one
// transaction (migrations.test.ts in the web app checks that), so one that
// fails leaves nothing behind.
// Which ones were done is in the table _prisma_migrations, as in every backup.

export async function migrate(): Promise<void> {
  const db = new Client({ connectionString: directUrl(), connectionTimeoutMillis: 5000 });
  try {
    await db.connect();
  } catch (e) {
    const setting = process.env.DATABASE_DIRECT_URL ? "DATABASE_DIRECT_URL" : "DATABASE_URL";
    // A database keeps the password it was made with, whatever a new .env says.
    if ((e as { code?: string }).code === "28P01") throw new SetupError(`The database refuses the password in ${setting}. It wants the one it was made with, from the .env of that time.`);
    throw new SetupError(`Can't reach the database in ${setting}. Is it running (pnpm db:up)?\n${(e as Error).message}`);
  }
  try {
    const { rows } = await db.query<{ version: string }>("SELECT current_setting('server_version') AS version");
    checkVersion(rows[0]!.version);
    // One at a time: several servers may start together.
    await db.query("SELECT pg_advisory_lock(hashtext('flawtrail-migrate'))");
    const applied = await applyMissing(db);
    console.log(applied.length ? `Updated the database: ${applied.join(", ")}.` : "The database is up to date.");
  } finally {
    await db.end();
  }
}

const NEWEST_TOO_OLD = 14;

/** The app's questions need a newer PostgreSQL than some servers have: "14.20 (Debian 14.20-1)", "9.6.24", "19beta1". */
export function checkVersion(version: string): void {
  if (parseInt(version) > NEWEST_TOO_OLD) return;
  throw new SetupError(`Flawtrail needs PostgreSQL ${NEWEST_TOO_OLD + 1} or newer, and this server has ${version}. Nothing was changed. Update PostgreSQL first. Until then, the version of Flawtrail that you had goes on working.`);
}

/** The migrations that a database doesn't have yet. Says which those were. */
export async function applyMissing(db: Client): Promise<string[]> {
  const known = (await db.query(`SELECT to_regclass('"_prisma_migrations"') IS NOT NULL AS there`)).rows[0].there;
  if (!known) {
    if (await isTaken(db)) throw new SetupError("This database has tables that Flawtrail's migrations didn't make. Nothing was changed. Give Flawtrail an empty database of its own.");
    await db.query(MIGRATIONS_TABLE);
  }
  const done = new Set((await db.query<{ name: string }>(`SELECT migration_name AS name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)).rows.map((r) => r.name));
  const missing = migrations().filter((name) => !done.has(name));
  for (const name of missing) await apply(db, name);
  return missing;
}

/** Whether something else lives here. What an extension of PostgreSQL brings along doesn't count. */
async function isTaken(db: Client): Promise<boolean> {
  const { rowCount } = await db.query(`
    SELECT 1 FROM pg_class c WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e') LIMIT 1`);
  return !!rowCount;
}

async function apply(db: Client, name: string): Promise<void> {
  try {
    await db.query("BEGIN");
    await db.query(migrationSql(name));
    await db.query(`INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at) VALUES ($1, '', $2, now())`, [randomUUID(), name]);
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK").catch(() => undefined);
    const { message, detail } = e as { message: string; detail?: string };
    throw new SetupError(
      `The database couldn't be updated.\n\n${name}: ${message}${detail ? `. ${detail}` : ""}\n\nThis step was undone. Nothing of it is in the database.\n\nWhat to do now: docs/OPERATIONS.md, "When an update fails".`,
    );
  }
}
