import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { backupProblem } from "@flawtrail/core";
import { Prisma, backupPlan, getPrisma, keepLight, lastTime, queueBackup, readAssetFile, storeAsset, tidyBackups, type Job } from "@flawtrail/db";
import { LEFT_OUT, backupSettings, makeBackup, type BackupSettings } from "@flawtrail/db/backup";
import { cleanUp, tooOld } from "../../../packages/db/src/backup/clean";
import { answers, inFolder, listBackups, madeAt, newName, pathOf, type Found, type Shelf } from "../../../packages/db/src/backup/place";
import { readContents, readRows } from "../../../packages/db/src/backup/read";
import { badUploads, inUse, mustBeAlone, mustBeEmptyOrOurs, mustBeKnown, restoreDatabase, restoreUploads } from "../../../packages/db/src/backup/restore";
import { places } from "../../../packages/db/src/files/places";
import { migrate } from "../../../packages/db/src/setup/migrate";
import { migrationSql, migrations } from "../../../packages/db/src/setup/migration-files";
import { MIGRATIONS_TABLE } from "../../../packages/db/src/backup/restore";
import { lookAfterBackups, runBackup } from "../src/backup";
import { startS3, type S3 } from "./s3-server";

// Backups from beginning to end: made, read back, put back, and what happens
// when something is wrong with one. A restore replaces a whole database, so
// this file has one of its own.
const testDb = process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const KEY = "a-key-for-tests-only-of-more-than-32-characters";
const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex");
const picture = () => Buffer.concat([PNG, randomBytes(500)]);
let base: string;
/** Where backups go. */
let dir: string;
/** One for all tests: the app looks up its folder once. */
let uploads: string;
let s3: S3;

for (const name of Object.keys(process.env)) if (/^(S3_|BACKUP_)/.test(name)) delete process.env[name];
beforeAll(async () => {
  s3 = await startS3();
  uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "backup-uploads-"));
});
beforeEach(async () => {
  vi.stubEnv("SECRETS_KEY", KEY);
  base = await mkdtemp(join(tmpdir(), "backup-test-"));
  dir = join(base, "backups");
  await mkdir(dir);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  s3.files.clear();
  s3.seen.length = 0;
  s3.page = 1000;
  s3.trouble = () => undefined;
  await rm(base, { recursive: true, force: true });
  await rm(uploads, { recursive: true, force: true });
});
afterAll(() => s3.close());

const bucketEnv = () => ({ BACKUP_S3_ENDPOINT: s3.endpoint, BACKUP_S3_REGION: s3.keys.region, BACKUP_S3_BUCKET: s3.bucket, BACKUP_S3_ACCESS_KEY_ID: s3.keys.id, BACKUP_S3_SECRET_ACCESS_KEY: s3.keys.secret });

describe("the settings", () => {
  const good = { BACKUP_S3_ENDPOINT: "https://s3.example.com", BACKUP_S3_REGION: "eu-1", BACKUP_S3_BUCKET: "copies", BACKUP_S3_ACCESS_KEY_ID: "id", BACKUP_S3_SECRET_ACCESS_KEY: "very-secret" };

  it("are off without any, and complete with a folder or a bucket", () => {
    expect(backupSettings({ BACKUP_DIR: " ", BACKUP_TIME: "03:00" })).toBeNull();
    expect(backupSettings({ BACKUP_DIR: dir })).toMatchObject({ at: 120, days: 7, weeks: 4, sameBucket: false, place: { kind: "folder", label: dir } });
    const s = backupSettings({ ...good, BACKUP_S3_PREFIX: "a/b", BACKUP_TIME: "23:05", BACKUP_KEEP_DAYS: "14", BACKUP_KEEP_WEEKS: "8" })!;
    expect(s).toMatchObject({ at: 23 * 60 + 5, days: 14, weeks: 8, place: { kind: "bucket", label: "copies/a/b on s3.example.com" } });
    expect(s.place.tidy).toBeUndefined();
  });

  it.each(["", "short", "change-me-please-change-me-please-change-me"])("need a real SECRETS_KEY, not %j", (key) => {
    vi.stubEnv("SECRETS_KEY", key);
    expect(() => backupSettings({ BACKUP_DIR: dir })).toThrow("Set SECRETS_KEY in .env first");
    expect(backupSettings({})).toBeNull();
  });

  it("notice when backups go where the uploads are", () => {
    const same = Object.fromEntries(Object.entries(good).map(([k, v]) => [k.replace("BACKUP_", ""), v]));
    expect(backupSettings({ ...good, ...same })!.sameBucket).toBe(true);
    expect(backupSettings({ ...good, ...same, S3_BUCKET: "other" })!.sameBucket).toBe(false);
  });

  it.each([
    ["BACKUP_S3_BUCKET", { ...good, BACKUP_S3_BUCKET: "" }],
    ["BACKUP_S3_ENDPOINT", { ...good, BACKUP_S3_ENDPOINT: "s3.example.com" }],
    ["both set", { ...good, BACKUP_DIR: "x" }],
    ["BACKUP_TIME", { BACKUP_DIR: "x", BACKUP_TIME: "24:00" }],
    ["BACKUP_TIME", { BACKUP_DIR: "x", BACKUP_TIME: "2am" }],
    ["BACKUP_KEEP_DAYS", { BACKUP_DIR: "x", BACKUP_KEEP_DAYS: "0" }],
    ["BACKUP_KEEP_WEEKS", { BACKUP_DIR: "x", BACKUP_KEEP_WEEKS: "2.5" }],
  ])("are refused with a word about %s, and never a secret", (word, env) => {
    expect(() => backupSettings(env)).toThrow(word);
    expect(() => backupSettings(env)).not.toThrow("very-secret");
  });
});

describe("when one is due", () => {
  it("is the last time it was that time of day", () => {
    const at = 2 * 60 + 30;
    expect(lastTime(at, new Date(2026, 11, 24, 2, 30))).toEqual(new Date(2026, 11, 24, 2, 30));
    expect(lastTime(at, new Date(2026, 11, 24, 2, 29))).toEqual(new Date(2026, 11, 23, 2, 30));
    expect(lastTime(at, new Date(2027, 0, 1, 1, 0))).toEqual(new Date(2026, 11, 31, 2, 30));
  });

  it("and when to worry is after a day and a half, or at once when one failed", () => {
    const now = Date.now();
    const ago = (h: number) => ({ finishedAt: new Date(now - h * 3_600_000) });
    const done = { status: "done", error: null, missing: 0 };
    expect(backupProblem({ problem: null, last: done, good: ago(30) }, now)).toBeNull();
    expect(backupProblem({ problem: null, last: done, good: ago(37) }, now)).toContain("day and a half");
    expect(backupProblem({ problem: null, last: { status: "failed", error: "No room.", missing: 0 }, good: ago(1) }, now)).toBe("The last backup failed. No room.");
    expect(backupProblem({ problem: null, last: { ...done, missing: 2 }, good: ago(1) }, now)).toContain("2 uploaded files couldn't be read");
    expect(backupProblem({ problem: null, last: { ...done, error: "Old backups couldn't be removed." }, good: ago(1) }, now)).toBe("Old backups couldn't be removed.");
    expect(backupProblem({ problem: "Wrong.", last: done, good: ago(1) }, now)).toBe("Wrong.");
    expect(backupProblem({ problem: null, last: null, good: null }, now)).toBeNull();
  });
});

describe("which ones are kept", () => {
  const NOW = Date.UTC(2026, 11, 24, 12);
  const at = (shelf: Shelf, day: number, hour = 2, finished = true): Found => ({ shelf, name: newName(new Date(NOW - day * 86_400_000 - (12 - hour) * 3_600_000)), finished, files: [] });
  const days = (found: Found[]) => found.map((b) => Math.floor((NOW - madeAt(b.name).getTime()) / 86_400_000));

  it("has a name that says when it was made", () => {
    const name = newName(new Date("2026-12-24T02:00:04.500Z"));
    expect(name).toMatch(/^2026-12-24-020004-[0-9a-f]{4}$/);
    expect(madeAt(name).toISOString()).toBe("2026-12-24T02:00:04.000Z");
  });

  it("is seven days and four weeks, counted in backups", () => {
    const daily = Array.from({ length: 12 }, (_, i) => at("daily", i));
    const weekly = Array.from({ length: 6 }, (_, i) => at("weekly", i * 7));
    const old = tooOld([...daily, ...weekly], { days: 7, weeks: 4 }, NOW);
    expect(days(old.filter((b) => b.shelf === "daily"))).toEqual([7, 8, 9, 10, 11]);
    expect(days(old.filter((b) => b.shelf === "weekly"))).toEqual([28, 35]);
    // Nothing new for a year: then the old ones are all there is.
    expect(tooOld(daily.slice(0, 7), { days: 7, weeks: 4 }, NOW + 365 * 86_400_000)).toEqual([]);
  });

  it("keeps all of a day, and doesn't let a restore push anything out", () => {
    const sameDay = [at("daily", 0, 11), at("daily", 0, 10), at("daily", 0, 2)];
    expect(tooOld([...sameDay, at("daily", 1)], { days: 1, weeks: 1 }, NOW)).toHaveLength(1);
    expect(tooOld([at("before-restore", 0), at("daily", 1), at("weekly", 2)], { days: 1, weeks: 1 }, NOW)).toEqual([]);
  });

  it("lets what a restore replaced go after the same time, as long as there is something newer", () => {
    const before = [at("before-restore", 20), at("before-restore", 29), at("before-restore", 400)];
    expect(days(tooOld([at("daily", 0), ...before], { days: 7, weeks: 4 }, NOW))).toEqual([29, 400]);
    expect(tooOld(before, { days: 7, weeks: 4 }, NOW)).toEqual([]);
    expect(days(tooOld([at("daily", 10), ...before], { days: 7, weeks: 4 }, NOW + 365 * 86_400_000))).toEqual([400]);
  });

  it("removes one that was cut off, but not one that is being made", () => {
    expect(tooOld([at("daily", 0, 11, false), at("daily", 2, 2, false)], { days: 7, weeks: 4 }, NOW).map((b) => b.finished)).toEqual([false]);
  });
});

describe.skipIf(!testDb)("a backup", () => {
  const url = new URL(testDb ?? "postgresql://x/x");
  const NAME = `${decodeURIComponent(url.pathname.slice(1))}_restore`;
  const admin = async (sql: string) => {
    const db = new Client({ connectionString: testDb });
    await db.connect();
    await db.query(sql).finally(() => db.end());
  };
  const sql = async <T extends object>(text: string, values: unknown[] = []): Promise<T[]> => {
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    return (await db.query<T>(text, values).finally(() => db.end())).rows;
  };
  const prisma = () => getPrisma();

  beforeAll(async () => {
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await admin(`CREATE DATABASE "${NAME}"`);
    url.pathname = `/${NAME}`;
    process.env.DATABASE_URL = url.href;
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await migrate();
  });
  afterAll(async () => {
    await getPrisma().$disconnect();
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
  });
  beforeEach(async () => {
    vi.stubEnv("BACKUP_DIR", dir);
    const tables = await sql<{ t: string }>(`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`);
    await sql(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`);
    await fill();
  });

  // Whatever could go wrong on the way through a text format.
  const ODD = ["", " ", "\\N", "\\.", "a\tb", "a\nb", "a\r\nb", "\\", "\\\\n", '"quoted", {a}', "'; DROP TABLE x", "æøå 漢字 🧨", "\u0001\u007f", "NULL", "x".repeat(200_000)];
  let secret: string;
  async function fill() {
    secret = `findme-${randomBytes(8).toString("hex")}`;
    const p = prisma();
    const role = await p.role.create({ data: { key: "admin", name: secret, permissions: ["settings.manage", ...ODD] } });
    const user = await p.user.create({ data: { email: "a@nordlys.example", name: "Åse", roleId: role.id } });
    for (const [i, text] of ODD.entries()) await p.snippet.create({ data: { name: `${i}`, description: text.slice(0, 50), content: { text, n: i, deep: [null, true, { text }] } } });
    // Enough that can't be made smaller for a few parts.
    await p.snippet.createMany({ data: Array.from({ length: 10 }, (_, i) => ({ name: `big ${i}`, content: { text: randomBytes(20_000).toString("hex") } })) });
    await p.synonymGroup.createMany({ data: ODD.map((o) => ({ terms: [o, "x"] })) });
    await p.passkey.create({ data: { userId: user.id, name: "k", credentialId: randomBytes(16).toString("hex"), publicKey: randomBytes(300), counter: 9_007_199_254_740_993n } as never });
    await p.job.create({ data: { type: "pdf", payload: {} } });
    await p.userSession.create({ data: { tokenHash: secret, userId: user.id, method: "password", expiresAt: new Date(Date.now() + 1e6) } });
    // Two tables that point at each other.
    const plugin = await p.plugin.create({ data: { id: "x", events: [], accountId: user.id, hookToken: "t" } });
    const version = await p.pluginVersion.create({ data: { pluginId: plugin.id, version: "1", sha256: "x", file: secret, source: "file", trust: "private" } });
    await p.plugin.update({ where: { id: "x" }, data: { versionId: version.id } });
  }

  const settings = () => backupSettings()!;
  const tableNames = async () => (await sql<{ t: string }>(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).map((r) => r.t);
  /** Every table as one hash, so nothing can be missed. */
  async function everything(): Promise<Record<string, string>> {
    const names = await tableNames();
    const hashes = await sql<{ t: string; h: string }>(names.map((t) => `SELECT '${t}' AS t, count(*) || ' ' || md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${t}" x`).join(" UNION ALL "));
    return Object.fromEntries(hashes.map((r) => [r.t, r.h]));
  }
  const upload = (data = picture(), by: string | null = null) => storeAsset(data, { kind: "evidence", originalName: "proof.png", userId: by });
  async function restore(s: BackupSettings, path: string) {
    const contents = await readContents(s.place, path);
    await prisma().$disconnect();
    await restoreDatabase(s.place, path, contents);
    return contents;
  }

  it("has every table, or a reason why not", async () => {
    const { path } = await makeBackup(settings());
    const { tables } = await readContents(settings().place, path);
    const known = new Set([...tables.map((t) => t.name), ...Object.keys(LEFT_OUT)]);
    const all = await tableNames();
    expect(all.filter((t) => !known.has(t))).toEqual([]);
    expect(Object.keys(LEFT_OUT).filter((t) => !all.includes(t))).toEqual([]);
  });

  it.each(["folder", "bucket"])("in a %s brings back exactly what was there", async (where) => {
    if (where === "bucket") {
      vi.stubEnv("BACKUP_DIR", "");
      for (const [k, v] of Object.entries({ ...bucketEnv(), BACKUP_S3_PREFIX: "one/two" })) vi.stubEnv(k, v);
      s3.page = 2;
    }
    const s = settings();
    const data = [picture(), picture(), picture()];
    const assets = await Promise.all(data.map((d) => upload(d)));
    // Its light copy is no upload: it is made again.
    await prisma().lightCopy.create({ data: { path: assets[0]!.path } });
    expect(await keepLight(prisma(), assets[0]!.path, Buffer.alloc(10))).toBe(true);
    const before = await everything();
    const made = await makeBackup(s, { partBytes: 50_000 });
    expect(made).toMatchObject({ files: 3, newFiles: 3, missing: 0 });

    // Nothing in it can be read, or tells what it is about.
    const [found] = await listBackups(s.place);
    expect(found).toMatchObject({ shelf: "weekly", finished: true });
    expect(found!.files.length).toBeGreaterThan(3);
    const stored = where === "bucket" ? [...s3.files] : await Promise.all((await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map(async (f) => [f.name, await readFile(join(f.parentPath, f.name))] as const));
    for (const [name, file] of stored) {
      expect(file.subarray(0, 6).toString(), name).toBe("sealed");
      expect(file.includes(secret), name).toBe(false);
    }

    // Then everything goes wrong at once.
    await prisma().finding.deleteMany();
    await prisma().synonymGroup.deleteMany();
    await prisma().role.updateMany({ data: { name: "changed" } });
    await prisma().snippet.create({ data: { name: "later", content: {} } });
    await rm(uploads, { recursive: true });

    const contents = await restore(s, made.path);
    const after = await everything();
    for (const t of Object.keys(LEFT_OUT)) {
      expect(after[t], t).toMatch(/^0 /);
      delete before[t];
      delete after[t];
    }
    expect(after).toEqual(before);
    expect(await restoreUploads(s.place, contents)).toEqual({ copied: 3, there: 0, missing: [] });
    expect(await restoreUploads(s.place, contents)).toEqual({ copied: 0, there: 3, missing: [] });
    for (const [i, a] of assets.entries()) expect(await readAssetFile(a.path)).toEqual(data[i]);

    // As strict as before, and ready for the next update.
    await expect(prisma().user.create({ data: { email: "b@nordlys.example", name: "B", roleId: "nobody" } })).rejects.toThrow();
    const references = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM pg_constraint WHERE contype = 'f' AND convalidated`);
    expect(references[0]!.n).toBeGreaterThan(50);
    if (where === "bucket") expect(s3.seen.filter((r) => r.startsWith("DELETE"))).toEqual([]);
  });

  it("holds one moment, however much happens meanwhile", async () => {
    const s = settings();
    let going = true;
    const busy = (async () => {
      for (let i = 0; going; i++) {
        const terms = [`pair-${i}`];
        await prisma().$transaction([prisma().synonymGroup.create({ data: { terms } }), prisma().role.create({ data: { key: `pair-${i}`, name: "pair", permissions: [] } })]);
      }
    })();
    const { path } = await makeBackup(s, { partBytes: 50_000 }).finally(() => (going = false));
    await busy;
    await restore(s, path);
    const pairs = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM "SynonymGroup" WHERE terms[1] LIKE 'pair-%'`);
    const roles = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM "Role" WHERE name = 'pair'`);
    expect(pairs[0]!.n).toBe(roles[0]!.n);
  });

  describe("that isn't right", () => {
    const file = (path: string, name: string) => join(dir, path, name);
    async function refused(path: string, words: string) {
      const { place } = settings();
      await expect(readContents(place, path).then((contents) => readRows(place, path, contents))).rejects.toThrow(words);
    }

    it("leaves the database as it was, also when that only shows at the very end", async () => {
      const { path, files } = await makeBackup(settings(), { partBytes: 50_000 });
      expect(files).toBe(0);
      const parts = (await readdir(join(dir, path))).filter((f) => f.startsWith("data."));
      expect(parts.length).toBeGreaterThan(2);
      await rm(file(path, parts.at(-1)!));
      await prisma().synonymGroup.create({ data: { terms: ["since"] } });
      const before = await everything();
      await expect(restore(settings(), path)).rejects.toThrow("damaged");
      expect(await everything()).toEqual(before);
    });

    it.each(["contents", "data.0001", "data.0002"])("is refused when %s was changed or is gone", async (name) => {
      const { path } = await makeBackup(settings(), { partBytes: 50_000 });
      const at = file(path, name);
      const good = await readFile(at);
      const bad = Buffer.from(good);
      bad[bad.length >> 1]! ^= 1;
      await writeFile(at, bad);
      await refused(path, "damaged");
      await writeFile(at, good.subarray(0, -20));
      await refused(path, "damaged");
      await writeFile(at, "something else");
      await refused(path, "damaged");
      await rm(at);
      await refused(path, "damaged");
      await writeFile(at, good);
      await readRows(settings().place, path, await readContents(settings().place, path));
    });

    it("is refused when parts were swapped, or come from another backup", async () => {
      const [a, b] = [await makeBackup(settings(), { partBytes: 50_000 }), await makeBackup(settings(), { partBytes: 50_000 })];
      const [one, two] = [file(a.path, "data.0001"), file(a.path, "data.0002")];
      const good = await readFile(one);
      await writeFile(one, await readFile(two));
      await refused(a.path, "damaged");
      await writeFile(one, await readFile(file(b.path, "data.0001")));
      await refused(a.path, "damaged");
      await writeFile(one, good);
      await writeFile(file(a.path, "contents"), await readFile(file(b.path, "contents")));
      await refused(a.path, "damaged");
    });

    it("says when it was made with another SECRETS_KEY, or by a later version", async () => {
      const { path } = await makeBackup(settings());
      vi.stubEnv("SECRETS_KEY", `${KEY}-another`);
      await refused(path, "another SECRETS_KEY");
      vi.stubEnv("SECRETS_KEY", KEY);
      const later = await readFile(file(path, "contents"));
      later[7] = 2;
      await writeFile(file(path, "contents"), later);
      await refused(path, "newer version");
      expect(() => mustBeKnown({ migrations: ["20990101000000_later"] } as never)).toThrow("newer version");
    });

    it("can be moved to the ones that are kept longer", async () => {
      await makeBackup(settings());
      const { path } = await makeBackup(settings());
      expect(path).toMatch(/^daily\//);
      const to = path.replace("daily", "weekly");
      await rename(join(dir, path), join(dir, to));
      await readRows(settings().place, to, await readContents(settings().place, to));
    });
  });

  /** Makes one like the version whose tables are there now, which doesn't know the tables that came later. */
  async function makeOlderBackup() {
    const there = new Set(await tableNames());
    const names = Prisma.ModelName as Record<string, string>;
    const later = Object.entries(names).filter(([, table]) => !there.has(table));
    for (const [key] of later) delete names[key];
    try {
      return await makeBackup(settings());
    } finally {
      Object.assign(names, Object.fromEntries(later));
    }
  }

  // With a single migration there is no older version yet.
  it.skipIf(migrations().length < 2)("from an older version goes back, and is then brought up to date", async () => {
    const all = migrations();
    const tables = await tableNames();
    const older = all.slice(0, -1);
    await prisma().$disconnect();
    await sql(`DROP TABLE ${tables.map((t) => `"${t}"`).join(", ")} CASCADE`);
    await sql(MIGRATIONS_TABLE);
    for (const m of older) {
      await sql(migrationSql(m));
      await sql(`INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at) VALUES ($1, 'x', $1, now())`, [m.slice(0, 36)]);
      await sql(`UPDATE "_prisma_migrations" SET migration_name = $1 WHERE id = $2`, [m, m.slice(0, 36)]);
    }
    await sql(`INSERT INTO "SynonymGroup" (id, terms) VALUES ('old', '{a,b}')`).catch(async () => sql(`INSERT INTO "SynonymGroup" (id, terms, "updatedAt") VALUES ('old', '{a,b}', now())`));
    const { path } = await makeOlderBackup();

    await migrate();
    await sql(`DELETE FROM "SynonymGroup"`);
    const contents = await restore(settings(), path);
    expect(contents.migrations).toEqual(older);
    const applied = () => sql<{ m: string }>(`SELECT migration_name AS m FROM "_prisma_migrations" ORDER BY 1`).then((r) => r.map((x) => x.m));
    expect(await applied()).toEqual(older);
    await migrate();
    expect(await applied()).toEqual(all);
    expect(await tableNames()).toEqual(tables);
    expect(await sql(`SELECT id FROM "SynonymGroup"`)).toEqual([{ id: "old" }]);
    expect(await prisma().backup.count()).toBe(0);
  });

  it("isn't put into a database that a newer version changed", async () => {
    await mustBeEmptyOrOurs();
    await sql(`INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at) VALUES ('later', 'x', '20990101000000_later', now())`);
    try {
      await expect(mustBeEmptyOrOurs()).rejects.toThrow("A newer version has changed this database");
    } finally {
      await sql(`DELETE FROM "_prisma_migrations" WHERE id = 'later'`);
    }
  });

  it("leaves tables alone that aren't Flawtrail's", async () => {
    await sql(`CREATE TABLE "Theirs" (id int)`);
    await sql(`INSERT INTO "Theirs" VALUES (7)`);
    try {
      const { path } = await makeBackup(settings());
      const { tables } = await restore(settings(), path);
      expect(tables.some((t) => t.name === "Theirs")).toBe(false);
      expect(await sql(`SELECT id FROM "Theirs"`)).toEqual([{ id: 7 }]);
    } finally {
      await sql(`DROP TABLE "Theirs"`);
    }
  });

  it("is only put back when nothing else uses the database, and says what it would replace", async () => {
    await prisma().$queryRaw`SELECT 1`;
    await expect(mustBeAlone()).rejects.toThrow("Stop the app and the worker first");
    await prisma().$disconnect();
    await mustBeAlone();
    expect(await inUse()).toEqual({ accounts: 1, findings: 0, engagements: 0 });
    await sql(`UPDATE "User" SET "passwordOnce" = true`);
    expect(await inUse()).toBeNull();
  });

  describe("of uploads", () => {
    const inBackup = async () => (await inFolder(dir).list("uploads")).map((p) => p.split("/").slice(2).join("/")).sort();

    it("copies each once, encrypted as it is", async () => {
      const a = await upload();
      expect(await makeBackup(settings())).toMatchObject({ files: 1, newFiles: 1 });
      const { path } = await upload();
      const made = await makeBackup(settings());
      expect(made).toMatchObject({ files: 2, newFiles: 1, missing: 0 });
      expect(await inBackup()).toEqual([a.path, path].sort());
      const copy = (await inFolder(dir).list("uploads")).find((p) => p.endsWith(path))!;
      expect(await readFile(join(dir, copy))).toEqual(await readFile(join(uploads, path)));
      expect(await badUploads(settings().place, await readContents(settings().place, made.path))).toEqual([]);
    });

    it("counts the ones it can't read, and doesn't keep a broken one", async () => {
      const [good, gone, broken] = [await upload(), await upload(), await upload()];
      await rm(join(uploads, gone.path));
      const bytes = await readFile(join(uploads, broken.path));
      bytes[60]! ^= 1;
      await writeFile(join(uploads, broken.path), bytes);
      expect(await makeBackup(settings())).toMatchObject({ files: 1, missing: 2 });
      expect(await inBackup()).toEqual([good.path]);
    });

    it("finds the ones that went bad in the backup", async () => {
      const [a, b] = [await upload(), await upload()];
      const { path } = await makeBackup(settings());
      const { place } = settings();
      const [first, second] = await place.list("uploads");
      await rm(join(dir, first!));
      const bytes = await readFile(join(dir, second!));
      bytes[60]! ^= 1;
      await writeFile(join(dir, second!), bytes);
      const contents = await readContents(place, path);
      expect((await badUploads(place, contents)).sort()).toEqual([a.path, b.path].sort());
      await rm(uploads, { recursive: true });
      expect((await restoreUploads(place, contents)).missing.sort()).toEqual([a.path, b.path].sort());
    });

    it("puts the damaged ones right again, in the backup and on the server", async () => {
      const [a, b] = [await upload(), await upload()];
      const { path } = await makeBackup(settings());
      const spoil = async (file: string) => {
        const bytes = await readFile(file);
        bytes[bytes.length - 3]! ^= 1;
        await writeFile(file, bytes);
      };
      const copy = (await settings().place.list("uploads")).find((p) => p.endsWith(a.path))!;
      await spoil(join(dir, copy));
      // The same week: not looked at. The first of the next week: made again.
      expect(await makeBackup(settings())).toMatchObject({ newFiles: 0 });
      await rename(join(dir, path), join(dir, path.replace("weekly", "daily")));
      expect(await makeBackup(settings())).toMatchObject({ path: expect.stringMatching(/^weekly/), files: 2, newFiles: 1, missing: 0 });

      await spoil(join(uploads, b.path));
      const last = pathOf((await listBackups(settings().place))[0]!);
      expect(await restoreUploads(settings().place, await readContents(settings().place, last))).toEqual({ copied: 1, there: 1, missing: [] });
      expect(await readAssetFile(b.path)).toBeTruthy();
    });

    it("keeps every copy while some can't be read here, such as after a new SECRETS_KEY", async () => {
      const a = await upload();
      const s = { ...settings(), days: 1, weeks: 1 };
      const first = await makeBackup(s);
      vi.stubEnv("SECRETS_KEY", `${KEY}-another`);
      await rm(join(dir, first.path), { recursive: true });
      for (let i = 0; i < 2; i++) expect(await makeBackup(s)).toMatchObject({ files: 0, missing: 1 });
      expect(await inBackup()).toEqual([a.path]);
    });

    it("lets go of them once no backup that is kept needs them", async () => {
      const [stays, goes] = [await upload(), await upload()];
      const s = { ...settings(), days: 1, weeks: 1 };
      const first = await makeBackup(s);
      await prisma().asset.delete({ where: { id: goes.id } });
      await makeBackup(s);
      // The first one still has it.
      expect(await inBackup()).toEqual([stays.path, goes.path].sort());
      // Two weeks later the first one is too old.
      const old = first.path.replace(/\d{4}-\d{2}-\d{2}/, "2026-01-05");
      await rename(join(dir, first.path), join(dir, old));
      await writeFile(join(dir, "mine.txt"), "not a backup");
      const later = await makeBackup(s);
      expect((await listBackups(s.place)).map(pathOf)).not.toContain(old);
      expect(later.path).toMatch(/^weekly\//);
      expect(await inBackup()).toEqual([stays.path]);
      expect(await readdir(dir)).toContain("mine.txt");
    });

    it("keeps all of them when one of the backups can't be read", async () => {
      const a = await upload();
      const { path } = await makeBackup(settings());
      await prisma().asset.delete({ where: { id: a.id } });
      await rm(join(dir, path, "contents"));
      await writeFile(join(dir, path, "contents"), "broken");
      await makeBackup(settings());
      expect(await inBackup()).toEqual([a.path]);
    });

    it("leaves out the ones in a bucket of their own", async () => {
      const inFolderStill = await upload();
      for (const [k, v] of Object.entries(bucketEnv())) vi.stubEnv(k.replace("BACKUP_", ""), v);
      await upload();
      const { path, files, missing } = await makeBackup(settings());
      expect({ files, missing }).toEqual({ files: 1, missing: 0 });
      expect(await readContents(settings().place, path)).toMatchObject({ elsewhere: true, uploads: [inFolderStill.path] });
      expect(places().before).not.toBeNull();
    });
  });

  describe("when something around it is broken", () => {
    /** The place, with one thing that goes wrong. */
    const broken = (over: (real: BackupSettings["place"]) => Partial<BackupSettings["place"]>): BackupSettings => {
      const s = settings();
      return { ...s, place: { ...s.place, ...over(s.place) } };
    };

    it("leaves nothing of a backup that didn't fit, and makes room for the next", async () => {
      const { path: old } = await makeBackup(settings());
      const cutOff = join(dir, "daily", "2026-12-01-020000-abcd");
      await mkdir(cutOff, { recursive: true });
      await writeFile(join(cutOff, "data.0001"), "half");
      const full = broken((real) => ({
        write: async (path, ...rest) => {
          if (path.endsWith("data.0002")) throw new Error("ENOSPC");
          return real.write(path, ...rest);
        },
      }));
      await expect(makeBackup(full, { partBytes: 50_000 })).rejects.toThrow("ENOSPC");
      expect((await listBackups(settings().place)).map(pathOf)).toEqual([old]);
    });

    it("is good when only the old ones couldn't be removed, and says so", async () => {
      await mkdir(join(dir, "daily", "2026-12-01-020000-abcd"), { recursive: true });
      await writeFile(join(dir, "daily", "2026-12-01-020000-abcd", "data.0001"), "half");
      const made = await makeBackup(broken(() => ({ remove: async () => Promise.reject(new Error("EROFS /secret/path")) })));
      expect(made.error).toBe("Old backups couldn't be removed. The worker's log has the details.");
      await readRows(settings().place, made.path, await readContents(settings().place, made.path));
    });

    it("only looks into its own folders", async () => {
      const looked: string[] = [];
      const s = broken((real) => ({ list: async (under) => (looked.push(under), real.list(under)) }));
      await makeBackup(s);
      expect(looked.length).toBeGreaterThan(0);
      expect(looked.filter((u) => !/^(daily|weekly|before-restore|uploads)/.test(u))).toEqual([]);
    });

    it("doesn't wait for a place that doesn't answer, nor ask it twice", async () => {
      let free!: () => void;
      let asked = 0;
      const hangs = () => (asked++, new Promise<void>((r) => (free = r)));
      await expect(answers("x", hangs, 20)).rejects.toThrow("doesn't answer");
      await expect(answers("x", hangs, 20)).rejects.toThrow("doesn't answer");
      expect(asked).toBe(1);
      free();
      await new Promise((r) => setTimeout(r, 5));
      await answers("x", async () => undefined, 20);
    });
  });

  it("is made by one at a time, and leaves no half-finished files for long", async () => {
    const results = await Promise.allSettled([makeBackup(settings()), makeBackup(settings()), makeBackup(settings())]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    for (const r of results) if (r.status === "rejected") expect(String(r.reason)).toContain("being made right now");
    const part = join(dir, "daily", `x.${crypto.randomUUID()}.part`);
    await mkdir(dirname(part), { recursive: true });
    await writeFile(part, "half");
    await utimes(part, new Date(0), new Date(0));
    await cleanUp(settings());
    expect(await readdir(dirname(part))).toEqual([]);
  });

  it("doesn't count when the storage loses something on the way", async () => {
    vi.stubEnv("BACKUP_DIR", "");
    for (const [k, v] of Object.entries(bucketEnv())) vi.stubEnv(k, v);
    s3.trouble = (method, key) => (method === "PUT" && key.includes("data.") ? (res) => void res.writeHead(200).end() : undefined);
    await expect(makeBackup(settings())).rejects.toThrow("damaged");
    expect((await listBackups(settings().place)).some((b) => b.finished)).toBe(false);
    s3.trouble = () => "AccessDenied";
    await expect(makeBackup(settings())).rejects.toThrow("allowed to read, write and list in the bucket");
    s3.trouble = () => "SignatureDoesNotMatch";
    await expect(makeBackup(settings())).rejects.toThrow("Check BACKUP_S3_SECRET_ACCESS_KEY");
  });

  it("doesn't make the folder itself, which may be a disk that isn't connected", async () => {
    vi.stubEnv("BACKUP_DIR", join(dir, "not", "there"));
    await expect(makeBackup(settings())).rejects.toThrow("The folder in BACKUP_DIR isn't there");
    expect(await readdir(dir)).toEqual([]);
  });

  describe("at night", () => {
    const job = async (attempts = 1) => ({ ...(await prisma().job.findFirstOrThrow({ where: { type: "backup" }, orderBy: { createdAt: "desc" } })), attempts }) as Job;
    const rows = () => prisma().backup.findMany({ orderBy: { createdAt: "asc" } });

    it("is asked for once, however many ask", async () => {
      const asked = await Promise.all(Array.from({ length: 5 }, () => queueBackup(prisma(), { unlessSince: lastTime(120) })));
      expect(asked.filter(Boolean)).toHaveLength(1);
      await runBackup(prisma(), await job());
      expect(await rows()).toMatchObject([{ status: "done", missing: 0 }]);
      expect(await queueBackup(prisma(), { unlessSince: lastTime(120) })).toBeNull();
      expect(await queueBackup(prisma())).not.toBeNull();
      expect(await queueBackup(prisma())).toBeNull();
    });

    it("tells the web app what it does, and the status page how it went", async () => {
      await lookAfterBackups(prisma());
      const { plan, seenAt } = (await backupPlan(prisma()))!;
      expect(plan).toMatchObject({ place: { kind: "folder", label: dir }, problem: null, time: "02:00", days: 7, weeks: 4 });
      expect(Date.now() - seenAt.getTime()).toBeLessThan(5000);
      expect(await prisma().serviceCheck.count()).toBe(0);
      await runBackup(prisma(), await job());
      await lookAfterBackups(prisma());
      expect(await prisma().serviceCheck.findMany()).toMatchObject([{ service: "backup", ok: true }]);
      expect(await rows()).toHaveLength(1);
      // The next evening nothing is due, the next night there is.
      await lookAfterBackups(prisma(), new Date(lastTime(120).getTime() + 23 * 3_600_000));
      expect(await rows()).toHaveLength(1);
      await lookAfterBackups(prisma(), new Date(lastTime(120).getTime() + 25 * 3_600_000));
      expect(await rows()).toHaveLength(2);
    });

    it("leaves an installation alone that nobody uses yet, so its backup is never the latest one", async () => {
      await prisma().user.updateMany({ data: { passwordOnce: true } });
      await lookAfterBackups(prisma());
      expect(await rows()).toHaveLength(0);
      await prisma().user.updateMany({ data: { passwordOnce: false } });
      await lookAfterBackups(prisma());
      expect(await rows()).toHaveLength(1);
    });

    it("says nothing when it isn't set up, and what is wrong when it is set up wrong", async () => {
      vi.stubEnv("BACKUP_DIR", "");
      await lookAfterBackups(prisma());
      expect((await backupPlan(prisma()))!.plan).toMatchObject({ place: null, problem: null });
      expect([await prisma().serviceCheck.count(), (await rows()).length]).toEqual([0, 0]);
      vi.stubEnv("BACKUP_S3_BUCKET", "half");
      await lookAfterBackups(prisma());
      expect((await backupPlan(prisma()))!.plan.problem).toContain("BACKUP_S3_ENDPOINT");
      expect(await prisma().serviceCheck.findMany()).toMatchObject([{ service: "backup", ok: false }]);
      expect(await rows()).toHaveLength(0);
    });

    it("tells the administrators after the last attempt, once, and in words that are safe", async () => {
      await prisma().orgSettings.create({ data: { id: "org", emailEnabled: true } as never });
      await queueBackup(prisma());
      vi.stubEnv("BACKUP_DIR", join(dir, "gone"));
      await expect(runBackup(prisma(), await job(1))).rejects.toThrow("isn't there");
      expect(await rows()).toMatchObject([{ status: "queued", error: expect.stringContaining("isn't there") }]);
      expect(await prisma().email.count()).toBe(0);
      await expect(runBackup(prisma(), await job(3))).rejects.toThrow("isn't there");
      expect(await rows()).toMatchObject([{ status: "failed" }]);
      expect(await prisma().email.findMany()).toMatchObject([{ kind: "backup", status: "queued" }]);
      expect(await prisma().activityEvent.findMany({ where: { action: "backup_failed" } })).toHaveLength(1);
      // Asked again for the same one: it is over.
      expect(await runBackup(prisma(), await job(3))).toEqual({ made: false });

      await prisma().job.updateMany({ data: { status: "failed" } });
      await queueBackup(prisma());
      vi.stubEnv("BACKUP_DIR", dir);
      vi.stubEnv("DATABASE_URL", "postgresql://someone:hunter2@127.0.0.1:1/x");
      const e = await runBackup(prisma(), await job(3)).catch((e) => e);
      expect(e.message).toBe("Something went wrong. The worker's log has the details.");
    });

    it("tells them too when uploads are missing, but not every night", async () => {
      await prisma().orgSettings.create({ data: { id: "org", emailEnabled: true } as never });
      const a = await upload();
      await rm(join(uploads, a.path));
      for (let night = 0; night < 2; night++) {
        await queueBackup(prisma());
        await runBackup(prisma(), await job());
      }
      expect(await rows()).toMatchObject([{ status: "done", missing: 1 }, { status: "done", missing: 1 }]);
      expect(await prisma().activityEvent.count({ where: { action: "backup_incomplete" } })).toBe(1);
      expect(await prisma().email.findMany()).toMatchObject([{ kind: "backup" }]);
      await lookAfterBackups(prisma());
      expect(await prisma().serviceCheck.findMany({ where: { service: "backup" }, orderBy: { at: "desc" }, take: 1 })).toMatchObject([{ ok: false }]);
    });

    it("doesn't wait forever for a worker that died", async () => {
      await queueBackup(prisma());
      expect(await tidyBackups(prisma())).toEqual([]);
      await prisma().job.updateMany({ where: { type: "backup" }, data: { status: "failed" } });
      await prisma().backup.updateMany({ data: { createdAt: new Date(Date.now() - 120_000) } });
      expect(await tidyBackups(prisma())).toMatchObject([{ status: "failed", error: "The worker stopped while making it." }]);
      expect(await tidyBackups(prisma())).toEqual([]);
    });
  });
});
