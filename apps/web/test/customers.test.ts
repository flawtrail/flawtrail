import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addAll, closeDb, sql } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// Who is left outside when something, or somebody, moves to a customer. Against a real
// PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_customers_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { whatMoves } = utils as typeof import("../server/utils/customers");
const { leaveOtherGroups } = utils as typeof import("../server/utils/groups");

describe.skipIf(!hasDb)("moving to a customer", () => {
  const PEOPLE = {
    colleague: {},
    /** Colleagues who are let in to one customer only. */
    "for alder": { someCustomers: true },
    "for birch": { someCustomers: true },
    "at alder": { customerId: "alder" },
    "at birch": { customerId: "birch" },
  };
  const everybody = Object.keys(PEOPLE);

  beforeAll(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Customer", "OrgSettings" CASCADE`);
    await db.Role.create({ id: "owns", key: "owns", name: "Owner", permissions: ["remediation.manage"] });
    await addAll(db, "Customer", ["alder", "birch"].map((id) => ({ id, key: id.toUpperCase(), name: id })));
    await addAll(db, "User", Object.entries(PEOPLE).map(([id, more]) => ({ id, email: `${id.replace(" ", ".")}@nordlys.invalid`, name: id, roleId: "owns", ...more })));
    await addAll(db, "CustomerStaff", [{ userId: "for alder", customerId: "alder" }, { userId: "for birch", customerId: "birch" }]);
  });
  beforeEach(async () => {
    await db.run(sql`TRUNCATE "System", "Engagement", "Finding", "Group" CASCADE`);
    for (const [id, customerId] of [["ours", null], ["alder's", "alder"], ["birch's", "birch"]] as const) await db.Group.create({ id, name: id, customerId, members: (m) => m.create(everybody.map((userId) => ({ userId }))) });
  });
  afterAll(async () => {
    await closeDb();
    vi.unstubAllGlobals();
  });

  const outside = {
    alder: ["at birch", "for birch", "birch's"],
    // What is the organisation's own is for colleagues who aren't limited.
    nobody: ["at alder", "at birch", "for alder", "for birch", "alder's", "birch's"],
  };

  it("names everybody who would lose the system they own", async () => {
    await db.System.create({ id: "portal", key: "PORTAL", name: "Portal", owners: (o) => o.create(everybody.map((userId) => ({ userId }))), ownerGroups: (o) => o.create(["ours", "alder's", "birch's"].map((groupId) => ({ groupId }))) });
    expect((await whatMoves(db, { systemIds: ["portal"], engagementIds: [] }, "alder")).shutOut).toEqual(outside.alder);
    expect((await whatMoves(db, { systemIds: ["portal"], engagementIds: [] }, null)).shutOut).toEqual(outside.nobody);
  });

  it("names everybody who would lose what they fix, or the team they are on", async () => {
    await db.Engagement.create({ id: "shop", code: "PT-1", title: "Shop", type: "web_app" });
    await db.Finding.create({ engagementId: "shop", title: "XSS", fixers: (f) => f.create(everybody.map((userId) => ({ userId }))) });
    const moved = async (to: string | null) => (await whatMoves(db, { systemIds: [], engagementIds: ["shop"] }, to)).shutOut;
    expect(await moved("alder")).toEqual(outside.alder.slice(0, 2));
    await db.run(sql`TRUNCATE "Finding" CASCADE`);
    await db.EngagementMember.create({ engagementId: "shop", userId: "colleague", role: "lead" });
    expect(await moved("alder")).toEqual([]);
    await addAll(db, "EngagementMember", everybody.slice(1).map((userId) => ({ engagementId: "shop", userId })));
    // Nobody at a customer is on a team.
    expect(await moved("alder")).toEqual(["at alder", "at birch", "for birch"]);
  });

  it("takes a person out of the groups that aren't for them any more", async () => {
    const left = async (id: string, customerId: string | null, someCustomers = false) => (await leaveOtherGroups(db, { id, customerId, someCustomers })).sort();
    expect(await left("colleague", null)).toEqual([]);
    expect(await left("colleague", "alder")).toEqual(["birch's", "ours"]);
    expect(await left("for alder", null, true)).toEqual(["birch's"]);
    const still = await db.GroupMember.where((m) => m.userId.in(["colleague", "for alder"])).orderBy([(m) => m.userId.asc(), (m) => m.groupId.asc()]).select("userId", "groupId").all();
    expect(still.map((m) => `${m.userId}: ${m.groupId}`)).toEqual(["colleague: alder's", "for alder: alder's", "for alder: ours"]);
  });
});
