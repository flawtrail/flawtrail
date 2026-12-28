import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPostgresControlClient } from "@prisma/orm-postgres/control";
import { Client, escapeIdentifier } from "pg";
import { directUrl } from "../client";
import { contract } from "../contract";
import { idsInSchema } from "../ids";
import { applyMissing } from "../setup/migrate";

// Whether a database is what prisma/schema.prisma says, and what it lacks. Only for
// development: an installation is brought up to date by the migrations alone, and
// something that somebody added to theirs is no reason for it to stop.

async function asked<T>(url: string, ask: (client: ReturnType<typeof createPostgresControlClient>) => Promise<T>): Promise<T> {
  const client = createPostgresControlClient({ connection: url, extensions: [idsInSchema] });
  await client.connect();
  try {
    return await ask(client);
  } finally {
    await client.close();
  }
}

/** What is different in a database, a line each. Nothing when it is just like the schema. */
export const differences = (url: string): Promise<string[]> =>
  asked(url, async (client) => {
    const found = await client.schemaVerify({ contract, strict: true });
    return found.schema.issues.map((i) => `${i.path.slice(2).join(" → ")}: ${i.explanation?.text ?? (i.expected ? "It isn't in the database." : "It isn't in the schema.")}`);
  });

export interface Plan {
  statements: string[];
  /** What would be gone with it. */
  lost: string[];
  /** New columns that can't be empty, and what the rows there are get in them. */
  filled: { field: string; value: string }[];
}

/** The SQL that would make a database like the schema. It isn't run. */
export async function planFor(url: string): Promise<Plan> {
  // Prisma looks for migrations of its own kind, and there are none.
  const none = await mkdtemp(join(tmpdir(), "flawtrail-steps-"));
  try {
    return await asked(url, async (client) => {
      const r = await client.dbUpdate({ mode: "plan", contract, migrationsDir: none, invocation: { cwd: process.cwd(), configPath: undefined, dbGiven: true }, answerQuestions: async () => [] });
      if (!r.ok) throw new Error(JSON.stringify(r.failure, null, 2));
      return {
        // Without the name of the schema: a locked engagement is opened in one of its own (lock/rows.ts).
        statements: r.value.plan.preview?.statements.map((s) => s.text.replaceAll('"public".', "")) ?? [],
        lost: r.value.dataLoss.map((d) => d.label),
        filled: r.value.temporaryValues.map(({ field, value }) => ({ field, value })),
      };
    });
  } finally {
    await rm(none, { recursive: true, force: true });
  }
}

/** A database made by all migrations and nothing else, next to the one in .env, for as long as the work takes. */
export async function withFreshDatabase<T>(suffix: `_${string}`, work: (url: string) => Promise<T>): Promise<T> {
  const url = new URL(directUrl());
  const beside = new Client({ connectionString: url.href });
  url.pathname += suffix;
  const name = escapeIdentifier(decodeURIComponent(url.pathname.slice(1)));
  await beside.connect();
  try {
    await beside.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await beside.query(`CREATE DATABASE ${name}`);
    const db = new Client({ connectionString: url.href });
    await db.connect();
    try {
      await applyMissing(db);
    } finally {
      await db.end();
    }
    return await work(url.href);
  } finally {
    await beside.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => undefined);
    await beside.end();
  }
}
