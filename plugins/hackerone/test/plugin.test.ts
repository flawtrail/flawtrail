import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { markdownToDoc } from "../../../packages/core/src/markdown.ts";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeRequest, type FakeResponse, type TestOptions } from "@flawtrail/plugin-kit/testing";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

interface Report {
  id: string;
  program: string;
  title: string;
  state: string;
  created: string;
  /** When something last happened to it. */
  active: string;
  text: string;
  reporter: string;
  severity: Record<string, unknown> | null;
  weakness: string | null;
  asset: string | null;
  bounties: { amount?: string; bonus_amount?: string }[];
}
const VECTOR = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N";
const minute = (n: number) => new Date(Date.UTC(2027, 0, 1, 8, n)).toISOString();

/** A small HackerOne that filters, sorts and pages like the real one. */
function hackerone(count = 0) {
  const reports: Report[] = [];
  const activities: { id: string; attributes: Record<string, unknown> }[] = [];
  const it = {
    reports,
    activities,
    handles: ["other", "acme"],
    /** Answers instead of HackerOne when it gives something back. */
    instead: (_r: FakeRequest): FakeResponse | undefined | void => undefined,
    add: (r: Partial<Report> = {}) => {
      const n = reports.length + 1;
      reports.push({ id: String(3_120_000 + n), program: "acme", title: `Report ${n}`, state: "triaged", created: minute(n), active: minute(n), text: "Text", reporter: "alice", severity: { rating: "high" }, weakness: null, asset: null, bounties: [], ...r });
      return reports.at(-1)!;
    },
    fetch(r: FakeRequest): FakeResponse {
      const other = it.instead(r);
      if (other) return other;
      const url = new URL(r.url);
      const q = url.searchParams;
      const path = url.pathname.replace("/v1", "");
      const paged = <T>(all: T[]) => {
        const [page, size] = [Number(q.get("page[number]")), Number(q.get("page[size]"))];
        return { data: all.slice((page - 1) * size, page * size), links: page * size < all.length ? { next: "https://api.hackerone.com/v1/next" } : {} };
      };
      if (path === "/me/programs") return { body: paged(it.handles.map((handle) => ({ type: "program", attributes: { handle } }))) };
      if (path === "/reports") {
        const after = (key: string, value: string) => !q.get(key) || value > q.get(key)!;
        expect(q.get("sort")).toBe("reports.created_at");
        const found = reports.filter((x) => q.getAll("filter[program][]").includes(x.program) && q.getAll("filter[state][]").includes(x.state) && after("filter[last_activity_at__gt]", x.active) && after("filter[created_at__gt]", x.created));
        return { body: paged(found.sort((a, b) => a.created.localeCompare(b.created)).map(show)) };
      }
      const [, id, rest] = /^\/reports\/([^/]+)(\/.+)?$/.exec(path)!;
      const report = reports.find((x) => x.id === id);
      if (!report) return { status: 404, body: { errors: [{ status: 404, title: "Not Found" }] } };
      if (!rest) return { body: { data: show(report) } };
      const { attributes } = JSON.parse(r.body!).data;
      activities.push({ id: report.id, attributes });
      if (rest === "/state_changes") report.state = attributes.state;
      return { status: 201, body: { data: {} } };
    },
  };
  const show = (r: Report) => ({
    id: r.id,
    type: "report",
    attributes: { title: r.title, state: r.state, created_at: r.created, vulnerability_information: r.text },
    relationships: {
      program: { data: { id: "1", attributes: { handle: r.program } } },
      reporter: { data: { id: "2", attributes: { username: r.reporter } } },
      ...(r.severity && { severity: { data: { id: "3", attributes: r.severity } } }),
      ...(r.weakness && { weakness: { data: { id: "4", attributes: { external_id: r.weakness } } } }),
      ...(r.asset && { structured_scope: { data: { id: "5", attributes: { asset_identifier: r.asset } } } }),
      bounties: { data: r.bounties.map((attributes) => ({ attributes })) },
    },
  });
  for (let i = 0; i < count; i++) it.add();
  return it;
}

const SECRET = "a-long-random-text";
const SETTINGS = { identifier: "flawtrail", program: "https://hackerone.com/Acme?type=team" };
const plugin = (server: ReturnType<typeof hackerone>, { settings, ...o }: TestOptions = {}) =>
  testPlugin(folder, { secrets: { token: "s3cret", hookSecret: SECRET }, fetch: (r) => server.fetch(r), engagements: [{ id: "e1", code: "PT-27-003" }, { id: "e2", code: "PT-26-001", status: "closed" }], ...o, settings: { ...SETTINGS, ...settings } });
const ADA = { id: "u1", name: "Ada" };
const lists = (p: Awaited<ReturnType<typeof plugin>>) => p.seen.requests.filter((r) => r.url.includes("/reports?"));

describe("reports come in", () => {
  it("to the shared inbox, with everything HackerOne knows", async () => {
    const server = hackerone();
    server.add({ title: "SQL injection\n in search", text: "## Summary:\nThe parameter `q`.\n\n```\n# not a heading\n```\n## Impact\nAll orders.", severity: { rating: "critical", score: 9.1, cvss_vector_string: VECTOR }, weakness: "cwe-89", asset: "shop.acme.example" });
    const p = await plugin(server);
    await p.schedule("fetch");
    expect(p.seen.inbox).toMatchObject([
      {
        rule: "3120001",
        state: "waiting",
        report: {
          title: "SQL injection in search",
          severity: "critical",
          cvss: VECTOR,
          cwe: "cwe-89",
          affected: ["shop.acme.example"],
          description: "**Summary:**\n\nThe parameter `q`.\n\n```\n# not a heading\n```\n\n**Impact**\n\nAll orders.",
          hint: "HackerOne report #3120001 by alice\nhttps://hackerone.com/reports/3120001",
        },
      },
    ]);
    expect(p.seen.triage).toEqual([]);
    expect(p.seen.requests.every((r) => r.secrets[0] === "token" && r.url.startsWith("https://api.hackerone.com/v1/"))).toBe(true);
  });

  it("to the triage of the engagement in the settings", async () => {
    const p = await plugin(hackerone(1), { settings: { engagement: " pt-27-003 " } });
    await p.schedule("fetch");
    expect(p.seen.triage).toMatchObject([{ engagementId: "e1", source: "HackerOne", issues: [{ rule: "3120001", title: "Report 1" }] }]);
    expect(p.seen.inbox).toEqual([]);
  });

  it("to the inbox when that engagement is closed, and nowhere when there is none", async () => {
    const p = await plugin(hackerone(1), { settings: { engagement: "PT-26-001" } });
    await p.schedule("fetch");
    expect(p.seen.inbox).toHaveLength(1);
    expect(p.seen.logs.join()).toContain("PT-26-001 is closed");
    const wrong = await plugin(hackerone(1), { settings: { engagement: "PT-1" } });
    await expect(wrong.schedule("fetch")).rejects.toThrow("The engagement PT-1 in the settings doesn't exist, or can't be opened. An administrator checks this in Settings → Plugins.");
    expect(wrong.seen.requests).toEqual([]);
  });

  it("only the triaged ones, unless the settings ask for new ones", async () => {
    const server = hackerone();
    for (const state of ["new", "needs-more-info", "triaged", "retesting", "resolved", "duplicate", "spam", "informative", "not-applicable"]) server.add({ title: state, state });
    server.add({ title: "somebody else's", program: "other" });
    const titles = async (settings: TestOptions["settings"]) => {
      const p = await plugin(server, { settings });
      await p.schedule("fetch");
      return p.seen.inbox.map((r) => r.report.title);
    };
    expect(await titles({})).toEqual(["triaged", "retesting"]);
    expect(await titles({ which: "open" })).toEqual(["new", "needs-more-info", "triaged", "retesting"]);
  });

  it.each([
    [{ rating: "none" }, "info"],
    [{ rating: "low" }, "low"],
    [{}, "medium"],
    [null, "medium"],
  ])("with a severity for %j, and without a CVSS vector", async (severity, expected) => {
    const server = hackerone();
    server.add({ severity, weakness: "capec-63" });
    const p = await plugin(server);
    await p.schedule("fetch");
    expect(p.seen.inbox[0]!.report).toMatchObject({ severity: expected, affected: [] });
    expect(p.seen.inbox[0]!.report).not.toHaveProperty("cvss");
    expect(p.seen.inbox[0]!.report).not.toHaveProperty("cwe");
  });

  it("a hundred at a time, page by page, and the rest in the next run", async () => {
    const server = hackerone(130);
    const p = await plugin(server);
    await p.schedule("fetch");
    expect(p.seen.inbox).toHaveLength(100);
    // It carries on where it was, and doesn't read the first pages again.
    const before = lists(p).length;
    await p.schedule("fetch");
    expect(p.seen.inbox.map((r) => r.rule)).toEqual(server.reports.map((r) => r.id));
    expect(lists(p).length - before).toBeLessThanOrEqual(3);
    // From now on it only asks for what changed.
    server.reports[3]!.active = new Date().toISOString();
    const late = server.add({ created: minute(2), active: new Date().toISOString() });
    await p.schedule("fetch");
    expect(new URL(lists(p).at(-1)!.url).searchParams.get("filter[last_activity_at__gt]")).toMatch(/^\d{4}-/);
    expect(p.seen.inbox).toHaveLength(131);
    expect(p.seen.inbox.at(-1)!.rule).toBe(late.id);
  });

  it("also when many were sent in during the same second", async () => {
    const server = hackerone();
    for (let i = 0; i < 80; i++) server.add({ created: minute(0) });
    const p = await plugin(server, { person: ADA });
    for (let i = 0; i < 6; i++) await p.action("fetch");
    expect(p.seen.inbox).toHaveLength(80);
  });

  it("once, whatever people did with it since", async () => {
    const server = hackerone(3);
    const p = await plugin(server);
    await p.schedule("fetch");
    p.seen.inbox[0]!.state = "dismissed";
    for (const r of server.reports) Object.assign(r, { active: new Date().toISOString(), title: "Changed" });
    await p.schedule("fetch");
    // The plugin forgot everything, as after it was removed and installed again.
    p.seen.storage.clear();
    await p.schedule("fetch");
    expect(p.seen.inbox.map((r) => [r.state, r.report.title])).toEqual([["dismissed", "Report 1"], ["waiting", "Report 2"], ["waiting", "Report 3"]]);
  });

  it("waits while the inbox is full, and goes on when there is room", async () => {
    const server = hackerone(210);
    const p = await plugin(server);
    await p.schedule("fetch");
    await p.schedule("fetch");
    await expect(p.schedule("fetch")).rejects.toThrow("already waiting in the inbox");
    expect(p.seen.inbox).toHaveLength(200);
    for (const r of p.seen.inbox) r.state = "accepted";
    await p.schedule("fetch");
    expect(p.seen.inbox).toHaveLength(210);
  });

  it("starts over when the settings ask for other reports", async () => {
    const server = hackerone(1);
    server.add({ state: "new" });
    const settings: Record<string, unknown> = {};
    const first = await plugin(server, { settings });
    await first.schedule("fetch");
    const second = await plugin(server, { settings: { which: "open" } });
    for (const [k, v] of first.seen.storage) second.seen.storage.set(k, v);
    await second.schedule("fetch");
    expect(second.seen.inbox.map((r) => r.rule)).toEqual([server.reports[1]!.id]);
  });
});

describe("hostile reports", () => {
  it("stay text: no markup, no pictures, nothing longer than Flawtrail takes", async () => {
    const server = hackerone();
    const evil = `<script>alert(1)</script>\n![x](https://evil.example/pixel.png)\n[click](javascript:alert(1)) <img src=x onerror=alert(1)>\n# <b>Title</b>`;
    server.add({ title: `<img src=x>${"A".repeat(400)}`, text: evil, reporter: "<b>bob</b>\n\n# admin", asset: `*\n${"a".repeat(5000)}` });
    server.add({ text: `\`\`\`\n${"x".repeat(400_000)}` });
    server.add({ text: `# ${"# ".repeat(150_000)}x` });
    server.add({ text: `${"\ud83d"} half a character`, title: "" });
    const p = await plugin(server);
    await p.schedule("fetch");
    const [first, huge, slow, broken] = p.seen.inbox.map((r) => r.report);
    expect(first!.title).toHaveLength(300);
    expect(first!.affected![0]!.length).toBeLessThanOrEqual(2000);
    expect(first!.hint!.split("\n")).toHaveLength(2);
    // The way Flawtrail reads it, only words and breaks are left.
    const doc = JSON.stringify(markdownToDoc(first!.description!));
    expect(doc).toContain("<script>alert(1)</script>");
    expect(doc).not.toMatch(/"type":"(image|figure|heading|horizontalRule)"|"type":"link"|"href"/);
    for (const r of [huge, slow]) {
      expect(r!.description!.length).toBeLessThanOrEqual(60_000);
      expect(r!.description).toContain("The rest didn't fit. Read it in the original.");
    }
    // The code it was cut in is closed again.
    expect(huge!.description).toContain("x\n```\n\nThe rest");
    expect(broken).toMatchObject({ title: `HackerOne report ${server.reports[3]!.id}`, description: "\ufffd half a character" });
  });
});

describe("the webhook", () => {
  const signed = (body: string, secret = SECRET) => ({ body, headers: { "x-h1-event": "report_triaged", "x-h1-signature": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` } });
  const about = (id: unknown) => JSON.stringify({ data: { activity: { type: "activity-bug-triaged" }, report: { id, type: "report", attributes: { title: "Not what is used", state: "triaged" } } } });

  it("brings the report at once, as HackerOne has it now", async () => {
    const server = hackerone(1);
    const p = await plugin(server);
    expect(await p.hook("changed", signed(about(server.reports[0]!.id)))).toMatchObject({ status: 200, body: "" });
    expect(p.seen.inbox).toMatchObject([{ rule: "3120001", report: { title: "Report 1" } }]);
    // The same message again, and the schedule after it.
    await p.hook("changed", signed(about(server.reports[0]!.id)));
    await p.schedule("fetch");
    expect(p.seen.inbox).toHaveLength(1);
  });

  it("believes nobody without the right signature", async () => {
    const server = hackerone(1);
    const p = await plugin(server);
    const body = about(server.reports[0]!.id);
    expect(await p.hook("changed", signed(body, "another secret"))).toMatchObject({ status: 401 });
    expect(await p.hook("changed", { ...signed(body), body: `${body} ` })).toMatchObject({ status: 401 });
    expect(await p.hook("changed", { body })).toMatchObject({ status: 401 });
    expect(await (await plugin(server, { secrets: { token: "s3cret" } })).hook("changed", signed(body, ""))).toMatchObject({ status: 403 });
    expect(p.seen.requests).toEqual([]);
  });

  it("leaves out what isn't for Flawtrail", async () => {
    const server = hackerone();
    server.add({ state: "new" });
    server.add({ program: "other" });
    const p = await plugin(server);
    for (const id of [...server.reports.map((r) => r.id), "999", "../me/programs", null, { a: 1 }]) expect(await p.hook("changed", signed(about(id)))).toMatchObject({ status: 200 });
    expect(await p.hook("changed", signed("null"))).toMatchObject({ status: 200 });
    expect(await p.hook("changed", signed("not json"))).toMatchObject({ status: 400 });
    expect(p.seen.inbox).toEqual([]);
    expect(p.seen.requests).toHaveLength(3);
  });
});

describe("the button in the palette", () => {
  it("fetches now, and says what came", async () => {
    const server = hackerone(1);
    const p = await plugin(server, { person: ADA });
    expect(await p.action("fetch")).toEqual({ message: "1 new report in the inbox.", href: "/inbox" });
    expect(await p.action("fetch")).toEqual({ message: "Connected to HackerOne. Nothing new." });
    const many = await plugin(hackerone(90), { person: ADA, settings: { engagement: "PT-27-003" } });
    expect(await many.action("fetch")).toEqual({ message: "20 new reports in the triage of PT-27-003. The rest follows within 15 minutes.", href: "/engagements/e1/triage" });
  });

  it.each([
    [{ status: 401, body: { errors: [{ status: 401, title: "Unauthorized" }] } }, "HackerOne doesn't accept the token. An administrator checks this in Settings → Plugins. HackerOne says: Unauthorized"],
    [{ status: 403, body: { errors: [{ status: 403, detail: "API access is not included in this organization's current plan." }] } }, "Somebody who manages HackerOne can give it the right. HackerOne says: API access is not included in this organization's current plan."],
    [{ status: 429, body: "slow down" }, "HackerOne is getting too many requests. Try again in a few minutes."],
    [{ status: 500, body: "" }, "HackerOne answered with status 500."],
    [{ status: 200, body: "<html>" }, "HackerOne gave an answer that Flawtrail can't read."],
  ])("says what is wrong after %j", async (answer, message) => {
    const server = hackerone(1);
    server.instead = () => answer;
    await expect((await plugin(server, { person: ADA })).action("fetch")).rejects.toThrow(message);
  });

  it("names the programmes the token can see", async () => {
    const server = hackerone();
    server.handles = ["acme-labs", "acme-shop"];
    const p = await plugin(server, { person: ADA });
    await expect(p.action("fetch")).rejects.toThrow("The token can't see a programme called acme. It can see: acme-labs, acme-shop. An administrator checks this in Settings → Plugins.");
    server.handles = [];
    await expect(p.action("fetch")).rejects.toThrow("It can't see any. Give it access in HackerOne");
  });
});

/** A finding that came from a report, by way of the inbox. */
async function accepted(server: ReturnType<typeof hackerone>, o: TestOptions = {}) {
  const p = await plugin(server, { findings: [{ id: "f1", ref: "PT-27-003-F01" }, { id: "f2" }], ...o });
  await p.schedule("fetch");
  for (const r of p.seen.inbox) Object.assign(r, { state: "accepted", finding: "f1" });
  return p;
}

describe("on the finding", () => {
  it("a panel shows where the report stands", async () => {
    const server = hackerone();
    server.add({ bounties: [{ amount: "500.00", bonus_amount: "50.00" }, { amount: "25.50" }] });
    const p = await accepted(server);
    expect(p.manifest.panels[0]!.audience).toBe("team");
    expect(await p.panel("report", { findingId: "f1" })).toEqual({
      blocks: [
        {
          type: "facts",
          items: [
            { label: "Report", value: "#3120001", href: "https://hackerone.com/reports/3120001" },
            { label: "Status", value: "Triaged", tone: "info" },
            { label: "Reporter", value: "alice" },
            { label: "Bounty", value: "575.50 USD" },
            { label: "Submitted", value: "2027-01-01" },
          ],
        },
      ],
      actions: [],
    });
    expect(await p.panel("report", { findingId: "f2" })).toBeNull();
  });

  it("also in triage, and with several reports after findings were merged", async () => {
    const p = await plugin(hackerone(1), { settings: { engagement: "PT-27-003" }, findings: [{ id: "f1" }] });
    await p.schedule("fetch");
    expect(await p.panel("report", { findingId: "triage-1" })).toMatchObject({ blocks: [{ items: [{ value: "#3120001" }, {}, {}, { value: "None yet" }, {}] }] });
    expect(await p.panel("report", { findingId: "f1" })).toBeNull();
    const two = await accepted(hackerone(2));
    expect((await two.panel("report", { findingId: "f1" }))!.blocks).toHaveLength(2);
  });

  it("keeps the link when HackerOne doesn't answer", async () => {
    const server = hackerone(1);
    const p = await accepted(server);
    server.instead = () => ({ status: 429 });
    expect(await p.panel("report", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{ value: "#3120001", href: "https://hackerone.com/reports/3120001" }] }, { type: "note", text: "HackerOne is getting too many requests. Try again in a few minutes." }] });
    server.instead = () => undefined;
    server.reports.length = 0;
    expect(await p.panel("report", { findingId: "f1" })).toMatchObject({ blocks: [{}, { text: "HackerOne doesn't have it any more, or the token may not see it." }] });
  });
});

describe("back to HackerOne", () => {
  it("goes nothing while an administrator hasn't turned it on", async () => {
    const server = hackerone(1);
    const p = await accepted(server);
    await p.event("retest_passed", { findingId: "f1" });
    await expect(p.action("resolve", { findingId: "f1" })).rejects.toThrow("An administrator has to allow this first");
    expect(server.activities).toEqual([]);
    expect(p.seen.requests.every((r) => r.method === "GET")).toBe(true);
  });

  it("goes an internal comment after a retest passed, once", async () => {
    const server = hackerone(1);
    const p = await accepted(server, { settings: { comment: true } });
    await p.event("retest_passed", { findingId: "f1" });
    await p.event("retest_passed", { findingId: "f1" });
    await p.event("retest_passed", { findingId: "f2" });
    expect(server.activities).toEqual([{ id: "3120001", attributes: { internal: true, message: "The fix was tested again, and it works. PT-27-003-F01 in Flawtrail: https://flawtrail.test/findings/f1" } }]);
    expect(server.reports[0]!.state).toBe("triaged");
  });

  it("tries the comment again when it didn't get through", async () => {
    const server = hackerone(1);
    const p = await accepted(server, { settings: { comment: true } });
    server.instead = (r) => (r.method === "POST" ? { status: 503 } : undefined);
    await expect(p.event("retest_passed", { findingId: "f1" })).rejects.toThrow("status 503");
    server.instead = () => undefined;
    await p.event("retest_passed", { findingId: "f1" });
    expect(server.activities).toHaveLength(1);
  });

  it("goes that it is resolved, when somebody presses the button", async () => {
    const server = hackerone(1);
    const p = await accepted(server, { person: null, settings: { resolve: true } });
    expect((await p.panel("report", { findingId: "f1" }))!.actions).toEqual(["resolve"]);
    expect(p.manifest.actions.find((a) => a.id === "resolve")).toMatchObject({ places: [], confirm: expect.stringContaining("This is fixed. Thank you for your report.") });
    expect(await p.action("resolve", { findingId: "f1" })).toEqual({ message: "Marked as resolved on HackerOne: #3120001" });
    expect(server.activities).toEqual([{ id: "3120001", attributes: { message: "This is fixed. Thank you for your report.", state: "resolved" } }]);
    expect(await p.panel("report", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{}, { value: "Resolved", tone: "success" }, {}, {}, {}] }], actions: [] });
    expect(await p.action("resolve", { findingId: "f1" })).toEqual({ message: "It was closed on HackerOne already." });
    await expect(p.action("resolve", { findingId: "f2" })).rejects.toThrow("This finding has no report on HackerOne.");
    expect(server.activities).toHaveLength(1);
  });
});

describe("tools for AI agents", () => {
  const SCOUT = { id: "a1", name: "Scout" };
  const about = { finding: "f1" };
  const TEXT = "The fix is in version 4.2.";

  it("say where the report stands, but not who sent it in or what was paid", async () => {
    const server = hackerone();
    server.add({ bounties: [{ amount: "500.00" }] });
    const p = await accepted(server, { person: SCOUT });
    expect(await p.tool("find_report", about)).toEqual({ reports: [{ report: "#3120001", link: "https://hackerone.com/reports/3120001", status: "Triaged", open: true, sent: "2027-01-01" }] });
    expect(await p.tool("find_report", { finding: "f2" })).toEqual({ reports: [] });
    server.instead = () => ({ status: 429 });
    expect(await p.tool("find_report", about)).toEqual({ reports: [{ report: "#3120001", link: "https://hackerone.com/reports/3120001", problem: "HackerOne is getting too many requests. Try again in a few minutes." }] });
  });

  it("ask nobody while an administrator hasn't allowed it, or when there is no report", async () => {
    const p = await accepted(hackerone(1), { person: SCOUT });
    const allowed = await accepted(hackerone(1), { person: SCOUT, settings: { comment: true, resolve: true } });
    for (const [tool, more] of [["comment", { text: TEXT }], ["resolve", {}]] as const) {
      await expect(p.tool(tool, { ...about, ...more })).rejects.toThrow("An administrator has to allow this first, in the plugin's settings.");
      await expect(p.approve(tool, { ...about, ...more })).rejects.toThrow("An administrator has to allow this first");
      await expect(allowed.tool(tool, { finding: "f2", ...more })).rejects.toThrow("This finding has no report on HackerOne.");
    }
    expect([...p.seen.asked, ...allowed.seen.asked]).toEqual([]);
    expect([...p.seen.requests, ...allowed.seen.requests].every((r) => r.method === "GET")).toBe(true);
  });

  it("comment for the team only, with the text a person said yes to", async () => {
    const server = hackerone(1);
    const p = await accepted(server, { person: SCOUT, settings: { comment: true } });
    expect(await p.tool("comment", { ...about, text: TEXT })).toMatchObject({ state: "waiting", input: { finding: "f1", text: TEXT } });
    expect(server.activities).toEqual([]);
    expect(await p.review("comment", { ...about, text: TEXT })).toEqual({ notes: [{ tone: "info", text: "This goes on report #3120001. It is an internal comment: only your team on HackerOne can read it." }] });
    expect(await p.approve("comment", { ...about, text: `${TEXT} Thanks.` })).toEqual({ message: "Commented on HackerOne: #3120001" });
    expect(server.activities).toEqual([{ id: "3120001", attributes: { internal: true, message: `${TEXT} Thanks.` } }]);
  });

  it("don't write a comment twice when only one of two reports got it", async () => {
    const server = hackerone(2);
    const p = await accepted(server, { person: SCOUT, settings: { comment: true } });
    server.instead = (r) => (r.method === "POST" && r.url.includes("3120002") ? { status: 503 } : undefined);
    await expect(p.approve("comment", { ...about, text: TEXT })).rejects.toThrow("status 503");
    server.instead = () => undefined;
    expect(await p.approve("comment", { ...about, text: TEXT })).toEqual({ message: "Commented on HackerOne: #3120002" });
    expect(await p.approve("comment", { ...about, text: TEXT })).toEqual({ message: "This comment is on HackerOne already." });
    expect(server.activities.map((a) => a.id)).toEqual(["3120001", "3120002"]);
  });

  it("mark it as resolved after a yes, and say no when it is closed", async () => {
    const server = hackerone(1);
    const p = await accepted(server, { person: SCOUT, settings: { resolve: true } });
    expect(await p.tool("resolve", about)).toMatchObject({ state: "waiting" });
    expect(server.activities).toEqual([]);
    const what = { tone: "warning", text: "This marks report #3120001 as resolved on HackerOne. The reporter gets the message “This is fixed. Thank you for your report.” and reputation. You can't undo this from Flawtrail." };
    expect(await p.review("resolve", about)).toEqual({ notes: [what, { tone: "warning", text: "The finding itself isn't resolved in Flawtrail yet." }] });
    p.findings.get("f1")!.status = "resolved";
    expect(await p.review("resolve", about)).toEqual({ notes: [what] });
    expect(await p.approve("resolve", about)).toEqual({ message: "Marked as resolved on HackerOne: #3120001" });
    expect(server.activities).toEqual([{ id: "3120001", attributes: { message: "This is fixed. Thank you for your report.", state: "resolved" } }]);
    await expect(p.tool("resolve", about)).rejects.toThrow("It was closed on HackerOne already.");
    expect(p.seen.asked).toHaveLength(1);
  });
});
