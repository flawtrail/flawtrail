import type { Contract, CodecTypes } from "./generated/contract";
import { param, type PostgresClient } from "@prisma/orm-postgres/runtime";

// SQL as it is, for what the tables on `db` can't say. Every ${value} is sent on its own, never as part of the text;
// another sql`…` in it becomes part of it.

export class Sql {
  constructor(
    readonly strings: readonly string[],
    readonly values: unknown[],
  ) {}
  /** With $1, $2 …, so that a connection of pg takes it as well: client.query(sql`…`). Not for dates, which pg writes in local time. */
  get text(): string {
    return this.strings.reduce((all, part, i) => `${all}$${i}${part}`);
  }
}

export function sql(strings: TemplateStringsArray | readonly string[], ...values: unknown[]): Sql {
  const text = [strings[0]!];
  const all: unknown[] = [];
  values.forEach((value, i) => {
    const after = strings[i + 1]!;
    if (value instanceof Sql) {
      text[text.length - 1] += value.strings[0]!;
      text.push(...value.strings.slice(1));
      all.push(...value.values);
      text[text.length - 1] += after;
    } else {
      all.push(value);
      text.push(after);
    }
  });
  return new Sql(text, all);
}

/** Names, numbers and other words that can't be a value. Never with something a person typed. */
export const asIs = (text: string): Sql => new Sql([text], []);
export const joined = (parts: readonly Sql[], by: string): Sql => parts.reduce((all, part, i) => (i ? sql`${all}${asIs(by)}${part}` : part), asIs(""));

/** What can be in a column of an answer, and what it is here. With a ? it can be null. */
const KINDS = {
  text: "pg/text@1",
  int: "pg/int4@1",
  bigint: "pg/int8@1",
  float: "pg/float8@1",
  bool: "pg/bool@1",
  /** A timestamp without a time zone, as in our tables. */
  date: "pg/timestamp-date@1",
  json: "pg/jsonb@1",
  bytes: "pg/bytea@1",
} as const satisfies Record<string, keyof CodecTypes>;
type Kind = keyof typeof KINDS;
export type Columns = Readonly<Record<string, Kind | `${Kind}?`>>;
type ValueOf<K> = K extends Kind ? CodecTypes[(typeof KINDS)[K]]["output"] : K extends `${infer N extends Kind}?` ? CodecTypes[(typeof KINDS)[N]]["output"] | null : never;
export type RowOf<C extends Columns> = { [K in keyof C]: ValueOf<C[K]> };

export const columnsOf = (columns: Columns) =>
  Object.fromEntries(Object.entries(columns).map(([name, kind]) => [name, { codecId: KINDS[kind.replace("?", "") as Kind], nullable: kind.endsWith("?") }]));

type InSql = Parameters<PostgresClient<Contract>["raw"]["sql"]>[1];
/** A condition of Prisma's. It speaks of one table by its name, so it only gets into SQL together with that table: only() in query.ts. */
export class Rule {
  constructor(readonly condition: InSql) {}
}

/** A value with its type, where Prisma can't tell it from the value alone. */
export function bound(value: unknown): InSql {
  if (value instanceof Rule) return value.condition;
  if (value === null) return param(null, { codecId: KINDS.text });
  if (value instanceof Date) return param(value, { codecId: KINDS.date });
  if (value instanceof Uint8Array) return param(value, { codecId: KINDS.bytes });
  if (Array.isArray(value)) return param(value.map(inList), { codecId: typeof value[0] === "number" ? KINDS.int : KINDS.text });
  if (typeof value === "bigint") return param(value, { codecId: KINDS.bigint });
  if (typeof value === "number" && !Number.isInteger(value)) return param(value, { codecId: KINDS.float });
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  throw new TypeError(`SQL can't take this value: ${value === undefined ? "undefined" : typeof value}. Json goes in as text: \${JSON.stringify(x)}::jsonb`);
}
/** In a list, pg would write a date in local time. */
const inList = (value: unknown) => (value instanceof Date ? value.toISOString() : value);
