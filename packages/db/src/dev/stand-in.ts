import type { Db, ModelName } from "../client";

// For tests: a database whose tables have what the test says, without PostgreSQL. Or a real one of which only some do.

type Rows = readonly object[];
/** One finished question or change: db.Job.where(a).select(b).first() is `first`, after `where` and `select`. */
export interface Asked {
  table: string;
  method: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args: any[];
  before: { method: string; args: unknown[] }[];
}
/** The rows of a table, or what works them out at every question. */
type Has = Rows | ((asked: Asked) => Rows | Promise<Rows>);
/** A list, or what does more with every question and change. */
type Log = Pick<Asked[], "push">;

const changed = (row: object, change: unknown) => (typeof change === "function" ? row : { ...row, ...(change as object) });
/** What ends a question, and what comes back. Nothing is ever really changed. */
const ENDS: Record<string, (rows: Rows, asked: Asked) => unknown> = {
  first: (rows) => rows[0] ?? null,
  all: (rows) => rows,
  aggregate: (rows, { before }) => (before.some((b) => b.method === "groupBy") ? rows : { n: rows.length }),
  create: (_, { args }) => ({ id: "new", ...args[0] }),
  createAll: (_, { args }) => args[0],
  createAndCount: (_, { args }) => args[0].length,
  upsert: (rows, { args }) => (rows[0] ? changed(rows[0], args[0].update) : args[0].create),
  updateFirst: (rows, { args }) => (rows[0] ? changed(rows[0], args[0]) : null),
  updateAll: (rows, { args }) => rows.map((r) => changed(r, args[0])),
  updateAndCount: (rows) => rows.length,
  deleteFirst: (rows) => rows[0] ?? null,
  deleteAll: (rows) => rows,
  deleteAndCount: (rows) => rows.length,
};

/** Filters written as { id } count, for the columns that a row has. One that is a function lets every row through. */
const matching = (rows: Rows, filter: unknown): Rows =>
  filter && typeof filter === "object" ? rows.filter((r) => Object.entries(filter).every(([k, v]) => !(k in r) || (r as Record<string, unknown>)[k] === v)) : rows;

function tableOf(table: string, has: Has, log: Log, before: Asked["before"] = []): object {
  return new Proxy({}, {
    get(_, method) {
      if (typeof method !== "string" || method === "then") return undefined;
      return (...args: unknown[]) => {
        if (!ENDS[method]) return tableOf(table, has, log, [...before, { method, args }]);
        const asked = { table, method, args, before };
        log.push(asked);
        return (async () => {
          let rows = typeof has === "function" ? await has(asked) : has;
          for (const b of before) if (b.method === "where") rows = matching(rows, b.args[0]);
          return ENDS[method]!(method === "first" ? matching(rows, args[0]) : rows, asked);
        })();
      };
    },
  });
}

/**
 * standIn({ User: [{ id: "a", name: "Kari" }] }): the other tables are empty, and SQL finds nothing. What was asked goes into `log`.
 * With `on`, everything that isn't mentioned is asked of that database.
 */
export function standIn(has: { [M in ModelName]?: Has }, { log = [], on }: { log?: Log; on?: Db } = {}): Db {
  const own: Record<string, unknown> = {
    rows: async () => [],
    run: async () => 0,
    transaction: (work: (tx: Db) => Promise<unknown>) => work(standIn(has, { log })),
  };
  if (on) for (const key of ["rows", "run"] as const) own[key] = on[key].bind(on);
  if (on) own.transaction = (work: (tx: Db) => Promise<unknown>, options?: object) => on.transaction((tx) => work(standIn(has, { log, on: tx })), options);
  return new Proxy({} as Db, {
    get(_, name) {
      if (typeof name !== "string" || name === "then") return undefined;
      return own[name] ?? (on && !(name in has) ? on[name as ModelName] : tableOf(name, has[name as ModelName] ?? [], log));
    },
  });
}
