import { pipeline } from "node:stream/promises";
import { Client } from "pg";
import { from as copyFrom } from "pg-copy-streams";
import { directUrl } from "../client";
import { AssetError } from "../files/error";
import { places, type Places } from "../files/places";
import { opened } from "../files/seal";
import { migrationSql, migrations } from "../setup/migration-files";
import { BackupError } from "./error";
import { copySql, quoted } from "./make";
import type { BackupPlace } from "./place";
import { readRows, readUpload, type Contents } from "./read";

// Puts a backup back. The database is replaced in one transaction: it is either
// all there afterwards, or as it was before. It gets the version it had then,
// and is brought up to date the usual way. Only for whoever runs the server.

const AT_ONCE = 4;

/** Everything a version of Flawtrail ever made, and nothing that belongs to somebody else. */
function ourTables(): string[] {
  const names = new Set(["_prisma_migrations"]);
  for (const m of migrations()) for (const [, table] of migrationSql(m).matchAll(/(?:CREATE (?:UNLOGGED )?TABLE(?: IF NOT EXISTS)?|RENAME TO)\s+"([^"]+)"/g)) names.add(table!);
  return [...names];
}

export const MIGRATIONS_TABLE = `CREATE TABLE "_prisma_migrations" (
  "id" VARCHAR(36) PRIMARY KEY NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL,
  "logs" TEXT,
  "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0
)`;

async function connected<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: directUrl(), connectionTimeoutMillis: 5000 });
  db.on("error", () => undefined);
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end().catch(() => undefined);
  }
}

/** What a restore would replace, or null when nobody has used this installation yet. */
export const inUse = (): Promise<{ accounts: number; findings: number; engagements: number } | null> =>
  connected(async (db) => {
    const { rows } = await db.query(`SELECT to_regclass('"User"') IS NOT NULL AS there`);
    if (!rows[0].there) return null;
    // The first administrator, who hasn't signed in yet, isn't somebody.
    const { people, ...counts } = (await db.query(`SELECT (SELECT count(*) FROM "User" WHERE kind = 'human' AND NOT "passwordOnce")::int AS people, (SELECT count(*) FROM "User")::int AS accounts, (SELECT count(*) FROM "Finding")::int AS findings, (SELECT count(*) FROM "Engagement")::int AS engagements`)).rows[0];
    return people || counts.findings || counts.engagements ? counts : null;
  });

/** Throws when something still uses the database: it would go on writing what it remembers from before. */
export const mustBeAlone = (): Promise<void> =>
  connected(async (db) => {
    for (let tries = 1; ; tries++) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND backend_type = 'client backend' AND pid <> pg_backend_pid()`);
      if (!rows[0].n) return;
      if (tries === 5) throw new BackupError("Something still uses the database. Stop the app and the worker first.");
      await new Promise((r) => setTimeout(r, 500));
    }
  });

/** Throws when a newer version changed this database: its tables would be left behind, and be in the way of the next update. */
export const mustBeEmptyOrOurs = (): Promise<void> =>
  connected(async (db) => {
    if (!(await db.query(`SELECT to_regclass('"_prisma_migrations"') IS NOT NULL AS there`)).rows[0].there) return;
    const known = new Set(migrations());
    const { rows } = await db.query<{ name: string }>(`SELECT migration_name AS name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`);
    if (rows.some((r) => !known.has(r.name))) throw new BackupError('A newer version has changed this database, and this one doesn\'t know all that is in it. Start with an empty database: docs/OPERATIONS.md, "When an update fails".');
  });

/** Throws when this version doesn't know the one the backup is from. */
export function mustBeKnown(contents: Contents): void {
  const known = new Set(migrations());
  if (contents.migrations.some((m) => !known.has(m))) throw new BackupError("This backup was made by a newer version. Install that version or a later one first.");
}

export const restoreDatabase = (place: BackupPlace, path: string, contents: Contents): Promise<void> =>
  connected(async (db) => {
    await db.query("BEGIN");
    try {
      // Not while an update is changing the same tables.
      await db.query("SELECT pg_advisory_xact_lock(hashtext('flawtrail-migrate'))");
      const ours = ourTables();
      for (const t of ours) await db.query(`DROP TABLE IF EXISTS ${quoted(t)} CASCADE`);
      await db.query(MIGRATIONS_TABLE);
      for (const m of contents.migrations) await db.query(migrationSql(m));
      // A migration can add rows of its own. The backup has those already.
      const { rows } = await db.query<{ name: string }>(`SELECT relname AS name FROM pg_class WHERE relkind = 'r' AND relnamespace = current_schema()::regnamespace AND relname = ANY($1)`, [ours]);
      await db.query(`TRUNCATE ${rows.map((r) => quoted(r.name)).join(", ")}`);

      // The order of the tables doesn't matter this way, and every reference is checked when they come back.
      const references = (
        await db.query<{ table: string; name: string; what: string }>(
          `SELECT c.conrelid::regclass::text AS table, c.conname AS name, pg_get_constraintdef(c.oid) AS what
           FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid WHERE c.contype = 'f' AND t.relnamespace = current_schema()::regnamespace AND t.relname = ANY($1)`,
          [ours],
        )
      ).rows;
      for (const r of references) await db.query(`ALTER TABLE ${r.table} DROP CONSTRAINT ${quoted(r.name)}`);
      await readRows(place, path, contents, async (table, tableRows) => {
        const into = db.query(copyFrom(copySql(table, "FROM STDIN")));
        await pipeline(tableRows, into);
        if (into.rowCount !== table.rows) throw new BackupError(`The database took ${into.rowCount} of ${table.rows} rows for ${table.name}. Nothing was changed.`);
      });
      for (const r of references) await db.query(`ALTER TABLE ${r.table} ADD CONSTRAINT ${quoted(r.name)} ${r.what}`);
      await db.query("COMMIT");
      await db.query("ANALYZE").catch(() => undefined);
    } catch (e) {
      await db.query("ROLLBACK").catch(() => undefined);
      throw e;
    }
  });

export interface RestoredUploads {
  copied: number;
  /** Already where they belong. */
  there: number;
  missing: string[];
}

/** Puts back the uploads that aren't where they belong, or are damaged there. Can be stopped and started again. */
export async function restoreUploads(place: BackupPlace, contents: Contents, to: Places = places(), onProgress: (done: number, all: number) => void = () => undefined): Promise<RestoredUploads> {
  const result: RestoredUploads = { copied: 0, there: 0, missing: [] };
  let done = 0;
  const todo = contents.uploads.values();
  const work = async () => {
    for (const path of todo) {
      const now = await to.main.read(path);
      if (now && opened(path, now)) result.there++;
      else {
        const stored = await readUpload(place, path);
        if (stored) {
          await to.main.write(path, stored);
          result.copied++;
        } else result.missing.push(path);
      }
      onProgress(++done, contents.uploads.length);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return result;
}

/** The uploads of a backup that can't be read from it. Reads every one of them. */
export async function badUploads(place: BackupPlace, contents: Contents, onProgress: (done: number, all: number) => void = () => undefined): Promise<string[]> {
  const bad: string[] = [];
  let done = 0;
  const todo = contents.uploads.values();
  const work = async () => {
    for (const path of todo) {
      const stored = await readUpload(place, path).catch((e) => {
        if (e instanceof AssetError && e.status !== 503) return null;
        throw e;
      });
      if (!stored) bad.push(path);
      onProgress(++done, contents.uploads.length);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return bad;
}
