import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { vi } from "vitest";
import { asIs, sql, there } from "@flawtrail/db";
import type { H3Event } from "h3";

// Endpoints without the web: everything they use of the server, and who asks. They are asked by the path of their file.

const SERVER = join(import.meta.dirname, "../server");
export interface Asking { as: string; query?: Record<string, unknown>; body?: unknown; id?: string; params?: Record<string, string> }

vi.stubEnv("SECRETS_KEY", "test-secret-key-that-is-long-enough-123");
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(join(SERVER, "utils")))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(SERVER, "utils", f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");

/** What they recorded in the audit log. */
export const told = vi.fn();
export const account = async (id: string) => accountOf(there(await db.User.where({ id }).with(ACCOUNT).first()));
vi.stubGlobal("requireUser", (e: Asking) => account(e.as));
vi.stubGlobal("readBody", async (e: Asking) => e.body);
vi.stubGlobal("readValid", async (e: Asking, schema: { parse: (v: unknown) => unknown }) => schema.parse(e.body ?? {}));
vi.stubGlobal("queryValid", (e: Asking, schema: { parse: (v: unknown) => unknown }) => schema.parse(e.query ?? {}));
vi.stubGlobal("param", (e: Asking, name = "id") => (name === "id" ? e.id : e.params?.[name]));
vi.stubGlobal("recordActivity", async (_: unknown, a: unknown) => told(a));
vi.stubGlobal("collabRooms", { recheck: async () => {} });

/** Asks an endpoint, with whatever it answers. */
export const ask = async (path: string, e: Asking): Promise<any> => ((await import(/* @vite-ignore */ join(SERVER, "api", `${path}.ts`))).default as (e: H3Event) => Promise<unknown>)(e as unknown as H3Event);

/** An empty database, for tests that have one of their own. */
export async function emptied() {
  told.mockReset();
  const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
  await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
}
