import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { directUrl } from "../client";
import { SetupError } from "./error";

// Brings the database to the schema of this version with the migrations in
// prisma/migrations. They only run forwards, and each one once. Each is one
// transaction (migrations.test.ts in the web app checks that), so one that
// fails leaves nothing behind.

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const folder = join(root, "prisma/migrations");
const cli = join(dirname(createRequire(import.meta.url).resolve("prisma/package.json")), "build/index.js");

function prismaCli(...args: string[]): { code: number; output: string } {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: "1", CHECKPOINT_DISABLE: "1" } });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`.replace(/^(?:Loaded Prisma config|Prisma schema loaded) from .*\n?/gm, "").trim();
  return { code: r.status ?? 1, output };
}

const sqlOf = (name: string) => join(folder, name, "migration.sql");
/** Without its own BEGIN and COMMIT, to be part of another transaction. */
export const migrationSql = (name: string): string => readFileSync(sqlOf(name), "utf8").replace(/^\s*(?:BEGIN|COMMIT);\s*$/gm, "");
export const migrations = (): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(sqlOf(d.name)))
    .map((d) => d.name)
    .sort();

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
    // One at a time: what another setup is still busy with would look cut off.
    await db.query("SELECT pg_advisory_lock(hashtext('flawtrail-migrate'))");
    await bringUpToDate(db);
  } finally {
    await db.end();
  }
}

async function bringUpToDate(db: Client): Promise<void> {
  const before = new Set(await done(db));
  // One that was cut off left nothing behind, so it can start again.
  await forgetUnfinished(db);
  const { code, output } = prismaCli("migrate", "deploy");
  // Prisma's code for tables without migrations.
  if (output.includes("P3005")) throw new SetupError("This database has tables that Flawtrail's migrations didn't make. Nothing was changed. Give Flawtrail an empty database of its own.");
  if (code) {
    const failed = await forgetUnfinished(db);
    const what = failed ? `${failed}: ${await reason(db, failed)}\n\nThis step was undone. Nothing of it is in the database.` : output;
    throw new SetupError(`The database couldn't be updated.\n\n${what}\n\nWhat to do now: docs/OPERATIONS.md, "When an update fails".`);
  }
  const applied = (await done(db)).filter((n) => !before.has(n));
  console.log(applied.length ? `Updated the database: ${applied.join(", ")}.` : "The database is up to date.");
}

const names = async (db: Client, where: string): Promise<string[]> => {
  const { rows } = await db.query(`SELECT to_regclass('"_prisma_migrations"') IS NOT NULL AS there`);
  if (!rows[0].there) return [];
  return (await db.query(`SELECT migration_name AS name FROM "_prisma_migrations" WHERE ${where} ORDER BY started_at`)).rows.map((r: { name: string }) => r.name);
};
const done = (db: Client) => names(db, "finished_at IS NOT NULL AND rolled_back_at IS NULL");

/** Takes the mark off a migration that didn't finish, so this version or the one before can go on. Says which it was. */
async function forgetUnfinished(db: Client): Promise<string | null> {
  const [name] = await names(db, "finished_at IS NULL AND rolled_back_at IS NULL");
  if (!name) return null;
  // Not through Prisma: it only knows the migrations of its own version.
  await db.query(`UPDATE "_prisma_migrations" SET rolled_back_at = now() WHERE migration_name = $1 AND finished_at IS NULL AND rolled_back_at IS NULL`, [name]);
  return name;
}

/** Why a migration fails. Prisma only reports that its transaction was aborted, so try it once more and undo it. */
async function reason(db: Client, name: string): Promise<string> {
  try {
    await db.query("BEGIN");
    await db.query(migrationSql(name));
    return "It works now, so something was in the way for a moment. Run this again.";
  } catch (e) {
    const { message, detail } = e as { message: string; detail?: string };
    return detail ? `${message}. ${detail}` : message;
  } finally {
    await db.query("ROLLBACK").catch(() => {});
  }
}
