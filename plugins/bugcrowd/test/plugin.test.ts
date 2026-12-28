import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeRequest, type FakeResponse, type TestOptions } from "@flawtrail/plugin-kit/testing";

// What both bug bounty plugins do the same way is tested with HackerOne.

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

interface Submission {
  id: string;
  program: string;
  /** What Bugcrowd has in it, over what is normal here. */
  attributes: Record<string, unknown> & { state: string; submitted_at: string };
  updated: string;
  researcher: string;
  target: string | null;
  vector: Record<string, unknown> | null;
  rewards: Record<string, unknown>[];
}
const uuid = (n: number) => `${String(n).padStart(8, "0")}-aaaa-4bbb-8ccc-dddddddddddd`;
const minute = (n: number) => new Date(Date.UTC(2027, 0, 1, 8, n)).toISOString();
const V3 = { version: "3.1", attack_vector: "N", attack_complexity: "L", privileges_required: "L", user_interaction: "N", authorization_scope: "U", confidentiality_impact: "H", integrity_impact: "N", availability_impact: "N" };
const V4 = {
  version: "4.0",
  ...{ attack_vector: "N", attack_complexity: "L", attack_requirements: "N", privileges_required: "L", user_interaction: "P" },
  ...{ vulnerable_confidentiality: "H", vulnerable_integrity: "L", vulnerable_availability: "N", subsequent_confidentiality: "N", subsequent_integrity: "N", subsequent_availability: "N" },
};

/** A small Bugcrowd that filters, sorts and pages like the real one. */
function bugcrowd(count = 0) {
  const submissions: Submission[] = [];
  const sent: { method: string; path: string; body: unknown }[] = [];
  const it = {
    submissions,
    sent,
    codes: ["other", "acme"],
    /** Answers instead of Bugcrowd when it gives something back. */
    instead: (_r: FakeRequest): FakeResponse | undefined | void => undefined,
    add: ({ attributes, ...s }: Partial<Omit<Submission, "attributes">> & { attributes?: Record<string, unknown> } = {}) => {
      const n = submissions.length + 1;
      submissions.push({ id: uuid(n), program: "acme", updated: minute(n), researcher: "alice", target: null, vector: null, rewards: [], ...s, attributes: { title: `Submission ${n}`, description: "Text", severity: 2, state: "unresolved", duplicate: false, submitted_at: minute(n), ...attributes } });
      return submissions.at(-1)!;
    },
    fetch(r: FakeRequest): FakeResponse {
      expect(r.headers.accept).toBe("application/vnd.bugcrowd+json");
      const other = it.instead(r);
      if (other) return other;
      const { pathname: path, searchParams: q } = new URL(r.url);
      if (r.method !== "GET") {
        const body = JSON.parse(r.body!);
        sent.push({ method: r.method, path, body });
        if (r.method === "PATCH") submissions.find((s) => path.endsWith(s.id))!.attributes.state = body.data.attributes.state;
        return { body: { data: {} } };
      }
      if (path === "/programs") return { body: { data: it.codes.map((code) => ({ type: "program", attributes: { code } })) } };
      expect(q.get("include")).toBe("program,researcher,target,cvss_vector,monetary_rewards");
      if (path === "/submissions") {
        const from = (key: string, value: string) => !q.get(key) || value >= q.get(key)!.replace(/^from\./, "");
        expect(q.get("sort")).toBe("submitted-asc");
        const states = q.get("filter[state]")!.replaceAll("-", "_").split(",");
        const all = submissions
          .filter((s) => s.program === q.get("filter[program]") && states.includes(s.attributes.state) && (q.get("filter[duplicate]") !== "false" || !s.attributes.duplicate) && from("filter[updated]", s.updated) && from("filter[submitted]", s.attributes.submitted_at))
          .sort((a, b) => a.attributes.submitted_at.localeCompare(b.attributes.submitted_at));
        const [offset, limit] = [Number(q.get("page[offset]")), Number(q.get("page[limit]"))];
        const page = all.slice(offset, offset + limit);
        return { body: { data: page.map(show), included: page.flatMap(about), links: offset + limit < all.length ? { next: "/submissions?next" } : {} } };
      }
      const one = submissions.find((s) => path === `/submissions/${s.id}`);
      return one ? { body: { data: show(one), included: about(one) } } : { status: 404, body: { errors: [{ status: "404", title: "Not Found", detail: "Not found" }] } };
    },
  };
  const link = (type: string, id: string) => ({ data: { type, id } });
  const show = (s: Submission) => ({
    id: s.id,
    type: "submission",
    attributes: s.attributes,
    relationships: {
      program: link("program", s.program),
      researcher: link("identity", `who-${s.researcher}`),
      target: s.target ? link("target", `on-${s.id}`) : { data: null },
      cvss_vector: s.vector ? link("cvss_vector", `cvss-${s.id}`) : { data: null },
      monetary_rewards: { data: s.rewards.map((_, i) => ({ type: "monetary_reward", id: `paid-${i}-${s.id}` })) },
    },
  });
  const about = (s: Submission) => [
    { type: "program", id: s.program, attributes: { code: s.program } },
    { type: "identity", id: `who-${s.researcher}`, attributes: { name: s.researcher } },
    ...(s.target ? [{ type: "target", id: `on-${s.id}`, attributes: { name: s.target } }] : []),
    ...(s.vector ? [{ type: "cvss_vector", id: `cvss-${s.id}`, attributes: s.vector }] : []),
    ...s.rewards.map((attributes, i) => ({ type: "monetary_reward", id: `paid-${i}-${s.id}`, attributes })),
  ];
  for (let i = 0; i < count; i++) it.add();
  return it;
}

const SECRET = "a-long-random-text";
const plugin = (server: ReturnType<typeof bugcrowd>, { settings, ...o }: TestOptions = {}) =>
  testPlugin(folder, { secrets: { token: "s3cret", hookSecret: SECRET }, fetch: (r) => server.fetch(r), engagements: [{ id: "e1", code: "PT-27-003" }], ...o, settings: { username: "flawtrail", program: "acme", ...settings } });
const ADA = { id: "u1", name: "Ada" };
const LINK = `https://tracker.bugcrowd.com/acme/submissions/${uuid(1)}`;

describe("submissions come in", () => {
  it("to the shared inbox, with everything Bugcrowd knows", async () => {
    const server = bugcrowd();
    server.add({
      attributes: {
        title: "Orders of others",
        description: "# Steps\nChange the `id`.",
        extra_info: "Tested with two accounts.",
        bug_url: "https://shop.acme.example/orders/1",
        http_request: "GET /orders/1 HTTP/1.1\nHost: shop.acme.example",
        remediation_advice: "Check who owns the order.",
        vulnerability_references: "* [OWASP](https://owasp.example/idor)\n* javascript:alert(1)",
        severity: 1,
      },
      target: "Web shop",
      vector: V3,
    });
    const p = await plugin(server);
    await p.schedule("fetch");
    expect(p.seen.inbox).toMatchObject([
      {
        rule: uuid(1),
        state: "waiting",
        report: {
          title: "Orders of others",
          severity: "critical",
          cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N",
          affected: ["https://shop.acme.example/orders/1", "Web shop"],
          description: "**Steps**\n\nChange the `id`.\n\nTested with two accounts.",
          recommendation: "Check who owns the order.",
          references: ["https://owasp.example/idor"],
          evidence: [{ caption: "HTTP request from the submission", request: "GET /orders/1 HTTP/1.1\nHost: shop.acme.example" }],
          hint: `Bugcrowd submission 00000001 by alice\n${LINK}`,
        },
      },
    ]);
    expect(p.seen.requests.every((r) => r.secrets[0] === "token" && r.url.startsWith("https://api.bugcrowd.com/"))).toBe(true);
  });

  it("to the triage of the engagement in the settings, where the finding shows the submission", async () => {
    const p = await plugin(bugcrowd(1), { settings: { engagement: "PT-27-003" } });
    await p.schedule("fetch");
    expect(p.seen.triage).toMatchObject([{ engagementId: "e1", source: "Bugcrowd", issues: [{ rule: uuid(1) }] }]);
    expect(p.seen.inbox).toEqual([]);
    expect(await p.panel("report", { findingId: "triage-1" })).toMatchObject({ blocks: [{ items: [{ label: "Submission", value: "00000001", href: LINK }, {}, {}, {}, {}] }] });
  });

  it("only the accepted ones, unless the settings ask for new ones", async () => {
    const server = bugcrowd();
    for (const state of ["new", "triaged", "unresolved", "resolved", "informational", "out_of_scope", "not_reproducible", "not_applicable"]) server.add({ attributes: { title: state, state } });
    server.add({ attributes: { title: "a duplicate", duplicate: true } });
    server.add({ attributes: { title: "somebody else's" }, program: "other" });
    const titles = async (settings: TestOptions["settings"]) => {
      const p = await plugin(server, { settings });
      await p.schedule("fetch");
      return p.seen.inbox.map((r) => r.report.title);
    };
    expect(await titles({})).toEqual(["triaged", "unresolved"]);
    expect(await titles({ which: "open" })).toEqual(["new", "triaged", "unresolved"]);
  });

  it.each([
    [1, "critical"],
    [2, "high"],
    [3, "medium"],
    [4, "low"],
    [5, "info"],
    [null, "medium"],
  ])("P%s is %s", async (severity, expected) => {
    const server = bugcrowd();
    server.add({ attributes: { severity } });
    const p = await plugin(server);
    await p.schedule("fetch");
    expect(p.seen.inbox[0]!.report.severity).toBe(expected);
    expect(p.seen.inbox[0]!.report).not.toHaveProperty("cvss");
  });

  it("with a CVSS 4.0 vector, or none when a part is missing", async () => {
    const server = bugcrowd();
    server.add({ vector: V4 });
    server.add({ vector: { ...V3, integrity_impact: null } });
    const p = await plugin(server);
    await p.schedule("fetch");
    expect(p.seen.inbox.map((r) => r.report.cvss)).toEqual(["CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:P/VC:H/VI:L/VA:N/SC:N/SI:N/SA:N", undefined]);
  });

  it("page by page, the rest in the next run, and each of them once", async () => {
    const server = bugcrowd(120);
    for (let i = 0; i < 60; i++) server.add({ attributes: { submitted_at: minute(200) } });
    const p = await plugin(server);
    await p.schedule("fetch");
    expect(p.seen.inbox).toHaveLength(100);
    await p.schedule("fetch");
    expect(p.seen.inbox.map((r) => r.rule)).toEqual(server.submissions.map((s) => s.id));
    p.seen.inbox[0]!.state = "dismissed";
    server.submissions[0]!.updated = new Date().toISOString();
    await p.schedule("fetch");
    p.seen.storage.clear();
    await p.schedule("fetch");
    expect(p.seen.inbox).toHaveLength(180);
    expect(p.seen.inbox[0]!.state).toBe("dismissed");
  });

  it("as text that can do nothing, and not longer than Flawtrail takes", async () => {
    const server = bugcrowd();
    server.add({
      attributes: { title: `<img src=x>${"A".repeat(400)}`, description: "x".repeat(300_000), extra_info: "<script>alert(1)</script>", bug_url: `javascript:${"a".repeat(5000)}`, http_request: "y".repeat(900_000), vulnerability_references: "https://a.example/".repeat(9000) },
      researcher: "<b>bob</b>\n\n# admin",
      vector: { ...V3, attack_vector: "N/AV:P\n<b>" },
    });
    const p = await plugin(server);
    await p.schedule("fetch");
    const { report } = p.seen.inbox[0]!;
    expect(report.title).toHaveLength(300);
    expect(report.description!.length).toBeLessThanOrEqual(60_000);
    expect(report.hint!.split("\n")).toHaveLength(2);
  });
});

describe("the webhook", () => {
  const signed = (body: string, time: string | number = new Date().toISOString(), secret = SECRET) => ({ body, headers: { "x-bugcrowd-digest": `timestamp=${time};sha256=${createHmac("sha256", secret).update(body + time).digest("hex")}` } });
  const about = (id: unknown, type = "submission") => JSON.stringify({ data: { type: "event", attributes: { key: "submission.updated" }, relationships: { resource: { data: { type, id } } } } });

  it.each([
    ["a date", () => new Date().toISOString()],
    ["seconds", () => Math.floor(Date.now() / 1000)],
    ["milliseconds", () => Date.now()],
    ["something else", () => "soon"],
  ])("brings the submission at once, with the time as %s", async (_name, time) => {
    const p = await plugin(bugcrowd(1));
    expect(await p.hook("changed", signed(about(uuid(1)), time()))).toMatchObject({ status: 200, body: "" });
    await p.schedule("fetch");
    expect(p.seen.inbox).toMatchObject([{ rule: uuid(1), report: { title: "Submission 1" } }]);
  });

  it("believes nobody without the right signature, and nothing old", async () => {
    const p = await plugin(bugcrowd(1));
    const body = about(uuid(1));
    const good = signed(body);
    const now = new Date().toISOString();
    for (const request of [
      signed(body, now, "another secret"),
      { ...good, body: `${body} ` },
      { body },
      { body, headers: { "x-bugcrowd-digest": good.headers["x-bugcrowd-digest"].replace(/timestamp=[^;]+/, "timestamp=2030-01-01T00:00:00Z") } },
      // Signed right, but long ago.
      signed(body, new Date(Date.now() - 3_600_000).toISOString()),
      signed(body, Math.floor(Date.now() / 1000) - 3600),
      signed(body, Date.now() - 3_600_000),
    ])
      expect(await p.hook("changed", request)).toMatchObject({ status: 401 });
    expect(p.seen.requests).toEqual([]);
    expect(await (await plugin(bugcrowd(1), { secrets: { token: "s3cret" } })).hook("changed", good)).toMatchObject({ status: 403 });
  });

  it("leaves out what isn't for Flawtrail", async () => {
    const server = bugcrowd();
    server.add({ attributes: { state: "new" } });
    server.add({ program: "other" });
    server.add({ attributes: { duplicate: true } });
    const p = await plugin(server);
    for (const body of [...server.submissions.map((s) => about(s.id)), about(uuid(9)), about("../programs"), about(null), about(uuid(1), "comment"), "{}", "null"]) expect(await p.hook("changed", signed(body))).toMatchObject({ status: 200 });
    expect(await p.hook("changed", signed("not json"))).toMatchObject({ status: 400 });
    expect(p.seen.inbox).toEqual([]);
    expect(p.seen.requests).toHaveLength(4);
  });
});

describe("the button in the palette", () => {
  it("fetches now, and says what came", async () => {
    const server = bugcrowd(2);
    const p = await plugin(server, { person: ADA });
    expect(await p.action("fetch")).toEqual({ message: "2 new submissions in the inbox.", href: "/inbox" });
    expect(await p.action("fetch")).toEqual({ message: "Connected to Bugcrowd. Nothing new." });
  });

  it.each([
    [{ status: 401, body: "" }, "Bugcrowd doesn't accept the token. An administrator checks this in Settings → Plugins."],
    [{ status: 403, body: { errors: [{ detail: "Your IP address isn't allowed." }] } }, "Somebody who manages Bugcrowd can give it the right. Bugcrowd says: Your IP address isn't allowed."],
    [{ status: 429, body: "" }, "Bugcrowd is getting too many requests. Try again in a few minutes."],
  ])("says what is wrong after %j", async (answer, message) => {
    const server = bugcrowd(1);
    server.instead = () => answer;
    await expect((await plugin(server, { person: ADA })).action("fetch")).rejects.toThrow(message);
  });

  it("names the programmes the token can see", async () => {
    const server = bugcrowd();
    server.codes = ["acme-shop"];
    await expect((await plugin(server, { person: ADA })).action("fetch")).rejects.toThrow("The token can't see a programme with the code acme. It can see: acme-shop.");
  });
});

describe("on the finding, and back to Bugcrowd", () => {
  async function accepted(server: ReturnType<typeof bugcrowd>, settings: TestOptions["settings"] = {}) {
    const p = await plugin(server, { settings, findings: [{ id: "f1", ref: "PT-27-003-F01" }] });
    await p.schedule("fetch");
    Object.assign(p.seen.inbox[0]!, { state: "accepted", finding: "f1" });
    return p;
  }

  it("a panel shows where the submission stands", async () => {
    const server = bugcrowd();
    server.add({ rewards: [{ formatted_amount: "$1,234.56", cancelled: false }, { formatted_amount: "$50.00", cancelled: true }, { formatted_amount: "$100.00", cancelled: false }] });
    const p = await accepted(server);
    expect(p.manifest.panels[0]!.audience).toBe("team");
    const items = [
      { label: "Submission", value: "00000001", href: LINK },
      { label: "Status", value: "Unresolved", tone: "info" },
      { label: "Reporter", value: "alice" },
      { label: "Bounty", value: "$1,234.56 + $100.00" },
      { label: "Submitted", value: "2027-01-01" },
    ];
    expect(await p.panel("report", { findingId: "f1" })).toEqual({ blocks: [{ type: "facts", items }], actions: [] });
    server.submissions[0]!.attributes.duplicate = true;
    expect(await p.panel("report", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{}, { value: "Unresolved (duplicate)" }, {}, {}, {}] }] });
  });

  it("sends nothing while an administrator hasn't turned it on", async () => {
    const server = bugcrowd(1);
    const p = await accepted(server);
    await p.event("retest_passed", { findingId: "f1" });
    await expect(p.action("resolve", { findingId: "f1" })).rejects.toThrow("An administrator has to allow this first");
    expect(server.sent).toEqual([]);
  });

  it("comments only for the programme's own team, once", async () => {
    const server = bugcrowd(1);
    const p = await accepted(server, { comment: true });
    await p.event("retest_passed", { findingId: "f1" });
    await p.event("retest_passed", { findingId: "f1" });
    expect(server.sent).toEqual([
      {
        method: "POST",
        path: "/comments",
        body: {
          data: {
            type: "comment",
            attributes: { body: "The fix was tested again, and it works. PT-27-003-F01 in Flawtrail: https://flawtrail.test/findings/f1", visibility_scope: "customer" },
            relationships: { submission: { data: { id: uuid(1), type: "submission" } } },
          },
        },
      },
    ]);
  });

  it("gives agents tools that ask a person before anything is sent", async () => {
    const server = bugcrowd(1);
    const p = await accepted(server, { comment: true, resolve: true });
    const about = { finding: "f1" };
    expect(await p.tool("find_report", about)).toEqual({ reports: [{ report: "00000001", link: LINK, status: "Unresolved", open: true, sent: "2027-01-01" }] });
    await p.tool("comment", { ...about, text: "The fix is in version 4.2." });
    await p.tool("resolve", about);
    expect(p.seen.asked.map((r) => [r.tool, r.state])).toEqual([["comment", "waiting"], ["resolve", "waiting"]]);
    expect(server.sent).toEqual([]);
    expect(await p.review("comment", { ...about, text: "The fix is in version 4.2." })).toMatchObject({ notes: [{ text: "This goes on submission 00000001. Only your own team can read it. The researcher and Bugcrowd can't." }] });
    expect(await p.review("resolve", about)).toMatchObject({ notes: [{ text: "This marks submission 00000001 as resolved on Bugcrowd. The researcher can see it. It pays nobody. You can't undo this from Flawtrail." }, {}] });

    expect(await p.approve("comment", { ...about, text: "The fix is in version 4.2.1." })).toEqual({ message: "Commented on Bugcrowd: 00000001" });
    expect(await p.approve("resolve", about)).toEqual({ message: "Marked as resolved on Bugcrowd: 00000001" });
    expect(server.sent).toMatchObject([
      { method: "POST", path: "/comments", body: { data: { attributes: { body: "The fix is in version 4.2.1.", visibility_scope: "customer" } } } },
      { method: "PATCH", path: `/submissions/${uuid(1)}`, body: { data: { attributes: { state: "resolved" } } } },
    ]);
  });

  it("marks it as resolved when somebody presses the button", async () => {
    const server = bugcrowd(1);
    const p = await accepted(server, { resolve: true });
    expect((await p.panel("report", { findingId: "f1" }))!.actions).toEqual(["resolve"]);
    expect(await p.action("resolve", { findingId: "f1" })).toEqual({ message: "Marked as resolved on Bugcrowd: 00000001" });
    expect(server.sent).toEqual([{ method: "PATCH", path: `/submissions/${uuid(1)}`, body: { data: { type: "submission", attributes: { state: "resolved" } } } }]);
    expect((await p.panel("report", { findingId: "f1" }))!.actions).toEqual([]);
    expect(await p.action("resolve", { findingId: "f1" })).toEqual({ message: "It was closed on Bugcrowd already." });
  });
});
