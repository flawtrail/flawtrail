import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { addAll, closeDb, everything, sql, there } from "@flawtrail/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { standIn } from "../../../packages/db/src/dev/stand-in";
import { testDatabase } from "../../worker/test/database";

await testDatabase("_home_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

it("leaves an engagement out of the menu that is deleted while it is read", async () => {
  const there = { id: "e1", code: "PT-1", title: "Still there", status: "active" };
  for (const [name, value] of Object.entries({
    defineEventHandler: (f: unknown) => f,
    requireUser: async () => ({ id: "ann" }),
    queryValid: () => ({ counts: "1" }),
    waitingFor: async () => ({ counts: async () => ({ inbox: 2 }) }),
    engagementScope: async () => everything,
    db: standIn({ EngagementView: [{ engagement: null }, { engagement: there }] }),
  })) vi.stubGlobal(name, value);
  const { default: home } = (await import("../server/api/home.get")) as unknown as { default: (e: unknown) => Promise<unknown> };
  expect(await home({})).toEqual({ counts: { inbox: 2 }, recent: [there] });
  vi.unstubAllGlobals();
});

// Against a real PostgreSQL in a database of its own; skipped without DATABASE_URL.
describe.skipIf(!hasDb)("what happened lately", () => {
  const utils: Record<string, unknown> = {};
  beforeAll(async () => {
    vi.stubGlobal("defineEventHandler", (f: unknown) => f);
    const folder = join(import.meta.dirname, "../server/utils");
    for (const f of ["insights.ts", "customers.ts", ...(await readdir(folder))]) {
      if (!f.endsWith(".ts")) continue;
      for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(folder, f)))) vi.stubGlobal(name, (utils[name] = value));
    }
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "ActivityEvent" CASCADE`);
    await db.Role.create({ id: "tester", key: "tester", name: "Tester", permissions: ["findings.write"] });
    await addAll(db, "User", ["aisha", "jonas"].map((id) => ({ id, email: `${id}@fjord.example`, name: id, roleId: "tester" })));
    for (const id of ["ours", "theirs"]) await db.Engagement.create({ id, code: id, title: id, type: "web_app", status: "active" });
    await db.EngagementMember.create({ engagementId: "ours", userId: "aisha", role: "lead" });
    const did = (actorId: string | null, action: string, engagementId: string) => ({ actorId, action, entityType: "engagement", entityId: engagementId, engagementId });
    await addAll(db, "ActivityEvent", [did("aisha", "updated_team", "ours"), did("jonas", "updated_engagement", "ours"), did(null, "opened_report_link", "ours"), did(null, "opened_report_link", "theirs")]);
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await closeDb();
  });

  it("is what others did where somebody works, and what nobody here did", async () => {
    const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");
    const { loadWidgets } = utils as typeof import("../server/utils/dashboard");
    const { waitingFor } = utils as typeof import("../server/utils/home");
    const aisha = accountOf(there(await db.User.where({ id: "aisha" }).with(ACCOUNT).first()));
    const { activity } = await loadWidgets(await waitingFor(aisha), ["activity"]);
    expect(activity!.map((e) => [e.action, e.actor?.id ?? null, e.engagement?.id]).sort()).toEqual([["opened_report_link", null, "ours"], ["updated_engagement", "jonas", "ours"]]);
  });
});
