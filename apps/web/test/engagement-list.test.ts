import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addAll, closeDb, type New, sql, there } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// What the list of engagements counts, and for whom. Against a real PostgreSQL in a
// database of its own; skipped without DATABASE_URL.

await testDatabase("_engagement_list_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");

const DAY = 86_400_000;
const PAST = new Date(Date.now() - DAY);
const AHEAD = new Date(Date.now() + DAY);
const none = { triage: 0, inReview: 0, draft: 0, ready: 0, noSystem: 0, unseen: 0, open: 0, overdue: 0 };

interface Item {
  code: string;
  view: string;
  findings: unknown;
  systems: { id: string }[];
  team: { id: string; role: string }[];
}

describe.skipIf(!hasDb)("the list of engagements", () => {
  const list = async (who: string) => {
    const { default: route } = (await import("../server/api/engagements/index.get")) as unknown as { default: (e: { who: string }) => Promise<{ items: Item[] }> };
    return Object.fromEntries((await route({ who })).items.map((e) => [e.code, e]));
  };

  beforeAll(async () => {
    vi.stubGlobal("getQuery", () => ({}));
    vi.stubGlobal("requireUser", async (e: { who: string }) => accountOf(there(await db.User.where({ id: e.who }).with(ACCOUNT).first())));
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "Finding", "System", "OrgSettings" CASCADE`);
    const roles = { tests: ["findings.write"], owns: ["remediation.manage"], sees: ["engagements.view_all"], looks: ["systems.view_all"] };
    await addAll(db, "Role", Object.entries(roles).map(([id, permissions]) => ({ id, key: id, name: id, permissions })));
    const people = { tester: "tests", owner: "owns", neighbour: "owns", viewer: "sees", reader: "looks" };
    await addAll(db, "User", Object.entries(people).map(([id, roleId]) => ({ id, email: `${id}@nordlys.invalid`, name: id, roleId })));
    for (const [id, userId] of [["portal", "owner"], ["intranet", "neighbour"]] as const) await db.System.create({ id, key: id.toUpperCase(), name: id, owners: (s) => s.create({ userId }) });
    for (const code of ["SHOP", "EMPTY", "AWAY"]) await db.Engagement.create({ id: code, code, title: code, type: "web_app", status: "delivered", deliveredAt: PAST, lock: code === "AWAY" ? "locked" : "", members: (e) => e.create([{ userId: "tester", role: "lead" }]), systems: (e) => e.create([{ systemId: "portal" }, { systemId: "intranet" }]) });
    const findings: Partial<New<"Finding">>[] = [
      { severity: "critical", state: "ready", systemId: "portal", releasedAt: PAST, status: "open", dueAt: PAST },
      { severity: "high", state: "ready", systemId: "portal", releasedAt: PAST, status: "in_progress", dueAt: AHEAD },
      { severity: "high", state: "ready", systemId: "intranet", releasedAt: PAST, status: "ready_for_retest" },
      // Fixed, so it isn't late any more.
      { severity: "low", state: "ready", systemId: "intranet", releasedAt: PAST, status: "resolved", dueAt: PAST },
      { severity: "low", state: "ready", systemId: "portal", releasedAt: PAST, status: "risk_accepted" },
      { severity: "medium", state: "ready", systemId: "portal" },
      { severity: "medium", state: "ready" },
      // Released, but nobody was asked to fix it.
      { severity: "medium", state: "ready", releasedAt: PAST, status: "open" },
      { severity: "info", state: "draft", systemId: "portal" },
      { severity: "info", state: "changes_requested" },
      { severity: "info", state: "in_review" },
      { severity: "critical", state: "triage" },
      { severity: "critical", state: "dismissed", systemId: "portal", releasedAt: PAST, status: "open", dueAt: PAST },
    ];
    await addAll(db, "Finding", findings.map((f, i) => ({ engagementId: "SHOP", title: `Finding ${i}`, number: i, ...f })));
    const away = { engagementId: "AWAY", createdAt: PAST };
    await addAll(db, "LockedFinding", [
      { ...away, id: "a", severity: "high", state: "ready", status: "open", systemId: "portal", releasedAt: PAST, dueAt: PAST },
      { ...away, id: "b", severity: "low", state: "draft", systemId: "portal" },
      { ...away, id: "c", severity: "low", state: "triage" },
      { ...away, id: "d", severity: "low", state: "dismissed" },
    ]);
  });
  afterAll(async () => {
    await closeDb();
    vi.unstubAllGlobals();
  });

  it("counts everything for the team, and for whoever sees all engagements", async () => {
    for (const who of ["tester", "viewer"]) {
      const { SHOP, EMPTY, AWAY } = await list(who);
      expect(SHOP, who).toMatchObject({ view: "full", team: [{ id: "tester", role: "lead" }], findings: { severity: { critical: 1, high: 2, medium: 3, low: 2, info: 3 }, total: 11, triage: 1, inReview: 1, draft: 2, ready: 8, noSystem: 1, unseen: 1, open: 4, overdue: 1 } });
      expect(EMPTY!.findings, who).toEqual({ severity: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, total: 0, ...none });
      // Nobody can work on what is locked away.
      expect(AWAY!.findings, who).toEqual({ severity: { critical: 0, high: 1, medium: 0, low: 1, info: 0 }, total: 2, ...none });
    }
  });

  it("counts what was released to them for everybody else", async () => {
    const { SHOP, AWAY } = await list("owner");
    expect(SHOP).toMatchObject({ view: "released", systems: [{ id: "portal" }], findings: { severity: { critical: 1, high: 1, medium: 0, low: 1, info: 0 }, total: 3, ...none, ready: 3, open: 2, overdue: 1 } });
    expect(AWAY).toMatchObject({ view: "released", findings: { severity: { critical: 0, high: 1, medium: 0, low: 0, info: 0 }, total: 1, ...none } });
    expect((await list("neighbour")).SHOP).toMatchObject({ systems: [{ id: "intranet" }], findings: { severity: { critical: 0, high: 1, medium: 0, low: 1, info: 0 }, total: 2, ...none, ready: 2, open: 1 } });
    expect((await list("reader")).SHOP).toMatchObject({ view: "released", findings: { severity: { critical: 1, high: 2, medium: 1, low: 2, info: 0 }, total: 6, ...none, ready: 6, unseen: 1, open: 4, overdue: 1 } });
  });
});
