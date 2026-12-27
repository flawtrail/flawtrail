import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sameValues, type ThemeOrigin } from "@flawtrail/core";
import { getPrisma, type Prisma } from "@flawtrail/db";
import { install } from "../../../packages/db/src/setup/install";
import { migrate } from "../../../packages/db/src/setup/migrate";
import { markShippedThemes, shippedThemes } from "../../../packages/db/src/setup/themes";

// What an installation has when it is new, and what becomes of one that had its
// themes before they had versions. Empties tables, so it has its own database.
const testDb = process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

type Tokens = { identity: { companyName: string }; colors: { primary: string }; [key: string]: unknown };
/** The themes as v0.1.0-beta.11 made them. Those of beta.7 to beta.10 were the same, value for value. */
const RELEASED: Record<string, { name: string; description: string; tokens: Tokens }> = JSON.parse(gunzipSync(readFileSync(join(import.meta.dirname, "fixtures/themes-beta.11.json.gz"))).toString("utf8"));
const versions: Record<string, Record<string, string>> = JSON.parse(readFileSync(join(import.meta.dirname, "../../../themes/versions.json"), "utf8"));

describe.skipIf(!testDb)("the report themes that come with Flawtrail", () => {
  const url = new URL(testDb ?? "postgresql://x/x");
  const NAME = `${decodeURIComponent(url.pathname.slice(1))}_themes`;
  const admin = async (sql: string) => {
    const db = new Client({ connectionString: testDb });
    await db.connect();
    await db.query(sql).finally(() => db.end());
  };
  const prisma = () => getPrisma();
  const json = (v: unknown) => v as Prisma.InputJsonValue;

  beforeAll(async () => {
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await admin(`CREATE DATABASE "${NAME}"`);
    url.pathname = `/${NAME}`;
    process.env.DATABASE_URL = url.href;
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await migrate();
  });
  afterAll(async () => {
    await prisma().$disconnect();
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
  });
  beforeEach(async () => {
    await prisma().$executeRaw`TRUNCATE "Theme", "ThemeVersion", "User" CASCADE`;
  });

  /** A theme the way it was made before: no word about where it is from. */
  async function old(tokens: object, { name = "Ours", later = [] as object[], archived = false } = {}) {
    const theme = await prisma().theme.create({ data: { name, draft: json(later.at(-1) ?? tokens), archived } });
    for (const [i, t] of [tokens, ...later].entries()) {
      const v = await prisma().themeVersion.create({ data: { themeId: theme.id, number: i + 1, tokens: json(t), note: i ? "" : "First version" } });
      await prisma().theme.update({ where: { id: theme.id }, data: { latestVersionId: v.id } });
    }
    return theme.id;
  }
  const all = () => prisma().theme.findMany({ include: { versions: { orderBy: { number: "asc" } } }, orderBy: { id: "asc" } });
  /** Everything a report can see of the themes. */
  const visible = async () => (await all()).map(({ origin: _, updatedAt: __, versions: v, ...t }) => ({ ...t, versions: v.map(({ origin: ___, ...x }) => x) }));

  it("are in a new installation with where they are from, and without the internet", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("no internet")));
    // Servers that start together make one set, and one organisation.
    await prisma().$executeRaw`TRUNCATE "OrgSettings", "Role" CASCADE`;
    await Promise.all(Array.from({ length: 4 }, () => install(prisma())));
    expect(await prisma().orgSettings.count()).toBe(1);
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
    // The next start has nothing to say about them.
    expect(await markShippedThemes(prisma())).toBe(0);
  });

  it.each(Object.keys(RELEASED))("are recognised in an installation that has %s from before, changed or not, and nothing in it changes", async (id) => {
    const { tokens } = RELEASED[id]!;
    const own = { ...tokens, identity: { ...tokens.identity, companyName: "Nordlys Energi" } };
    const changed = { ...own, colors: { ...own.colors, primary: "#123456" } };
    await old(tokens);
    await old(own, { name: "Renamed", later: [changed] });
    await old(own, { name: "Put away", archived: true });
    const before = await visible();

    // Two servers at once, and again at the next start.
    const [a, b] = await Promise.all([markShippedThemes(prisma()), markShippedThemes(prisma())]);
    expect(a + b).toBe(3);
    const marked = await all();
    expect(await markShippedThemes(prisma())).toBe(0);
    expect(await all()).toEqual(marked);

    expect(await visible()).toEqual(before);
    for (const t of marked) {
      const origin = t.origin as unknown as ThemeOrigin;
      expect(origin).toMatchObject({ source: "bundled", id, version: "1.0.0", sha256: versions[id]!["1.0.0"], trust: "official", todo: [] });
      // What it began as: anything else was changed here, and an update leaves it alone.
      expect(origin.base).toEqual(t.versions[0]!.tokens);
      for (const v of t.versions) expect(v.origin).toEqual(t.origin);
    }
  });

  it("are left alone when it isn't certain that they are ours", async () => {
    const { tokens } = RELEASED.corporate!;
    await old({ ...tokens, colors: { ...tokens.colors, primary: "#14365e" } }, { name: "Another colour from the start", later: [tokens] });
    await old({ ...tokens, labels: [] }, { name: "Other labels" });
    await old({ colors: { primary: "#14365d" } }, { name: "Made by hand" });
    await prisma().theme.create({ data: { name: "Never published", draft: json(tokens) } });
    const mine = { source: "file", id: "ours", sha256: "a".repeat(64) };
    await prisma().theme.update({ where: { id: await old(tokens, { name: "Has an origin already" }) }, data: { origin: mine } });
    const before = await all();
    expect(await markShippedThemes(prisma())).toBe(0);
    expect(await all()).toEqual(before);
  });
});
