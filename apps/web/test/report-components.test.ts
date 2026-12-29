import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { THEME_CODE_FORMAT, build, parseThemeTokens, type DocNode } from "@flawtrail/core";
import { closeDb, json, sql, there } from "@flawtrail/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDatabase } from "../../worker/test/database";

// Where reports use the components of a theme, what is missing with another one, who gets to
// know that, and who says what a section is. Against a real PostgreSQL in a database of its
// own; skipped without DATABASE_URL.

await testDatabase("_report_components_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

type Caught = Error & { statusCode: number };
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { missingInReport, themeComponentUsage } = utils as typeof import("../server/utils/component-places");
const { componentsOf, themeTokensFor } = utils as typeof import("../server/utils/report");
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");
type Person = Parameters<typeof themeComponentUsage>[0];

const { doc, p, cmp, icmp } = build;
const tokens = (components: Record<string, string>) => json(parseThemeTokens({ code: { format: THEME_CODE_FORMAT, templates: {}, components: Object.fromEntries(Object.entries(components).map(([name, template]) => [name, { template }])) } }));

describe.skipIf(!hasDb)("the components of a theme in reports", () => {
  const person = async (id: string) => accountOf(there(await db.User.where({ id }).with(ACCOUNT).first())) as unknown as Person;
  const used = async (who: string, names = ["dashboard", "stamp"], theme = { id: "harbour", isDefault: false }) => {
    const all = await themeComponentUsage(await person(who), theme, names);
    return Object.fromEntries(Object.entries(all).map(([name, u]) => [name, `${u.places}: ${u.reports.map((r) => `${r.code} ${r.places}`).sort().join(", ")}`]));
  };
  let recorded: object[] = [];
  /** What an endpoint answers this person, or the status it refuses them with. */
  const ask = async (file: string, who: string, id: string, { query = {}, body = {} }: { query?: object; body?: object } = {}): Promise<unknown> => {
    const route = (await import(/* @vite-ignore */ join(import.meta.dirname, "../server/api", file))).default as (e: unknown) => Promise<unknown>;
    const valid = (value: object) => (_: unknown, schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }) => {
      const r = schema.safeParse(value);
      if (!r.success) throw Object.assign(new Error("Not valid"), { statusCode: 400 });
      return r.data;
    };
    vi.stubGlobal("requireUser", async () => person(who));
    vi.stubGlobal("param", () => id);
    vi.stubGlobal("queryValid", valid(query));
    vi.stubGlobal("readValid", valid(body));
    vi.stubGlobal("recordActivity", async (_: unknown, a: object) => void recorded.push(a));
    try {
      return await route({});
    } catch (e) {
      return (e as Caught).statusCode ?? e;
    } finally {
      for (const name of ["requireUser", "param", "queryValid", "readValid", "recordActivity"]) vi.stubGlobal(name, utils[name]);
    }
  };
  const engagement = async (id: string, more: { team?: string[]; sections?: (DocNode | null)[]; findings?: object[] } & Record<string, unknown> = {}) => {
    const { team = [], sections = [], findings = [], ...row } = more;
    await db.Engagement.create({ id, code: id.toUpperCase(), title: id, type: "web_app", status: "reporting", themeId: "harbour", ...row });
    for (const userId of team) await db.EngagementMember.create({ engagementId: id, userId, role: "tester" });
    for (const [order, content] of sections.entries()) await db.ReportSection.create({ id: `${id}-s${order}`, engagementId: id, title: `Section ${order}`, order, content: json(content ?? doc()) });
    for (const [i, f] of findings.entries()) await db.Finding.create({ id: `${id}-f${i}`, engagementId: id, number: i + 1, title: `Finding ${i}`, state: "ready", ...f });
  };

  beforeAll(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Theme", "Vendor", "Customer", "System", "ComponentDefinition", "OrgSettings" CASCADE`);
    await db.Role.create({ id: "lead", key: "lead", name: "Security lead", permissions: ["engagements.view_all", "engagements.manage", "themes.manage", "findings.write"] });
    await db.Role.create({ id: "tester", key: "tester", name: "Tester", permissions: ["findings.write", "themes.manage"] });
    await db.Role.create({ id: "owner", key: "owner", name: "Owner", permissions: ["remediation.manage"] });
    await db.Vendor.create({ id: "mossgate", name: "Mossgate" });
    for (const [id, name] of [["kelpie", "Kelpie Pay"], ["energi", "Nordlys Energi"]] as const) await db.Customer.create({ id, key: id.toUpperCase(), name });
    for (const [id, roleId, more] of [["ingrid", "lead", {}], ["consultant", "tester", { vendorId: "mossgate" }], ["for kelpie", "lead", { someCustomers: true }], ["owner", "owner", {}]] as const) await db.User.create({ id, email: `${id.replace(" ", ".")}@nordlys.invalid`, name: id, roleId, ...more });
    await db.CustomerStaff.create({ userId: "for kelpie", customerId: "kelpie" });
    await db.System.create({ id: "shop", key: "SHOP", name: "Shop" });
    await db.SystemOwner.create({ systemId: "shop", userId: "owner" });
    await db.ComponentDefinition.create({ name: "stamp", label: "Stamp", description: "", icon: "stamp", inline: true, template: "<i />", css: "", args: json([]) });
    await db.ComponentDefinition.create({ name: "seal", label: "Seal", description: "", icon: "stamp", inline: false, template: "<i />", css: "", args: json([]) });
    for (const [id, isDefault, first, second] of [
      ["plain", true, {}, null],
      ["harbour", false, { dashboard: "<b />", stamp: "<seal />" }, { stamp: "<seal />" }],
      ["quay", false, { dashboard: "<b />" }, null],
      // Whoever works for another customer doesn't know of it.
      ["energi", false, {}, null],
    ] as const) {
      await db.Theme.create({ id, name: id, isDefault, draft: second ? tokens(second) : tokens(first) });
      const versions = [first, ...(second ? [second] : [])];
      for (const [i, components] of versions.entries()) await db.ThemeVersion.create({ id: `${id}-${i + 1}`, themeId: id, number: i + 1, tokens: tokens(components), note: "" });
      there(await db.Theme.where({ id }).updateFirst({ latestVersionId: `${id}-1` }));
    }
    await db.Theme.create({ id: "draft", name: "draft", isDefault: false, draft: tokens({}) });
    there(await db.Customer.where({ id: "energi" }).updateFirst({ themeId: "energi" }));
  });
  beforeEach(async () => {
    recorded = [];
    await db.run(sql`TRUNCATE "Engagement", "Finding" CASCADE`);
  });
  afterAll(async () => {
    await closeDb();
    vi.unstubAllGlobals();
  });

  it("are counted by section and finding, in the reports that follow the theme", async () => {
    const dashboard = cmp("theme-dashboard", { title: "Risk" });
    await engagement("a", { team: ["consultant"], sections: [doc(dashboard, dashboard), doc(p("No component, only the word theme-dashboard and \"name\": \"theme-dashboard\""))], findings: [{ description: json(doc(p("See ", icmp("theme-stamp", {})))), impact: json(doc(dashboard)) }, {}] });
    await engagement("b", { sections: [doc(dashboard)] });
    // These keep what they have, have another theme, or are locked away.
    await engagement("stays", { themeVersionId: "harbour-1", sections: [doc(dashboard)] });
    await engagement("other", { themeId: "quay", sections: [doc(dashboard)] });
    await engagement("default", { themeId: null, sections: [doc(dashboard)] });
    await db.ReportVersion.create({ engagementId: "a", number: 1, content: json(doc(dashboard)), data: json({}), meta: json({}), components: json([]), themeVersionId: "harbour-1" });
    expect(await used("ingrid")).toEqual({ dashboard: "3: A 2, B 1", stamp: "1: A 1" });
    expect(await used("ingrid", ["dashboard"], { id: "plain", isDefault: true })).toEqual({ dashboard: "1: DEFAULT 1" });
    // The organisation's own `stamp` isn't the theme's, and a name isn't part of another.
    expect(await used("ingrid", ["dash", "seal", "constructor"])).toEqual({ dash: "0: ", seal: "0: ", constructor: "0: " });
    expect(await used("ingrid", [])).toEqual({});
  });

  it("are only counted where somebody can look", async () => {
    const dashboard = doc(cmp("theme-dashboard", {}));
    await engagement("theirs", { team: ["consultant"], sections: [dashboard] });
    await engagement("elsewhere", { sections: [dashboard, dashboard] });
    await engagement("at kelpie", { customerId: "kelpie", sections: [dashboard] });
    expect(await used("ingrid", ["dashboard"])).toEqual({ dashboard: "4: AT KELPIE 1, ELSEWHERE 2, THEIRS 1" });
    expect(await used("consultant", ["dashboard"])).toEqual({ dashboard: "1: THEIRS 1" });
    expect(await used("for kelpie", ["dashboard"])).toEqual({ dashboard: "1: AT KELPIE 1" });
    expect(await used("owner", ["dashboard"])).toEqual({ dashboard: "0: " });
    const all = JSON.stringify(await themeComponentUsage(await person("consultant"), { id: "harbour", isDefault: false }, ["dashboard"]));
    expect(all).not.toMatch(/elsewhere|kelpie/i);
  });

  it("are missing with a theme that doesn't have them, and with the next version of their own", async () => {
    const texts = [doc(cmp("theme-dashboard", {}), p(icmp("theme-stamp", {}), icmp("stamp", {}))), doc(cmp("severity-summary", {})), doc(p(icmp("gone", {})))];
    await engagement("a", { sections: texts, findings: [{ steps: json(doc(cmp("theme-stamp", {}))) }, { state: "draft", impact: json(doc(cmp("theme-gone", {}))) }, { number: null, title: "A lead", state: "triage", description: json(doc(cmp("theme-dashboard", {}))) }] });
    const missing = async (o: Parameters<typeof missingInReport>[1] = {}) => (await missingInReport("a", o)).map((m) => `${m.where}: ${m.names.join(" ")}`);
    expect(await missing()).toEqual(["Section 2: gone", "F-02: theme-gone"]);
    expect(await missing({ ready: true })).toEqual(["Section 2: gone"]);
    expect(await missing({ theme: { themeId: "quay" } })).toEqual(["Section 0: theme-stamp", "Section 2: gone", "F-01: theme-stamp", "F-02: theme-gone"]);
    expect(await missing({ theme: { themeId: null }, ready: true })).toEqual(["Section 0: theme-dashboard theme-stamp", "Section 2: gone", "F-01: theme-stamp"]);
    expect(await missing({ theme: { themeId: null } })).toContain("A lead: theme-dashboard");
    there(await db.Theme.where({ id: "harbour" }).updateFirst({ latestVersionId: "harbour-2" }));
    try {
      expect(await missing()).toEqual(["Section 0: theme-dashboard", "Section 2: gone", "F-02: theme-gone", "A lead: theme-dashboard"]);
      // It keeps the components of the version it stays on, until it follows its theme again.
      there(await db.Engagement.where({ id: "a" }).updateFirst({ themeVersionId: "harbour-1" }));
      expect(await missing({ ready: true })).toEqual(["Section 2: gone"]);
      expect(await missing({ ready: true, theme: { themeId: "harbour" } })).toEqual(["Section 0: theme-dashboard", "Section 2: gone"]);
      expect((await themeTokensFor({ themeId: "harbour", themeVersionId: "harbour-1" })).name).toBe("harbour");
    } finally {
      there(await db.Theme.where({ id: "harbour" }).updateFirst({ latestVersionId: "harbour-1" }));
    }
  });

  it("are asked about through the engagement, by its team and for themes they can choose", async () => {
    await engagement("a", { team: ["consultant"], sections: [doc(cmp("theme-dashboard", {}))] });
    await engagement("b", { sections: [doc(cmp("theme-dashboard", {}))] });
    await engagement("k", { customerId: "kelpie" });
    const missing = (who: string, id: string, query: object = {}) => ask("engagements/[id]/missing-components.get.ts", who, id, { query });
    const lost = { items: [{ kind: "section", id: "a-s0", where: "Section 0", names: ["theme-dashboard"] }] };
    expect(await missing("consultant", "a")).toEqual({ items: [] });
    expect(await missing("consultant", "a", { theme: "default" })).toEqual(lost);
    expect(await missing("consultant", "a", { theme: "quay" })).toEqual({ items: [] });
    for (const theme of ["nowhere", "draft"]) expect(await missing("ingrid", "a", { theme }), theme).toBe(404);
    expect(await missing("for kelpie", "k", { theme: "quay" })).toEqual({ items: [] });
    expect(await missing("for kelpie", "k", { theme: "energi" })).toBe(404);
    expect(await missing("consultant", "b")).toBe(404);
    expect(await missing("owner", "a")).toBe(404);
  });

  it("come along to the page of a finding, and to its owner as they were delivered", async () => {
    await engagement("a", { team: ["consultant"], findings: [{}] });
    await engagement("plain", { themeId: "energi", findings: [{}] });
    const theme = async (who: string, id = "a-f0") => {
      const r = (await ask("findings/[id]/theme.get.ts", who, id)) as number | { name: string; tokens: { code: { components: object } } | null };
      return typeof r === "number" ? r : [r.name, r.tokens && Object.keys(r.tokens.code.components).sort().join(" ")];
    };
    expect(await theme("consultant")).toEqual(["harbour", "dashboard stamp"]);
    expect(await theme("ingrid", "plain-f0")).toEqual(["energi", null]);
    expect(await theme("consultant", "plain-f0")).toBe(404);
    expect(await theme("owner")).toBe(404);
    there(await db.Finding.where({ id: "a-f0" }).updateFirst({ systemId: "shop", releasedAt: new Date(), status: "open" }));
    expect(await theme("owner")).toEqual(["", null]);
    await db.ReportVersion.create({ engagementId: "a", number: 1, content: json(doc()), data: json({}), meta: json({}), components: json([]), themeVersionId: "harbour-2" });
    expect(await theme("owner")).toEqual(["", "stamp"]);
  });

  it("bring the organisation's components they are made of into a delivered version", async () => {
    const names = async (code: string) => (await componentsOf({ content: doc(), data: {}, tokens: parseThemeTokens(there(await db.ThemeVersion.first({ id: code })).tokens) })).map((c) => c.name);
    expect(await names("harbour-1")).toEqual(["seal"]);
    expect(await names("quay-1")).toEqual([]);
  });

  it("have nothing to do with what a section is, which its team says", async () => {
    await engagement("a", { team: ["consultant"], sections: [doc(p("Before"))] });
    await engagement("b", { sections: [null] });
    const say = (who: string, body: object, id = "a-s0") => ask("sections/[id].patch.ts", who, id, { body });
    const section = async (id = "a-s0") => there(await db.ReportSection.where({ id }).select("title", "role", "content").first());
    expect(await say("consultant", { role: "method" })).toEqual({ ok: true });
    expect(await section()).toEqual({ title: "Section 0", role: "method", content: doc(p("Before")) });
    expect(await say("consultant", { title: "How we worked" })).toEqual({ ok: true });
    expect(await section()).toMatchObject({ title: "How we worked", role: "method" });
    expect(await say("consultant", { title: "Method", role: "" })).toEqual({ ok: true });
    expect(await section()).toMatchObject({ title: "Method", role: "" });
    expect(await say("consultant", {})).toEqual({ ok: true });
    for (const role of ["colophon", null, 3]) expect(await say("consultant", { role })).toBe(400);
    expect(await say("consultant", { role: "scope" }, "b-s0")).toBe(404);
    expect(await say("owner", { role: "scope" })).toBe(404);
    expect(await section("b-s0")).toMatchObject({ role: "" });
    expect(recorded.map((a) => (a as { metadata: object }).metadata)).toEqual([
      { section: "Section 0", role: { from: "", to: "method" } },
      { renamed: { from: "Section 0", to: "How we worked" } },
      { renamed: { from: "How we worked", to: "Method" }, role: { from: "method", to: "" } },
    ]);
  });
});
