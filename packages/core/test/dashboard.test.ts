import { describe, expect, it } from "vitest";
import home from "../../../locales/en/home.json";
import { WIDGETS, WIDGET_GROUPS, WIDGET_IDS, isPluginWidget, pluginWidget, readLayout, sameLayout, standardLayout, widgetsFor, widgetsIn, type DashboardLayout, type DashboardReader } from "../src/dashboard";
import { BUILTIN_ROLES } from "../src/permissions";

const reader = (role: string, more: Partial<DashboardReader> = {}): DashboardReader => ({
  permissions: BUILTIN_ROLES.find((r) => r.key === role)!.permissions,
  outside: role === "customer",
  fixes: false,
  away: true,
  plugins: [],
  demo: false,
  ...more,
});
const news = { id: pluginWidget("house", "news"), column: "side", standard: false } as const;
const ids = (l: DashboardLayout) => ({ main: l.main.map((w) => w.id), side: l.side.map((w) => w.id) });

describe("the standard view", () => {
  it("is of everybody's own kind of work", () => {
    const work = { main: ["queue", "engagements"], side: ["posture", "assetChanges", "activity"] };
    expect(ids(standardLayout(reader("security_lead")))).toEqual(work);
    expect(ids(standardLayout(reader("pentester")))).toEqual(work);
    expect(ids(standardLayout(reader("consultant")))).toEqual({ main: ["queue", "engagements"], side: ["activity"] });
    expect(ids(standardLayout(reader("system_owner")))).toEqual({ main: ["asked", "numbers", "deadlines", "released", "expiring"], side: ["systems", "activity"] });
    expect(ids(standardLayout(reader("customer")))).toEqual({ main: ["asked", "numbers", "deadlines", "released", "expiring"], side: ["posture", "systems", "activity"] });
  });
  it("starts with what waits for them, also for a lead who has something to fix", () => {
    expect(ids(standardLayout(reader("security_lead", { fixes: true })))).toEqual({ main: ["queue", "asked", "numbers", "deadlines", "released", "expiring", "engagements"], side: ["posture", "systems", "assetChanges", "activity"] });
  });
  it("has two of the same width for whoever only reads", () => {
    expect(standardLayout(reader("viewer"))).toEqual({ main: [{ id: "posture", half: true }, { id: "activity", half: true }], side: [] });
  });
  it("shows a demo what agents found, but only the people who take it in", () => {
    for (const role of ["security_lead", "pentester"]) expect(ids(standardLayout(reader(role, { demo: true }))).main, role).toEqual(["queue", "agents", "engagements"]);
    for (const role of ["system_owner", "customer", "viewer"]) expect(widgetsIn(standardLayout(reader(role, { demo: true }))), role).not.toContain("agents");
  });
  it("ends with what a plugin wants everybody to start with, and only that", () => {
    const more = [news, { id: pluginWidget("house", "rules"), column: "side", standard: true }, { id: pluginWidget("house", "plan"), column: "main", standard: true }] as const;
    expect(ids(standardLayout(reader("pentester", { plugins: more })))).toEqual({ main: ["queue", "engagements", "plugin:house/plan"], side: ["posture", "assetChanges", "activity", "plugin:house/rules"] });
  });
  it("never has a widget that the person may not have", () => {
    for (const { key } of BUILTIN_ROLES) {
      for (const more of [{}, { fixes: true, plugins: [{ ...news, standard: true }] }, { demo: true, away: false }]) {
        const r = reader(key, more);
        expect(widgetsFor(r), key).toEqual(expect.arrayContaining(widgetsIn(standardLayout(r))));
      }
    }
  });
});

describe("what somebody may add", () => {
  const TEAM = ["queue", "agents", "inbox", "retests", "engagements", "weeks", "workload", "away"] as const;
  it("is never the work of the team for somebody outside it", () => {
    for (const role of ["system_owner", "customer", "viewer"]) for (const id of TEAM) expect(widgetsFor(reader(role)), role).not.toContain(id);
    // Whatever a role of their own lets somebody at a customer do.
    for (const id of TEAM) expect(widgetsFor(reader("admin", { outside: true }))).not.toContain(id);
  });
  it("is only their own engagements for a consultant", () => {
    const mine = widgetsFor(reader("consultant"));
    expect(mine).toEqual(expect.arrayContaining(["queue", "agents", "retests", "engagements", "weeks"]));
    for (const id of ["inbox", "workload", "away", "posture", "months", "worst", "risks"]) expect(mine).not.toContain(id);
  });
  it("is of the asset inventory only what they see there", () => {
    const has = (permissions: DashboardReader["permissions"], outside = false) => widgetsFor(reader("viewer", { permissions, outside })).filter((id) => !isPluginWidget(id) && WIDGETS[id].group === "inventory");
    expect(has(["engagements.view_all", "systems.view_all", "inventory.review"])).toEqual([]);
    expect(has(["inventory.view"])).toEqual(["assetChanges", "newAssets", "exposed", "certificates"]);
    expect(has(["inventory.view", "inventory.review"])).toContain("assetReview");
    // Changes and suggestions name sources, and those are for the inside.
    expect(has(["inventory.view_all", "inventory.review"], true)).toEqual(["newAssets", "exposed", "certificates"]);
    // It isn't there by itself for whoever sees the assets of a few systems.
    expect(widgetsIn(standardLayout(reader("viewer", { permissions: ["findings.write", "inventory.view"] })))).not.toContain("assetChanges");
    expect(widgetsIn(standardLayout(reader("customer", { permissions: ["inventory.view", "inventory.view_all"] })))).not.toContain("assetChanges");
  });
  it("follows what is turned on", () => {
    expect(widgetsFor(reader("admin", { away: false }))).not.toContain("away");
    expect(widgetsFor(reader("admin")).some(isPluginWidget)).toBe(false);
    expect(widgetsFor(reader("admin", { plugins: [news] })).filter(isPluginWidget)).toEqual(["plugin:house/news"]);
    // Several visitors are the same person there, so nothing is private.
    expect(widgetsFor(reader("admin", { demo: true }))).not.toContain("note");
  });
  it("comes with a name, a line about it and a group", () => {
    for (const id of WIDGET_IDS) {
      expect(WIDGET_GROUPS).toContain(WIDGETS[id].group);
      expect(home.widgets[id].about).toMatch(/^[A-Z].*\.$/);
    }
    for (const group of WIDGET_GROUPS) expect(home.groups[group]).toBeTruthy();
    expect(new Set(WIDGET_IDS.map((id) => home.widgets[id].label)).size).toBe(WIDGET_IDS.length);
  });
});

describe("a layout that was kept", () => {
  const all = [...WIDGET_IDS];
  it("comes back as it was", () => {
    const mine: DashboardLayout = { main: [{ id: "months" }, { id: "due", half: true }], side: [{ id: "note" }] };
    expect(readLayout(JSON.parse(JSON.stringify(mine)), all)).toEqual(mine);
  });
  it("has the widgets of plugins too, as long as they are theirs", () => {
    const mine: DashboardLayout = { main: [{ id: news.id, half: true }], side: [{ id: "note" }] };
    expect(readLayout(mine, [...all, news.id])).toEqual(mine);
    expect(readLayout(mine, all)).toEqual({ main: [], side: [{ id: "note" }] });
  });
  it("leaves out what is unknown, twice there, or no longer theirs", () => {
    const kept = { main: [{ id: "gone" }, { id: "queue" }, { id: "months", more: 1 }, { id: "months" }], side: [{ id: "posture", half: true }, { id: "months" }] };
    expect(readLayout(kept, ["months", "posture"])).toEqual({ main: [{ id: "months" }], side: [{ id: "posture" }] });
  });
  it("is the standard view when nothing is left, or when it isn't a layout", () => {
    for (const raw of [null, undefined, "x", 7, [], {}, { main: [] }, { main: [], side: [] }, { main: [{ id: "queue" }], side: [] }, { main: [{ id: 3 }], side: [] }, { main: "months", side: [] }]) expect(readLayout(raw, ["months"])).toBeNull();
    expect(readLayout({ main: Array.from({ length: 51 }, () => ({ id: "months" })), side: [] }, all)).toBeNull();
    expect(readLayout({ main: [{ id: "x".repeat(101) }, { id: "months" }], side: [] }, all)).toBeNull();
  });
  it("is the same as another one with the same widgets in the same places", () => {
    const a: DashboardLayout = { main: [{ id: "due", half: true }], side: [{ id: "note" }] };
    expect(sameLayout(a, { side: [{ id: "note" }], main: [{ id: "due", half: true }] })).toBe(true);
    expect(sameLayout(a, { ...a, main: [{ id: "due" }] })).toBe(false);
  });
});
