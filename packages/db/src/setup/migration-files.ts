import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The migrations as files, for whoever needs their SQL: the setup, a restore, and
// unlocking an engagement that an older version locked away.

let found: string | null = null;
/** prisma/migrations, from this file or from a bundle of the worker (scripts/bundle.mjs). */
export function folder(): string {
  if (found) return found;
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    for (const at of ["prisma/migrations", "packages/db/prisma/migrations"]) if (existsSync(join(dir, at, "migration_lock.toml"))) return (found = join(dir, at));
    if (dir === dirname(dir)) throw new Error("The folder packages/db/prisma/migrations isn't there.");
  }
}

const sqlOf = (name: string) => join(folder(), name, "migration.sql");
/** Without its own BEGIN and COMMIT, to be part of another transaction. */
export const migrationSql = (name: string): string => readFileSync(sqlOf(name), "utf8").replace(/^\s*(?:BEGIN|COMMIT);\s*$/gm, "");
export const migrations = (): string[] =>
  readdirSync(folder(), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(sqlOf(d.name)))
    .map((d) => d.name)
    .sort();
