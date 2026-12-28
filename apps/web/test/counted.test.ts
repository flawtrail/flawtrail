import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { addAll, closeDb, everything, has, nothing, only, sql, type New, type Sql } from "@flawtrail/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "../server/utils/auth";
import { testDatabase } from "../../worker/test/database";

// What the database counts for Insights and the page of systems, for everybody within their own reach.
// Against a real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_counted_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("defineEventHandler", <T>(handler: T) => handler);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");
const { engagementScope, findingScope, lockedFindingScope } = utils as typeof import("../server/utils/access");
const { computeInsights } = utils as typeof import("../server/utils/insights");
const { findingListItem, findingListSelect, withNames } = utils as typeof import("../server/utils/findings");
const { default: systems } = (await import("../server/api/systems/index.get")) as unknown as { default: (event: unknown) => Promise<{ items: { id: string }[] }> };

const DAY = 86_400_000;
const now = Date.now();
/** So many days ago; below zero is still to come. */
const ago = (days: number) => new Date(now - days * DAY);

const ROLES = {
  chief: ["engagements.view_all", "engagements.manage", "systems.view_all", "systems.manage", "insights.view"],
  analyst: ["systems.view_all", "insights.view"],
  contact: ["systems.view_all", "remediation.manage"],
  tester: ["findings.write"],
  owner: ["remediation.manage"],
  guest: [],
};
const PEOPLE = {
  chief: { roleId: "chief" },
  /** Only sees what was released. */
  analyst: { roleId: "analyst" },
  /** On the team of "app". */
  tester: { roleId: "tester" },
  /** Of the shop. */
  owner: { roleId: "owner" },
  /** In the group that looks after the mail server. */
  "in a group": { roleId: "owner" },
  /** Was asked to fix one finding in the mail server. */
  fixer: { roleId: "owner" },
  "at alder": { roleId: "contact", customerId: "alder" },
  "for alder": { roleId: "analyst", someCustomers: true },
  guest: { roleId: "guest" },
};

describe.skipIf(!hasDb)("counting in the database", () => {
  const viewers: Record<string, SessionUser> = {};

  beforeAll(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Customer", "System", "Engagement", "Group", "OrgSettings" CASCADE`);
    await addAll(db, "Role", Object.entries(ROLES).map(([id, permissions]) => ({ id, key: id, name: id, permissions })));
    await db.Customer.create({ id: "alder", key: "ALDER", name: "Alder" });
    await addAll(db, "User", Object.entries(PEOPLE).map(([id, more]) => ({ id, email: `${id.replaceAll(" ", ".")}@nordlys.invalid`, name: id, ...more })));
    await db.CustomerStaff.create({ userId: "for alder", customerId: "alder" });
    await db.Group.create({ id: "ops", name: "Operations", members: (m) => m.create([{ userId: "in a group" }]) });
    await addAll(db, "System", [
      { id: "shop", key: "SHOP", name: "Shop" },
      { id: "mail", key: "MAIL", name: "Mail server" },
      { id: "portal", key: "PORTAL", name: "Portal", customerId: "alder" },
    ]);
    await db.SystemOwner.create({ systemId: "shop", userId: "owner" });
    await db.SystemOwnerGroup.create({ systemId: "mail", groupId: "ops" });
    const test = (id: string, more: Partial<New<"Engagement">>) => ({ id, code: id.toUpperCase(), title: id, type: "web_app", ...more });
    await addAll(db, "Engagement", [
      test("app", { status: "active" }),
      test("net", { status: "delivered", deliveredAt: ago(20) }),
      test("last-year", { status: "closed", deliveredAt: ago(300) }),
      test("away", { status: "closed", deliveredAt: ago(100), lock: "locked" }),
      test("alders", { status: "delivered", deliveredAt: ago(10), customerId: "alder" }),
    ]);
    await addAll(db, "EngagementSystem", [["app", "shop"], ["net", "shop"], ["net", "mail"], ["last-year", "mail"], ["away", "shop"], ["alders", "portal"]].map(([engagementId, systemId]) => ({ engagementId: engagementId!, systemId: systemId! })));
    await db.EngagementMember.create({ engagementId: "app", userId: "tester", role: "lead" });

    const finding = (id: string, engagementId: string, systemId: string | null, severity: string, more: Partial<New<"Finding">> = {}) => ({ id, engagementId, systemId, severity, title: id, ...more });
    await addAll(db, "Finding", [
      finding("draft", "app", "shop", "critical"),
      finding("open", "net", "shop", "critical", { releasedAt: ago(20), status: "open", dueAt: ago(5) }),
      finding("in-progress", "net", "shop", "high", { releasedAt: ago(20), status: "in_progress", dueAt: ago(-10) }),
      finding("accepted", "net", "shop", "high", { releasedAt: ago(20), status: "risk_accepted", dueAt: ago(5), statusChangedAt: ago(8) }),
      finding("fixed-in-time", "net", "mail", "medium", { releasedAt: ago(20), status: "resolved", dueAt: ago(5), resolvedAt: ago(16), statusChangedAt: ago(16) }),
      finding("fixed-late", "net", "mail", "medium", { releasedAt: ago(20), status: "resolved", dueAt: ago(15), resolvedAt: ago(9), statusChangedAt: ago(9) }),
      finding("no-mistake", "net", "mail", "medium", { releasedAt: ago(20), status: "false_positive", dueAt: ago(5), statusChangedAt: ago(8) }),
      finding("long-ago", "last-year", "mail", "low", { releasedAt: ago(300), status: "resolved", dueAt: ago(200), resolvedAt: ago(250), statusChangedAt: ago(250) }),
      finding("nowhere", "last-year", null, "low", { releasedAt: ago(300), status: "open" }),
      finding("alders", "alders", "portal", "high", { releasedAt: ago(10), status: "open", dueAt: ago(1) }),
    ]);
    await db.FindingFixer.create({ findingId: "fixed-late", userId: "fixer" });
    const locked = (id: string, severity: string, more: Partial<New<"LockedFinding">>) => ({ id, engagementId: "away", systemId: "shop", severity, state: "ready", createdAt: ago(110), releasedAt: ago(100), ...more });
    await addAll(db, "LockedFinding", [
      locked("away-fixed", "medium", { status: "resolved", dueAt: ago(50), resolvedAt: ago(90), statusChangedAt: ago(90) }),
      // Nobody can fix this one any more, so it isn't late.
      locked("away-open", "critical", { status: "open", dueAt: ago(50), fixerIds: ["fixer"] }),
      locked("away-draft", "low", { releasedAt: null, status: null }),
    ]);

    for (const u of await db.User.with(ACCOUNT).all()) viewers[u.id] = accountOf(u);
    const tester = viewers.tester!;
    viewers["key for one"] = { ...tester, onlyIn: ["app"] };
    viewers["key for another"] = { ...tester, onlyIn: ["net"] };
    viewers["their own key"] = { ...tester, actsFor: { ...tester, via: "own", app: "script", everywhere: false, engagementIds: ["app", "net"], direct: true, endsAt: null, aiBlockedLabels: null } };
  });
  afterAll(async () => {
    await closeDb();
    vi.unstubAllGlobals();
  });

  const idsOf = async (from: Sql) => (await db.rows(sql`SELECT id FROM ${from} ORDER BY id`, { id: "text" })).map((r) => r.id);

  it("reads the rows that somebody sees, as Prisma does", async () => {
    const seen: Record<string, number[]> = {};
    for (const [who, me] of Object.entries(viewers)) {
      const [findings, locked, engagements] = await Promise.all([findingScope(me), lockedFindingScope(me), engagementScope(me)]);
      const both = {
        Finding: [await idsOf(only("Finding", findings)), await db.Finding.where(findings).select("id").orderBy((f) => f.id.asc()).all()],
        LockedFinding: [await idsOf(only("LockedFinding", locked)), await db.LockedFinding.where(locked).select("id").orderBy((f) => f.id.asc()).all()],
        Engagement: [await idsOf(only("Engagement", engagements)), await db.Engagement.where(engagements).select("id").orderBy((e) => e.id.asc()).all()],
      };
      for (const [table, [ours, prismas]] of Object.entries(both)) expect(ours, `${table}: ${who}`).toEqual((prismas as { id: string }[]).map((r) => r.id));
      seen[who] = Object.values(both).map(([ours]) => ours!.length);
    }
    // Findings, locked away findings and engagements.
    expect(seen).toEqual({
      chief: [10, 3, 5],
      analyst: [9, 2, 4],
      tester: [1, 0, 1],
      owner: [3, 2, 2],
      "in a group": [4, 0, 2],
      fixer: [1, 1, 0],
      "at alder": [1, 0, 1],
      "for alder": [1, 0, 1],
      guest: [0, 0, 0],
      "key for one": [1, 0, 1],
      "key for another": [0, 0, 0],
      "their own key": [1, 0, 1],
    });
    expect(await idsOf(only("Finding", nothing))).toEqual([]);
    expect(await idsOf(only("Finding", everything))).toHaveLength(10);
  });

  it("never lets a rule about one table end up with other rows", async () => {
    const mine = only("Finding", (f) => f.id.eq("open"));
    const asked = (query: Sql) => db.rows(query, { id: "text" });
    // It brings its table along, and that keeps its name.
    expect(await asked(sql`SELECT f.id FROM "Finding" f JOIN ${mine} ON "Finding"."engagementId" = f."engagementId" AND f.id = 'in-progress'`)).toEqual([{ id: "in-progress" }]);
    expect(await asked(sql`SELECT id FROM ${mine} UNION ALL SELECT id FROM ${only("LockedFinding", everything)} WHERE status = 'open' ORDER BY id`)).toEqual([{ id: "away-open" }, { id: "open" }]);
    // Under another name, twice, or as a condition of some other table.
    await expect(asked(sql`SELECT id FROM ${mine} f`)).rejects.toThrow("syntax error");
    await expect(asked(sql`SELECT f.id FROM ${mine}`)).rejects.toThrow('missing FROM-clause entry for table "f"');
    await expect(asked(sql`SELECT "Finding".id FROM "Finding", ${mine}`)).rejects.toThrow('table name "Finding" specified more than once');
    await expect(asked(sql`SELECT id FROM "LockedFinding" WHERE ${mine}`)).rejects.toThrow("syntax error");
    // A condition by itself doesn't get into SQL at all.
    for (const condition of [everything(), nothing()]) await expect(asked(sql`SELECT id FROM "LockedFinding" WHERE ${condition}`)).rejects.toThrow("SQL can't take this value");
    let tagged: unknown;
    db.Finding.where((f) => (tagged = has(f.tags, "x")) as ReturnType<typeof has>);
    await expect(asked(sql`SELECT id FROM "Finding" WHERE ${tagged}`)).rejects.toThrow("SQL can't take this value");
  });

  it("counts what was found and fixed, and what kept its deadline", async () => {
    const none = { met: 0, missed: 0, rate: null };
    const never = { count: 0, meanDays: null, medianDays: null };
    const month = await computeInsights(viewers.chief!, "30d");
    expect(month.sla).toEqual({ bySeverity: { critical: { met: 0, missed: 1, rate: 0 }, high: { met: 1, missed: 1, rate: 50 }, medium: { met: 1, missed: 1, rate: 50 }, low: none, info: none }, overall: { met: 2, missed: 3, rate: 40 } });
    expect(month.mttr).toEqual({ bySeverity: { critical: never, high: never, medium: { count: 2, meanDays: 7.5, medianDays: 7.5 }, low: never, info: never }, overall: { count: 2, meanDays: 7.5, medianDays: 7.5 } });
    expect([month.foundTotal, month.resolvedTotal]).toEqual([7, 2]);
    expect(month.found.reduce((n, week) => n + week.medium, 0)).toBe(3);

    // With what was locked away since: one that was fixed after 10 days counts, and one that was still open isn't late.
    const all = await computeInsights(viewers.chief!, "all");
    expect(all.mttr.overall).toEqual({ count: 4, meanDays: 18.8, medianDays: 10.5 });
    expect(all.sla.overall).toEqual({ met: 4, missed: 3, rate: 57.1 });
    expect(all.sla.bySeverity.critical).toEqual({ met: 0, missed: 1, rate: 0 });
    expect([all.foundTotal, all.resolvedTotal]).toEqual([11, 4]);

    // Behind a wall, and with a customer chosen.
    for (const alders of [await computeInsights(viewers["for alder"]!, "all"), await computeInsights(viewers.chief!, "all", "alder")]) {
      expect([alders.foundTotal, alders.resolvedTotal, alders.sla.overall]).toEqual([1, 0, { met: 0, missed: 1, rate: 0 }]);
    }
  });

  it("puts the names beside the findings of a list", async () => {
    await db.FindingFixerGroup.create({ findingId: "fixed-late", groupId: "ops", createdAt: ago(18) });
    await db.FindingFixer.where({ findingId: "fixed-late", userId: "fixer" }).updateAndCount({ createdAt: ago(17) });
    await db.FindingFixer.create({ findingId: "fixed-late", userId: "owner", createdAt: ago(19) });
    await db.Finding.where({ id: "fixed-late" }).updateAndCount({ assigneeId: "tester", createdById: "chief" });
    const asked = (requestNote: string, days: number, more: Partial<New<"Retest">> = {}) => ({ findingId: "fixed-late", requestNote, requestedAt: ago(days), requestedById: "owner", ...more });
    await addAll(db, "Retest", [asked("Now it is fixed.", 10), asked("Try it.", 12), asked("Done.", 8, { result: "failed" })]);
    await addAll(db, "Evidence", [{ findingId: "fixed-late", kind: "note" }, { findingId: "fixed-late", kind: "note", internal: true }]);

    const rows = await withNames(await db.Finding.where((f) => f.id.in(["fixed-late", "nowhere"])).orderBy((f) => f.id.asc()).with(findingListSelect).all());
    const [late, nowhere] = rows.map((f) => findingListItem(f, "full"));
    expect(late).toMatchObject({
      engagement: { id: "net", code: "NET", title: "net" },
      system: { id: "mail", key: "MAIL", name: "Mail server" },
      assignee: { id: "tester", name: "tester" },
      createdBy: { id: "chief", name: "chief", kind: "human" },
      evidenceCount: 2,
      retestRequest: { note: "Now it is fixed.", requestedAt: ago(10).toISOString(), requestedBy: { id: "owner", name: "owner" } },
    });
    // The first who was asked first, people and groups together.
    expect(late!.fixers.map((x) => [x.kind, x.id])).toEqual([["person", "owner"], ["group", "ops"], ["person", "fixer"]]);
    expect(nowhere).toMatchObject({ engagement: { id: "last-year" }, system: null, assignee: null, createdBy: null, fixers: [], evidenceCount: 0, retestRequest: null });
    expect(findingListItem(rows[0]!, "released")).toMatchObject({ assignee: null, createdBy: null, evidenceCount: 1 });
    expect(await withNames([])).toEqual([]);
  });

  it("shows the risk of each system and its last test, as far as somebody sees them", async () => {
    const shown = async (who: string) => {
      vi.stubGlobal("requireUser", async () => viewers[who]);
      vi.stubGlobal("queryValid", () => ({}));
      return Object.fromEntries((await systems({})).items.map(({ id, ...s }) => [id, s]));
    };
    const open = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    const shop = { engagements: 3, lastTested: ago(20).toISOString(), lastEngagement: { id: "net", code: "NET" }, risk: { open: { ...open, critical: 1, high: 1 }, overdue: 1, accepted: 1 } };
    const chief = await shown("chief");
    expect(Object.keys(chief)).toEqual(["mail", "portal", "shop"]);
    expect(chief.shop).toMatchObject(shop);
    expect(chief.mail).toMatchObject({ engagements: 2, lastEngagement: { id: "net" }, risk: { open, overdue: 0, accepted: 0 } });
    // Not that it is being tested right now.
    expect((await shown("owner")).shop).toMatchObject({ ...shop, engagements: 2 });
    // Whoever is on the team sees that, and none of the tests before.
    expect((await shown("tester")).shop).toMatchObject({ engagements: 1, lastTested: null, lastEngagement: null, risk: { open, overdue: 0, accepted: 0 } });
    expect(await shown("at alder")).toMatchObject({ portal: { engagements: 1, risk: { open: { ...open, high: 1 }, overdue: 1, accepted: 0 } } });
  });
});
