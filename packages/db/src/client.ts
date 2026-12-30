import { query } from "@flawtrail/telemetry";
import type { ResultType } from "@prisma/orm-postgres/components/runtime";
import type { SqlMiddleware } from "@prisma/orm-postgres/family-runtime";
import type { CollectionRowOf, CreateInput, MutationUpdateInput } from "@prisma/orm-postgres/orm-client";
import postgres, { type PostgresClient, type PostgresTransactionContext, type PostgresTransactionOptions } from "@prisma/orm-postgres/runtime";
import { Client, Pool, type ClientConfig, type DatabaseError } from "pg";
import { contract, type Contract } from "./contract";
import { idsInClient } from "./ids";
import { bound, columnsOf, type Columns, type RowOf, type Sql } from "./sql";

type Connected = PostgresClient<Contract>;
type Tables = Connected["orm"]["public"];
/** The name of a model, as in schema.prisma. */
export type ModelName = keyof Tables & string;
export const modelNames = Object.keys(contract.domain.namespaces.public.models) as ModelName[];

/** A whole row, without what it points at. */
export type Row<M extends ModelName> = CollectionRowOf<Tables[M]>;
/** What a new row takes, and what a change to one can say. */
export type New<M extends ModelName> = CreateInput<Contract, M>;
export type Change<M extends ModelName> = MutationUpdateInput<Contract, M>;
export type { ResultType };

/**
 * The database, or a transaction in it: whoever takes a `Db` works in both.
 * Every table is on it by its name: db.Finding.where({ id }).first().
 */
export type Db = Tables & {
  /** Rows of SQL, and what is in each column: db.rows(sql`SELECT count(*)::int AS n FROM "User"`, { n: "int" }). */
  rows<C extends Columns>(query: Sql, columns: C): Promise<RowOf<C>[]>;
  /** SQL without an answer. Says how many rows it changed. */
  run(query: Sql): Promise<number>;
  /** All of it or nothing. Everything in it has to go through the one it hands out. In a transaction it is a part that can be undone by itself, in the time that the whole has. */
  transaction<T>(work: (tx: Db) => Promise<T>, options?: PostgresTransactionOptions): Promise<T>;
};

declare global {
  // eslint-disable-next-line no-var
  var __flawtrailDb: { client: Connected; pool: Pool } | undefined;
}

/** A dead PostgreSQL should fail fast, not hang. Waiting for a free connection may take longer: fifty screenshots at once need one each. */
const CONNECT = 5_000;
const WAIT = 15_000;

class QuickClient extends Client {
  constructor(config?: ClientConfig) {
    // Only here: this file is also read where there is no database, such as while the app is built.
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    super({ ...config, connectionString, connectionTimeoutMillis: CONNECT });
    // About a row that it refuses, PostgreSQL also says what is in it. Errors end up in logs, and that doesn't belong there.
    this.connection.on("errorMessage", (e: DatabaseError) => Object.assign(e, { detail: undefined, where: undefined }));
  }
}

/** Every query is a step in the trace of whatever asked for it (docs/MONITORING.md). */
const traced: SqlMiddleware = {
  name: "trace",
  beforeEncode({ sql, ast }, ctx) {
    const table = "from" in ast ? ast.from : "table" in ast ? ast.table : null;
    ctx.state("trace").end = query(table && "name" in table ? `${ast.kind} ${table.name}` : "sql", sql);
  },
  activityEnded: async (_, { outcome }, ctx) => (ctx.state("trace").end as ReturnType<typeof query>)?.(outcome === "failed"),
};

function open() {
  const pool = new Pool({
    connectionTimeoutMillis: WAIT,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    Client: QuickClient,
    // PostgreSQL 18 and older would compile the longer queries first, which takes longer than running them. Hash tables that
    // several processes share lie in /dev/shm, and a container has 64 MB of that: a large inventory fails there. They aren't faster. 16 MB
    // for each keeps them in memory: with PostgreSQL's 4, counting what runs on 500,000 hosts writes files on the way.
    onConnect: (c) => c.query("SET jit = off; SET enable_parallel_hash = off; SET work_mem = '16MB'").then(() => undefined),
  });
  // One that breaks while nobody uses it. The next one is new; without this the process would end.
  pool.on("error", () => undefined);
  // Our steps make the tables (setup/migrate.ts), so there is no signature of Prisma's to look for.
  const client = postgres({ contract, extensions: [idsInClient], pg: pool, verifyContractSignature: false, middleware: [traced], transactionOptions: { timeout: 5_000 } });
  return { client, pool };
}
/** Made at the first use. Survives reloads in development. */
const connected = () => (globalThis.__flawtrailDb ??= open());

type On = Connected | PostgresTransactionContext<Contract>;
const raw = (on: On, { strings, values }: Sql) => on.raw.sql(Object.assign([...strings], { raw: strings }), ...values.map(bound));

/** The same for the client and for a transaction in it. */
class Handle {
  constructor(private readonly get: () => On) {}
  tables(): Tables {
    return this.get().orm.public;
  }
  async rows<C extends Columns>(query: Sql, columns: C): Promise<RowOf<C>[]> {
    const on = this.get();
    return (await on.query(raw(on, query).returnsRow(columnsOf(columns)).build())) as RowOf<C>[];
  }
  async run(query: Sql): Promise<number> {
    const on = this.get();
    return (await on.execute(raw(on, query).affectedCount().build())).affectedRows;
  }
  transaction<T>(work: (tx: Db) => Promise<T>, options?: PostgresTransactionOptions): Promise<T> {
    const on = this.get();
    const run = (tx: PostgresTransactionContext<Contract>) => work(handle(() => tx));
    return "close" in on ? on.transaction(run, options) : on.transaction(run);
  }
}
for (const name of modelNames) Object.defineProperty(Handle.prototype, name, { get(this: Handle) { return this.tables()[name]; } });
const handle = (get: ConstructorParameters<typeof Handle>[0]) => new Handle(get) as unknown as Db;

export const db: Db = handle(() => connected().client);

/** Lets go of every connection, so a command can end. */
export async function closeDb(): Promise<void> {
  const open = globalThis.__flawtrailDb;
  globalThis.__flawtrailDb = undefined;
  await open?.client.close();
  await open?.pool.end();
}

/**
 * For what a connection pooler such as PgBouncer can't pass on: listening to the other
 * servers, migrations and backups. The same as DATABASE_URL when there is none in between.
 */
export const directUrl = (): string => process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL || "";
