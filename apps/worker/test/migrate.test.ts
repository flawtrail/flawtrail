import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { differences, planFor, withFreshDatabase } from "../../../packages/db/src/dev/schema";
import { SetupError } from "../../../packages/db/src/setup/error";
import { applyMissing, checkVersion, migrate } from "../../../packages/db/src/setup/migrate";
import * as files from "../../../packages/db/src/setup/migration-files";

// The migrations and what runs them, against a real PostgreSQL: they make what
// prisma/schema.prisma says, and one that fails leaves nothing behind.

const testDb = process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/** Steps that aren't in the folder, after the ones that are. */
const more = new Map<string, string>();
vi.mock("../../../packages/db/src/setup/migration-files", async (original) => {
  const real = await original<typeof files>();
  return { ...real, migrations: () => [...real.migrations(), ...more.keys()], migrationSql: (name: string) => more.get(name) ?? real.migrationSql(name) };
});

const ask = async (url: string, sql: string) => {
  const db = new Client({ connectionString: url });
  await db.connect();
  return (await db.query<{ x: string }>(sql).finally(() => db.end())).rows.map((r) => r.x);
};

it("says which PostgreSQL it needs, on one that is too old", () => {
  for (const version of ["9.6.24", "13.1", "14.20 (Debian 14.20-1.pgdg13+1)"]) expect(() => checkVersion(version), version).toThrow(`needs PostgreSQL 15 or newer, and this server has ${version}. Nothing was changed.`);
  for (const version of ["15.0", "15beta1", "16.10 (Ubuntu 16.10-1)", "19.0"]) expect(() => checkVersion(version), version).not.toThrow();
});

describe.skipIf(!testDb)("the migrations", () => {
  it("make what the schema says, and keep what only they can say", () =>
    withFreshDatabase("_schema", async (url) => {
      expect(await differences(url)).toEqual([]);
      // So the next one that pnpm db:migration writes has nothing about these in it.
      expect(await planFor(url)).toEqual({ statements: [], lost: [], filled: [] });
      expect(await ask(url, `SELECT conname AS x FROM pg_constraint WHERE conname = 'Engagement_locked_is_empty'`)).toHaveLength(1);
      expect(await ask(url, `SELECT indexname AS x FROM pg_indexes WHERE indexname = 'finding_search_idx'`)).toHaveLength(1);
      expect((await ask(url, `SELECT tgname AS x FROM pg_trigger WHERE tgname LIKE '%_not_locked'`)).length).toBeGreaterThan(10);
    }));

  it("are missed when the schema says something else", () =>
    withFreshDatabase("_schema", async (url) => {
      await ask(url, `ALTER TABLE "Vendor" DROP COLUMN "name"`);
      expect((await differences(url)).join()).toContain("name");
      expect((await planFor(url)).statements.join()).toMatch(/ALTER TABLE "Vendor".*ADD COLUMN "name"/s);
    }));
});

describe.skipIf(!testDb)("bringing a database up to date", () => {
  const url = new URL(testDb ?? "postgresql://x/x");
  const NAME = `${decodeURIComponent(url.pathname.slice(1))}_migrate`;
  url.pathname = `/${NAME}`;
  const said: string[] = [];
  const step = async () => {
    const db = new Client({ connectionString: url.href });
    await db.connect();
    return applyMissing(db).finally(() => db.end());
  };
  const tables = () => ask(url.href, `SELECT tablename AS x FROM pg_tables WHERE schemaname = 'public'`);
  const done = () => ask(url.href, `SELECT migration_name AS x FROM "_prisma_migrations" ORDER BY 1`);

  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", url.href);
    vi.spyOn(console, "log").mockImplementation((line: string) => void said.push(line));
  });
  beforeEach(async () => {
    more.clear();
    said.length = 0;
    await ask(testDb!, `DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await ask(testDb!, `CREATE DATABASE "${NAME}"`);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await ask(testDb!, `DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
  });

  it("runs each once, also when several servers start together", async () => {
    await Promise.all([migrate(), migrate(), migrate()]);
    expect(said.sort()).toEqual(["The database is up to date.", "The database is up to date.", `Updated the database: ${files.migrations().join(", ")}.`]);
    expect(await done()).toEqual(files.migrations());
  });

  it("leaves nothing behind of one that fails, and goes on from there", async () => {
    more.set("20990101000000_fine", `CREATE TABLE "Fine" (id int);`);
    more.set("20990102000000_breaks", `CREATE TABLE "Half" (id int);\nINSERT INTO "Half" VALUES (1);\nINSERT INTO "Nowhere" VALUES (1);`);
    more.set("20990103000000_after", `CREATE TABLE "After" (id int);`);
    const error = await step().then(() => null, (e: Error) => e);
    expect(error).toBeInstanceOf(SetupError);
    expect(error!.message).toMatch(/20990102000000_breaks: .*"Nowhere".*Nothing of it is in the database/s);
    expect(await tables()).toContain("Fine");
    expect(await tables()).not.toContain("Half");
    expect((await done()).at(-1)).toBe("20990101000000_fine");

    more.set("20990102000000_breaks", `CREATE TABLE "Half" (id int);`);
    expect(await step()).toEqual(["20990102000000_breaks", "20990103000000_after"]);
    expect(await tables()).toEqual(expect.arrayContaining(["Half", "After"]));
  });

  it("doesn't touch a database with tables of something else", async () => {
    await ask(url.href, `CREATE TABLE "Theirs" (id int)`);
    await expect(migrate()).rejects.toThrow("This database has tables that Flawtrail's migrations didn't make. Nothing was changed.");
    expect(await tables()).toEqual(["Theirs"]);
  });
});
