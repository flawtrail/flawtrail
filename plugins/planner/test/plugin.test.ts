import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { buildPlugin } from "@flawtrail/plugin-kit/build";
import { closeSandboxes, testPlugin, type TestOptions } from "@flawtrail/plugin-kit/testing";
import type { Plan } from "../src/server.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

const SHOWN = { from: "2027-01-04", to: "2027-04-04" };
type Given = NonNullable<TestOptions["engagements"]>[number];
const at = (day: string) => `${day}T00:00:00.000Z`;
const given = (id: string, status: string, start?: string, end?: string): Given => ({ id, code: id.toUpperCase(), title: `Test ${id}`, status, startDate: start ? at(start) : null, endDate: end ? at(end) : null, team: [{ id: "u7", name: "Ingrid Solheim", role: "lead" }] });
const start = (engagements: Given[] = [], more: TestOptions = {}) => testPlugin(folder, { engagements, person: { id: "u1", name: "Ada" }, ...more });

it("asks for engagements, people and when they are away and nothing else, and never puts text in as HTML", async () => {
  const { manifest, views } = JSON.parse((await buildPlugin(folder)).text);
  expect(manifest).toMatchObject({ permissions: ["read:engagements", "read:people", "read:away"], calls: ["plan", "remember"] });
  expect([manifest.hosts ?? [], manifest.settings ?? [], manifest.events ?? []]).toEqual([[], [], []]);
  expect(views.planning.script).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write|fetch\(/);
  // Flawtrail's own colours only, so light, dark and the organisation's look all work.
  expect(views.planning.css).not.toMatch(/:[^;{}]*#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
});

describe("the widget", () => {
  const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  it("says who is booked twice, and links to where it can be changed", async () => {
    const p = await start([given("a", "active", soon(1), soon(8)), given("b", "planned", soon(6), soon(12)), { ...given("c", "planned", soon(20), soon(25)), team: [] }, given("d", "planned"), given("e", "delivered")]);
    const widget = (await p.widget("attention"))!;
    expect(widget.href).toBe("/plugins/planner/planning");
    expect(widget.blocks).toMatchObject([
      { title: "1 person booked twice", items: [{ text: "Ingrid Solheim", href: "/plugins/planner/planning" }] },
      { title: "1 without a tester", items: [{ text: "Test c", href: "/engagements/c" }] },
      { title: "1 without dates", items: [{ text: "Test d", href: "/engagements/d" }] },
    ]);
    expect(JSON.stringify(widget)).not.toContain("Test e");
  });
  it("shows the first few of many", async () => {
    const p = await start(Array.from({ length: 9 }, (_, i) => given(`e${i}`, "planned")));
    expect((await p.widget("attention"))!.blocks).toMatchObject([{ items: [{ text: "Test e0" }, {}, {}, { text: "6 more", href: "/plugins/planner/planning" }] }]);
  });
  it("says that all is well, and is empty without anything planned", async () => {
    expect((await (await start([given("a", "active", soon(1), soon(8))])).widget("attention"))!.blocks).toMatchObject([{ type: "text", text: expect.stringContaining("nobody is booked twice") }]);
    expect(await (await start([given("a", "closed", "2026-01-05", "2026-01-09")])).widget("attention")).toBeNull();
  });
});

describe("the plan", () => {
  it("has what the screen needs, and no more", async () => {
    const p = await start([{ ...given("a", "active", "2027-01-11", "2027-01-22"), type: "api", customer: "Fjellnett", summary: "Not for this screen", canManage: true }]);
    expect(await p.call("plan", SHOWN)).toEqual({
      engagements: [{ id: "a", code: "A", title: "Test a", type: "api", status: "active", customer: "Fjellnett", start: "2027-01-11", end: "2027-01-22", team: [{ id: "u7", name: "Ingrid Solheim", role: "lead" }], canManage: true }],
      testers: [],
      away: [],
      complete: true,
      choice: null,
    });
  });

  it("has every open one, delivered ones only in the time asked for, and never a cancelled one", async () => {
    const p = await start([
      given("planned-later", "planned", "2027-09-06", "2027-09-17"),
      given("planned-undated", "planned"),
      given("reporting-before", "reporting", "2026-10-05", "2026-10-16"),
      given("delivered-inside", "delivered", "2026-12-14", "2027-01-04"),
      given("closed-inside", "closed", "2027-04-04", "2027-04-09"),
      given("delivered-before", "delivered", "2026-12-14", "2027-01-03"),
      given("closed-after", "closed", "2027-04-05", "2027-04-09"),
      given("delivered-undated", "delivered"),
      given("cancelled", "cancelled", "2027-01-11", "2027-01-22"),
    ]);
    const plan = (await p.call("plan", SHOWN)) as Plan;
    expect(plan.engagements.map((e) => e.id)).toEqual(["planned-later", "planned-undated", "reporting-before", "delivered-inside", "closed-inside"]);
  });

  it("has everyone whose role lets them test, whatever it is called", async () => {
    const people = [
      { id: "u1", name: "Ada", role: "Pentester" },
      { id: "u2", name: "Amina", role: "External consultant", vendor: "Fjellvakt" },
      { id: "u3", name: "Dina", role: "Red teamer" },
      { id: "u4", name: "Ingrid", role: "Security lead", canPlan: true },
      { id: "u5", name: "Olav", role: "System owner", canTest: false },
      ...Array.from({ length: 300 }, (_, i) => ({ id: `v${i}`, name: `Tester ${i}` })),
    ];
    const { testers } = (await (await start([], { people })).call("plan", SHOWN)) as Plan;
    expect(testers).toHaveLength(304);
    expect(testers.slice(0, 4)).toEqual([
      { id: "u1", name: "Ada", job: "Pentester", always: true },
      { id: "u2", name: "Amina", job: "External consultant, Fjellvakt", always: true },
      { id: "u3", name: "Dina", job: "Red teamer", always: true },
      { id: "u4", name: "Ingrid", job: "Security lead", always: false },
    ]);
  });

  it("knows when everyone is away, when Flawtrail does", async () => {
    const away = Array.from({ length: 230 }, (_, i) => ({ id: `a${i}`, personId: `u${i}`, kind: "conference" as const, name: "DEF CON", startDate: "2027-08-05", endDate: "2027-08-08" }));
    const plan = (await (await start([], { away })).call("plan", SHOWN)) as Plan;
    expect(plan.away).toHaveLength(230);
    expect(plan.away[0]).toEqual({ person: "u0", kind: "conference", name: "DEF CON", start: "2027-08-05", end: "2027-08-08" });
  });

  it("reads page after page", async () => {
    const many = Array.from({ length: 450 }, (_, i) => given(`p${i}`, i % 3 ? "planned" : "closed", "2027-02-01", "2027-02-05"));
    const plan = (await (await start(many)).call("plan", SHOWN)) as Plan;
    expect(plan.complete).toBe(true);
    expect(new Set(plan.engagements.map((e) => e.id)).size).toBe(450);
    expect(plan.engagements).toHaveLength(450);
  });

  it("stops before the limit of one run and says so, the open ones first", async () => {
    const old = Array.from({ length: 30_100 }, (_, i) => given(`c${i}`, "closed", "2020-01-06", "2020-01-10"));
    const plan = (await (await start([...old, given("open", "planned", "2027-02-01", "2027-02-05")])).call("plan", SHOWN)) as Plan;
    expect(plan).toMatchObject({ complete: false, engagements: [{ id: "open" }] });
  });

  it("refuses nonsense with a sentence", async () => {
    const p = await start([given("a", "planned")]);
    const nonsense = [undefined, null, "January", 12, [], ["2027-01-04", "2027-04-04"], {}, { from: "2027-01-04" }, { from: 20457, to: 20547 }, { from: "2027-02-30", to: "2027-04-04" }, { from: "2027-04-04", to: "2027-01-04" }, { from: "2020-01-01", to: "2030-01-01" }, { from: { from: "2027-01-04" }, to: null }];
    for (const input of nonsense) await expect(p.call("plan", input)).rejects.toThrow("Choose a first and a last day, at most a year apart.");
  });
});

describe("what somebody chose last time", () => {
  it("comes back, for them only", async () => {
    const p = await start();
    await p.call("remember", { group: "engagements", weeks: 26, more: "nonsense" });
    expect(await p.call("plan", SHOWN)).toMatchObject({ choice: { group: "engagements", weeks: 26 } });
    expect([...p.seen.storage.values()].map((s) => [s.key, s.value])).toEqual([["choice:u1", { group: "engagements", weeks: 26 }]]);
  });

  it("takes only what the screen offers", async () => {
    const p = await start();
    for (const input of [undefined, null, "people", {}, { group: "people" }, { group: "people", weeks: 5 }, { group: "people", weeks: "13" }, { group: "everyone", weeks: 13 }]) await expect(p.call("remember", input)).rejects.toThrow("Choose people or engagements");
    expect(p.seen.storage.size).toBe(0);
  });

  it("is ignored when a later version left something else behind", async () => {
    const p = await start();
    p.seen.storage.set("||choice:u1", { key: "choice:u1", value: { group: "teams", weeks: 52 }, finding: null, engagement: null, until: Infinity });
    expect(await p.call("plan", SHOWN)).toMatchObject({ choice: null });
  });
});

describe("tools for AI agents", () => {
  const SCOUT = { id: "a1", name: "Scout" };
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const jonas = { id: "u8", name: "Jonas Berg", role: "tester" };

  it("say who is on which test in a period", async () => {
    const p = await start([given("a", "active", day(1), day(8)), { ...given("b", "planned", day(30), day(40)), team: [jonas, { ...SCOUT, role: "agent" }] }, given("c", "delivered", day(1), day(8))], { person: SCOUT });
    expect(await p.tool("who_is_booked", { from: day(5), to: day(20) })).toEqual({
      people: [
        { name: "Ingrid Solheim", tests: [{ engagement: "A Test a", from: day(1), to: day(8) }] },
        { name: "Jonas Berg", tests: [] },
      ],
    });
    await expect(p.tool("who_is_booked", { from: day(5), to: day(1) })).rejects.toThrow("Choose a first and a last day, at most a year apart.");
  });

  it("say what needs planning", async () => {
    const p = await start([given("a", "active", day(1), day(8)), given("b", "planned", day(5), day(12)), given("d", "planned")], { person: SCOUT });
    expect(await p.tool("needs_planning")).toEqual({
      needs: [
        { what: "1 person booked twice", which: [expect.stringMatching(/^Ingrid Solheim, .+: A and B$/)] },
        { what: "1 without dates", which: ["D Test d: No dates"] },
      ],
    });
    expect(await (await start([given("a", "active", day(1), day(8))], { person: SCOUT })).tool("needs_planning")).toEqual({ needs: [] });
  });
});
