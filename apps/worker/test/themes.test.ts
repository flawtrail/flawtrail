import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sameValues, type ThemeOrigin } from "@flawtrail/core";
import { closeDb, count, db, sql } from "@flawtrail/db";
import { install } from "../../../packages/db/src/setup/install";
import { migrate } from "../../../packages/db/src/setup/migrate";
import { shippedThemes } from "../../../packages/db/src/setup/themes";

// What an installation has when it is new, so it has its own database.
const testDb = process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

type Tokens = { identity: { companyName: string } };
const versions: Record<string, Record<string, string>> = JSON.parse(readFileSync(join(import.meta.dirname, "../../../themes/versions.json"), "utf8"));

describe.skipIf(!testDb)("the report themes that come with Flawtrail", () => {
  const url = new URL(testDb ?? "postgresql://x/x");
  const NAME = `${decodeURIComponent(url.pathname.slice(1))}_themes`;
  const admin = async (sql: string) => {
    const db = new Client({ connectionString: testDb });
    await db.connect();
    await db.query(sql).finally(() => db.end());
  };

  beforeAll(async () => {
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await admin(`CREATE DATABASE "${NAME}"`);
    url.pathname = `/${NAME}`;
    process.env.DATABASE_URL = url.href;
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await migrate();
  });
  afterAll(async () => {
    await closeDb();
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
  });

  const all = () => db.Theme.orderBy((t) => t.id.asc()).include("versions", (t) => t.orderBy((th) => th.number.asc())).all();

  it("are in a new installation with where they are from, and without the internet", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("no internet")));
    // Servers that start together make one set, and one organisation.
    await db.run(sql`TRUNCATE "OrgSettings", "Role" CASCADE`);
    await Promise.all(Array.from({ length: 4 }, () => install(db)));
    expect(await count(db.OrgSettings)).toBe(1);
    vi.unstubAllGlobals();
    const themes = await all();
    const shipped = await shippedThemes();
    expect(themes.map((t) => t.name).sort()).toEqual(shipped.map((t) => t.theme.name).sort());
    expect(themes.filter((t) => t.isDefault).map((t) => t.name)).toEqual([shipped[0]!.theme.name]);
    for (const t of themes) {
      const { theme: file, sha256 } = shipped.find((s) => s.theme.name === t.name)!;
      const origin = t.origin as unknown as ThemeOrigin;
      expect(origin).toMatchObject({ source: "bundled", id: file.id, version: file.version, sha256, trust: "official", publisher: "Flawtrail", license: "MIT", todo: [], asked: [] });
      expect(sha256).toBe(versions[file.id]![file.version]);
      expect(sameValues(origin.base, t.draft)).toBe(true);
      expect((t.draft as Tokens).identity.companyName).toBe("Company");
      expect(t.versions).toHaveLength(1);
      expect(t.versions[0]).toMatchObject({ number: 1, note: "First version", tokens: t.draft, origin: t.origin });
    }
  });
});
