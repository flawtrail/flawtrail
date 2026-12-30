import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, count, db, holds, inRanges, json, listsPair, matches, pairIn, sql, there, type Condition, type On } from "@flawtrail/db";

// What everything that asks the database something counts on (packages/db/src: client.ts, query.ts and sql.ts).
const hasDb = !!process.env.TEST_DATABASE_URL;
const TYPE = `test-${randomUUID().slice(0, 8)}`;

afterAll(async () => {
  if (!hasDb) return;
  await db.Job.where({ type: TYPE }).deleteAndCount();
  await closeDb();
});

const add = (payload: object = {}, to = db) => to.Job.create({ type: TYPE, payload: { ...payload } });
const jobs = () => count(db.Job.where({ type: TYPE }));

describe.skipIf(!hasDb)("the database", () => {
  it("never puts what is in a row in the error about it", async () => {
    const { id } = await add();
    const SECRET = "Stored XSS in the invoice of Kari Nordmann";
    const refused = {
      taken: () => db.Job.create({ id, type: TYPE, payload: {}, error: SECRET }),
      missing: () => db.RecoveryCode.create({ userId: SECRET, codeHash: "" }),
      empty: () => db.run(sql`UPDATE "Job" SET error = ${SECRET}, type = NULL WHERE id = ${id}`),
      broken: () => db.run(sql`UPDATE "Job" SET payload = ${`{"title": ${SECRET}`}::jsonb WHERE id = ${id}`),
    };
    for (const [why, save] of Object.entries(refused)) {
      const error = await save().then(() => null, (e: unknown) => e);
      expect(error, why).toBeInstanceOf(Error);
      expect(inspect(error, { depth: 10 }), why).not.toMatch(new RegExp(`Kari Nordmann|${id}`));
    }
  });

  it("goes on after its connections were cut", async () => {
    // Only its own: the other suites work in the same database.
    const pid = async (of = db) => (await of.rows(sql`SELECT pg_backend_pid() AS pid FROM pg_sleep(0.05)`, { pid: "int" }))[0]!.pid;
    const idle = await Promise.all(Array.from({ length: 5 }, () => pid()));
    const before = await jobs();
    const cut = db.transaction(async (tx) => {
      await add({}, tx);
      const all = [...idle, await pid(tx)];
      await db.run(sql`SELECT pg_terminate_backend(pid) FROM unnest(${all}::int[]) AS pid WHERE pid <> pg_backend_pid()`);
      await add({}, tx);
    });
    await expect(cut).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 100));
    expect(await Promise.all(Array.from({ length: 5 }, jobs))).toEqual(Array(5).fill(before));
  });

  it("undoes a transaction in another one by itself", async () => {
    const before = await jobs();
    await db.transaction(async (tx) => {
      await add({}, tx);
      await expect(tx.transaction(async (part) => { await add({}, part); await part.run(sql`SELECT 1 / 0`); })).rejects.toThrow("division by zero");
    });
    expect(await jobs()).toBe(before + 1);
  });

  it("doesn't take a missing value in Json for any value", () => {
    expect(() => db.Job.where((j) => holds(j.payload, { engagementId: undefined }))).toThrow('"engagementId"');
  });

  it("keeps dates in a list what they are", async () => {
    const at = new Date("2027-07-01T10:00:00.000Z");
    const { id } = there(await db.Job.create({ type: TYPE, payload: {}, runAfter: at }));
    expect(await db.rows(sql`SELECT id FROM "Job" WHERE type = ${TYPE} AND "runAfter" = ANY(${[at]}::timestamp[])`, { id: "text" })).toEqual([{ id }]);
  });

  it("finds what somebody typed, with * for anything and nothing else for more than it says", async () => {
    const found = async (rule: (j: On<"Job">) => Condition) => (await db.Job.where({ type: TYPE }).where((j) => j.lockedBy.isNotNull()).where(rule).select("error").all()).map((j) => j.error).sort();
    for (const error of ["nginx", "Nginx plus", "50% off", "50 off", "a_b", "axb", "a\\b"]) await db.Job.create({ type: TYPE, payload: {}, error, lockedBy: "1.28" });
    expect(await found((j) => matches(j.error, "NGINX"))).toEqual(["nginx"]);
    expect(await found((j) => matches(j.error, "nginx*"))).toEqual(["Nginx plus", "nginx"]);
    expect(await found((j) => matches(j.error, "plus", { part: true }))).toEqual(["Nginx plus"]);
    expect(await found((j) => matches(j.error, "50%*"))).toEqual(["50% off"]);
    expect(await found((j) => matches(j.error, "a_b"))).toEqual(["a_b"]);
    expect(await found((j) => matches(j.error, "a\\*"))).toEqual(["a\\b"]);
  });

  it("finds pairs, in two columns and in a list in Json", async () => {
    const found = async (rule: (j: On<"Job">) => Condition) => (await db.Job.where({ type: TYPE, createdById: "pairs" }).where(rule).select("error").all()).map((j) => j.error).sort();
    const parts = { parts: [{ name: "PHP", version: "8.3" }, { name: "zlib" }] };
    for (const [error, lockedBy, payload] of [["nginx", "1.28", parts], ["nginx", "1.26", {}], ["Jetty", "1.28", { parts: [] }]] as const) await db.Job.create({ type: TYPE, createdById: "pairs", payload: json(payload), error, lockedBy });
    expect(await found((j) => pairIn(j.error, j.lockedBy, [["nginx", "1.28"], ["Jetty", "1.26"]]))).toEqual(["nginx"]);
    expect(await found((j) => pairIn(j.error, j.lockedBy, [["nginx", "1.26"], ["Jetty", "1.28"]]))).toEqual(["Jetty", "nginx"]);
    for (const [name, version, n] of [["PHP", "8.3", 1], ["PHP", "8.4", 0], ["zlib", "", 1]] as const) expect(await found((j) => listsPair(j.payload, "parts", ["name", "version"], [[name, version]])), name).toHaveLength(n);
  });

  it("finds what lies in one of many ranges, a character at a time", async () => {
    // Lower case and capitals, and what a language would sort elsewhere.
    for (const [first, last] of [["b", "c"], ["B", "C"], ["d", "z"], ["e", "f"], ["a", "a"]] as const) await db.Job.create({ type: TYPE, payload: {}, createdById: `${TYPE}${first}`, error: `${TYPE}${last}`, lockedBy: "range" });
    const within = async (...ranges: [string, string][]) => (await db.Job.where({ type: TYPE, lockedBy: "range" }).where((j) => inRanges(j.createdById, j.error, ranges.map(([first, last]) => ({ first: TYPE + first, last: TYPE + last })))).select("createdById").all()).map((j) => j.createdById!.slice(TYPE.length)).sort();
    expect(await within(["b", "c"])).toEqual(["b"]);
    expect(await within(["A", "Z"], ["a", "a"], ["d", "g"])).toEqual(["B", "a", "e"]);
    // One that goes on after the range isn't in it.
    expect(await within(["d", "y"])).toEqual(["e"]);
    expect(await within()).toEqual([]);
  });
});
