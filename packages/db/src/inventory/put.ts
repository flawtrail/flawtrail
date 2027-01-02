import type { Db, ModelName } from "../client";
import { asIs, joined, sql } from "../sql";

// Adding or changing thousands of rows in one statement: they go as one Json text, and PostgreSQL makes
// rows of it. addAll() (query.ts) can't change those that are there.

export type Column = "text" | "text[]" | "jsonb" | "boolean" | "integer" | "float8" | "timestamp";
type Columns = Readonly<Record<string, Column>>;

const named = (name: string) => asIs(`"${name}"`);

/**
 * INSERT … ON CONFLICT. `on` is what makes a row the same one, `change` what it gets from the new one; without `change`
 * a row that is there stays as it is. In a jsonb column nothing is Json's null, unless `nullable` names it.
 * Names come from the code around here, never from anybody who types.
 */
export async function put(db: Db, table: ModelName, columns: Columns, rows: readonly Record<string, unknown>[], on: readonly string[], change: readonly string[] = [], nullable: readonly string[] = []): Promise<number> {
  if (!rows.length) return 0;
  const names = Object.keys(columns);
  const value = (name: string) => (columns[name] === "jsonb" && !nullable.includes(name) ? sql`COALESCE(x.${named(name)}, 'null'::jsonb)` : sql`x.${named(name)}`);
  let changed = 0;
  // A statement can't change a row twice, and a very long one keeps others waiting.
  for (let i = 0; i < rows.length; i += 5000) {
    changed += await db.run(sql`
      INSERT INTO ${named(table)} (${joined(names.map(named), ", ")})
      SELECT ${joined(names.map(value), ", ")}
      FROM jsonb_to_recordset(${JSON.stringify(rows.slice(i, i + 5000))}::jsonb) AS x(${joined(names.map((n) => asIs(`"${n}" ${columns[n]}`)), ", ")})
      ON CONFLICT (${joined(on.map(named), ", ")}) ${change.length ? sql`DO UPDATE SET ${joined(change.map((c) => sql`${named(c)} = EXCLUDED.${named(c)}`), ", ")}` : asIs("DO NOTHING")}`);
  }
  return changed;
}

/** Changes rows by their id: only the columns that are named. */
export async function change(db: Db, table: ModelName, columns: Columns, rows: readonly Record<string, unknown>[], nullable: readonly string[] = []): Promise<void> {
  if (!rows.length) return;
  const names = Object.keys(columns);
  const value = (name: string) => (columns[name] === "jsonb" && !nullable.includes(name) ? sql`COALESCE(x.${named(name)}, 'null'::jsonb)` : sql`x.${named(name)}`);
  await db.run(sql`
    UPDATE ${named(table)} AS t SET ${joined(names.map((n) => sql`${named(n)} = ${value(n)}`), ", ")}
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(id text, ${joined(names.map((n) => asIs(`"${n}" ${columns[n]}`)), ", ")}) WHERE t.id = x.id`);
}
