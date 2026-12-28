import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeRequest, type FakeResponse, type TestOptions } from "@flawtrail/plugin-kit/testing";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

const CLOUD = { site: "https://nordlys-energi.atlassian.net/jira/projects", kind: "cloud", email: "flawtrail@example.com", project: "SEC" };
const SERVER = { site: "https://jira.nordlys-energi.example/jira", kind: "datacenter", project: "SEC" };
const finding = {
  id: "f1",
  ref: "PT-26-001-F01",
  title: "SQL injection in search",
  severity: "critical" as const,
  cvss: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N", score: 9.1 },
  affected: ["https://portal.example.com/search"],
  system: { id: "s1", key: "PORTAL", name: "Customer portal" },
  description: "The parameter `q` goes **straight** into the query.",
  steps: "1. Send `' OR 1=1--`",
};

/** A small Jira that remembers what it was told. */
function jira() {
  const issues: { id: string; key: string; labels: string[]; stage: string; status: string; resolution: string | null; assignee: string | null }[] = [];
  const comments: { id: string; body: unknown }[] = [];
  const created: { summary: string; description: unknown; labels: string[]; project: { key: string }; issuetype: { name: string } }[] = [];
  const it = {
    issues,
    comments,
    created,
    /** Whether the search knows new issues yet. */
    behind: false,
    /** Answers instead of Jira when it gives something back. */
    instead: (_r: FakeRequest): FakeResponse | undefined | void => undefined,
    move: (key: string, stage: string, status: string, resolution: string | null = null) => Object.assign(issues.find((i) => i.key === key)!, { stage, status, resolution }),
    add: (key: string, stage = "new", labels: string[] = []) => issues.push({ id: String(10_000 + issues.length), key, labels, stage, status: stage, resolution: null, assignee: null }),
    fetch(r: FakeRequest): FakeResponse {
      const other = it.instead(r);
      if (other) return other;
      const path = new URL(r.url).pathname.replace(/^.*\/rest\/api\/\d/, "");
      const body = JSON.parse(r.body ?? "null");
      const show = (i: (typeof issues)[number]) => ({
        id: i.id,
        key: i.key,
        fields: { status: { name: i.status, statusCategory: { key: i.stage } }, resolution: i.resolution && { name: i.resolution }, assignee: i.assignee && { displayName: i.assignee } },
      });
      const one = (name: string) => issues.find((i) => i.id === name || i.key === name);
      if (path === "/issue") {
        it.add(`SEC-${issues.length + 1}`, "new", body.fields.labels);
        created.push(body.fields);
        return { status: 201, body: { id: issues.at(-1)!.id, key: issues.at(-1)!.key } };
      }
      if (path === "/issue/bulkfetch") return { body: { issues: body.issueIdsOrKeys.flatMap((k: string) => one(k) ?? []).map(show) } };
      if (path === "/search" || path === "/search/jql") {
        const label = /^labels = "(.+)" /.exec(body.jql)?.[1];
        if (label) return { body: { issues: it.behind ? [] : issues.filter((i) => i.labels.includes(label)).map(({ id }) => ({ id })) } };
        const names: string[] = /^issue in \((.+)\)$/.exec(body.jql)![1]!.split(",");
        const missing = names.find((n) => !one(n));
        if (missing) return { status: 400, body: { errorMessages: [`An issue with key '${missing}' does not exist for field 'issue'.`], errors: {} } };
        return { body: { issues: names.map((n) => show(one(n)!)) } };
      }
      const [, id, comment] = /^\/issue\/([^/]+)(\/comment)?$/.exec(path)!;
      const found = one(id!);
      if (!found) return { status: 404, body: { errorMessages: ["Issue does not exist or you do not have permission to see it."], errors: {} } };
      if (!comment) return { body: show(found) };
      comments.push({ id: found.key, body: body.body });
      return { status: 201, body: { id: "1" } };
    },
  };
  return it;
}

const plugin = (server: ReturnType<typeof jira>, o: TestOptions = {}) => testPlugin(folder, { findings: [finding], secrets: { token: "s3cret" }, fetch: (r) => server.fetch(r), ...o, settings: { ...CLOUD, ...o.settings } });
const ADA = { id: "u1", name: "Ada" };
const all = (v: unknown) => JSON.stringify(v);

describe("creating a ticket", () => {
  it("makes one in Jira Cloud with the short text", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA, settings: { labels: "security, pen test" } });
    expect(await p.action("createTicket", { findingId: "f1" })).toEqual({ message: "Created SEC-1", href: "https://nordlys-energi.atlassian.net/browse/SEC-1" });
    expect(p.findings.get("f1")?.ticket).toBe("SEC-1");

    const request = p.seen.requests.at(-1)!;
    expect(request).toMatchObject({ method: "POST", url: "https://nordlys-energi.atlassian.net/rest/api/3/issue", secrets: ["token"] });
    expect(server.created[0]).toMatchObject({ summary: "[Critical] PT-26-001-F01: SQL injection in search", project: { key: "SEC" }, issuetype: { name: "Task" }, labels: ["security", "pen", "test", "flawtrail-f1"] });
    const text = all(server.created[0]!.description);
    expect(server.created[0]!.description).toMatchObject({ type: "doc", version: 1 });
    for (const part of ["https://flawtrail.test/findings/f1", "9.1 (CVSS:3.1/", "https://portal.example.com/search", "Customer portal"]) expect(text).toContain(part);
    // How to exploit it stays in Flawtrail.
    for (const part of ["straight", "OR 1=1"]) expect(text).not.toContain(part);
  });

  it("makes one in Jira Data Center, as wiki markup and with a bearer token", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA, settings: { ...SERVER, email: "", content: "full" } });
    expect(await p.action("createTicket", { findingId: "f1" })).toMatchObject({ href: "https://jira.nordlys-energi.example/jira/browse/SEC-1" });
    expect(p.seen.requests.map((r) => r.url)).toEqual(["https://jira.nordlys-energi.example/jira/rest/api/2/search", "https://jira.nordlys-energi.example/jira/rest/api/2/issue"]);
    const text = server.created[0]!.description as string;
    expect(text).toContain("h2. Description\n\nThe parameter {{q}} goes *straight* into the query.");
    expect(text).toContain("h2. Steps to reproduce\n\n# Send {{' OR 1=1\\-\\-}}");
    expect(text).toContain("[Open PT-26-001-F01 in Flawtrail|https://flawtrail.test/findings/f1]");
  });

  it("never makes a second one", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA });
    await p.action("createTicket", { findingId: "f1" });
    expect(await p.action("createTicket", { findingId: "f1" })).toEqual({ message: "This finding already has the ticket SEC-1.", href: "https://nordlys-energi.atlassian.net/browse/SEC-1" });
    // Someone emptied the field: the same ticket comes back, also while the search is behind.
    p.findings.get("f1")!.ticket = "";
    server.behind = true;
    expect(await p.action("createTicket", { findingId: "f1" })).toMatchObject({ message: "SEC-1 was already in Jira. It is linked now." });
    expect(server.created).toHaveLength(1);
  });

  it("leaves another system's ticket alone", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket: "OPS-7" }] });
    expect(await p.action("createTicket", { findingId: "f1" })).toEqual({ message: "This finding already has the ticket OPS-7." });
    expect(await p.panel("ticket", { findingId: "f1" })).toBeNull();
    expect(p.seen.requests).toHaveLength(0);
  });

  it("finds the ticket again when the answer got lost", async () => {
    const server = jira();
    server.behind = true;
    server.instead = (r) => {
      if (!r.url.endsWith("/issue")) return;
      server.instead = () => undefined;
      server.fetch(r);
      throw new Error("The connection was closed.");
    };
    const p = await plugin(server, { person: ADA });
    await expect(p.action("createTicket", { findingId: "f1" })).rejects.toThrow(/connection was closed/);
    // Jira's search doesn't show it yet, so nothing is made.
    await expect(p.action("createTicket", { findingId: "f1" })).rejects.toThrow(/Look again in 10 minutes/);
    server.behind = false;
    expect(await p.action("createTicket", { findingId: "f1" })).toMatchObject({ message: "SEC-1 was already in Jira. It is linked now." });
    expect(server.created).toHaveLength(1);
  });

  it("makes one ticket when two people press the button at the same moment", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA });
    const both = await Promise.allSettled([p.action("createTicket", { findingId: "f1" }), p.action("createTicket", { findingId: "f1" })]);
    expect(both.some((r) => r.status === "fulfilled")).toBe(true);
    expect(server.created).toHaveLength(1);
    expect(p.findings.get("f1")?.ticket).toBe("SEC-1");
  });

  it.each([
    [401, { errorMessages: ["Client must be authenticated."] }, /doesn't accept the account or the token.*Client must be authenticated/],
    [403, "<html>Forbidden</html>", /isn't allowed to do this/],
    [404, { errorMessages: [], errors: {} }, /can't find this/],
    [400, { errorMessages: [], errors: { issuetype: "Specify a valid issue type", customfield_10010: "Team is\nrequired." } }, /Jira refused this\. issuetype: Specify a valid issue type customfield_10010: Team is required\./],
    [503, "", /status 503/],
    [200, "<html>Sign in</html>", /not like Jira/],
  ])("says what is wrong when Jira answers %i", async (status, body, message) => {
    const server = jira();
    server.instead = (r) => (r.url.endsWith("/issue") ? { status, body } : undefined);
    const p = await plugin(server, { person: ADA });
    await expect(p.action("createTicket", { findingId: "f1" })).rejects.toThrow(message);
    expect(p.findings.get("f1")?.ticket).toBe("");
    // After a clear no, the next try doesn't have to wait.
    server.instead = () => undefined;
    if (status >= 400 && status < 500) expect(await p.action("createTicket", { findingId: "f1" })).toMatchObject({ message: "Created SEC-1" });
  });

  it("makes the ticket without the write-up when Jira doesn't take it", async () => {
    const server = jira();
    server.instead = (r) => (r.url.endsWith("/issue") && r.body!.includes("straight") ? { status: 400, body: { errorMessages: ["INVALID_INPUT"], errors: {} } } : undefined);
    const p = await plugin(server, { person: ADA, settings: { content: "full" } });
    expect(await p.action("createTicket", { findingId: "f1" })).toMatchObject({ message: "Created SEC-1" });
    expect(all(server.created[0]!.description)).toContain("couldn't be put in this ticket");
  });

  it("only works with released findings and a complete setup", async () => {
    const server = jira();
    const draft = await plugin(server, { person: ADA, findings: [{ ...finding, released: false }] });
    await expect(draft.action("createTicket", { findingId: "f1" })).rejects.toThrow(/doesn't exist/);
    const half = await plugin(server, { person: ADA, settings: { email: "" } });
    await expect(half.action("createTicket", { findingId: "f1" })).rejects.toThrow(/needs the email address/);
    expect(server.created).toHaveLength(0);
  });

  it("sends nothing to any other host", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA });
    await p.action("createTicket", { findingId: "f1" });
    expect(new Set(p.seen.requests.map((r) => new URL(r.url).host))).toEqual(new Set(["nordlys-energi.atlassian.net"]));
    expect(p.manifest).toMatchObject({ permissions: ["read:findings", "write:remediation"], hosts: ["{site}"] });
  });
});

describe("hostile text", () => {
  const nasty = {
    ...finding,
    title: `x\n${"long ".repeat(100)}`,
    affected: ["!https://evil.example/a.png!", ...Array.from({ length: 30 }, (_, i) => `host${i}.example.com`)],
    description: "![p](https://evil.example/p.png) [~admin] {html}<script>{html} !https://evil.example/b.png! [here](javascript:alert(1))\n\n```\n{noformat}\nh1. out\n```\n\n**open _never `closed",
    steps: "> ".repeat(500) + "\n" + "*a ".repeat(3000),
    recommendation: "word ".repeat(12_000),
  };

  it("stays text in Data Center", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA, findings: [nasty], settings: { ...SERVER, content: "full" } });
    await p.action("createTicket", { findingId: "f1" });
    const { summary, description } = server.created[0]! as { summary: string; description: string };
    expect(summary.length).toBeLessThanOrEqual(255);
    expect(summary).not.toContain("\n");
    expect(description).toContain("\\[\\~admin\\] \\{html\\}<script>\\{html\\} \\!https://evil.example/b.png\\! here");
    expect(description).toContain("* \\!https://evil.example/a.png\\!");
    expect(description).toContain("{noformat}\n{ noformat}\nh1. out\n{noformat}");
    expect(description).not.toContain("p.png");
    expect(description).toContain("And 11 more in Flawtrail.");
    expect(description.length).toBeLessThan(32_767);
    expect(description).toContain("The rest didn't fit.");
  });

  it("stays text in Cloud", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA, findings: [nasty], settings: { content: "full" } });
    await p.action("createTicket", { findingId: "f1" });
    const text = all(server.created[0]!.description);
    expect(text.length).toBeLessThan(32_767);
    expect([...text.matchAll(/"href":"([^"]+)"/g)].map((m) => m[1])).toEqual(["https://flawtrail.test/findings/f1"]);
    expect(text).not.toContain("javascript:");
    expect(text).not.toContain('"text":""');
  });

  it("turns Markdown into nodes that Jira takes", async () => {
    const server = jira();
    const description = "# Head\n\nOne **two *three*** `co*de` [four](https://a.example/x)  \nfive\n\n- a\n  1. b\n\n     ```sql\n     select 1\n     ```\n- c\n\n> q\n\n| h | i\\|j |\n| --- | --- |\n| 1 |\n\n---";
    const p = await plugin(server, { person: ADA, findings: [{ ...finding, description, steps: "" }], settings: { content: "full" } });
    await p.action("createTicket", { findingId: "f1" });
    const text = (t: string, ...marks: object[]) => ({ type: "text", text: t, ...(marks.length && { marks }) });
    const para = (...content: object[]) => ({ type: "paragraph", content });
    const { content } = server.created[0]!.description as { content: { type: string; content?: { text?: string }[] }[] };
    expect(content.slice(content.findIndex((n) => n.content?.[0]?.text === "Description") + 1)).toEqual([
      { type: "heading", attrs: { level: 1 }, content: [text("Head")] },
      para(text("One "), text("two ", { type: "strong" }), text("three", { type: "strong" }, { type: "em" }), text(" "), text("co*de", { type: "code" }), text(" "), text("four", { type: "link", attrs: { href: "https://a.example/x" } }), { type: "hardBreak" }, text("five")),
      {
        type: "bulletList",
        content: [
          { type: "listItem", content: [para(text("a")), { type: "orderedList", attrs: { order: 1 }, content: [{ type: "listItem", content: [para(text("b")), { type: "codeBlock", content: [text("select 1")] }] }] }] },
          { type: "listItem", content: [para(text("c"))] },
        ],
      },
      { type: "blockquote", content: [para(text("q"))] },
      {
        type: "table",
        content: [
          { type: "tableRow", content: [{ type: "tableHeader", content: [para(text("h"))] }, { type: "tableHeader", content: [para(text("i|j"))] }] },
          { type: "tableRow", content: [{ type: "tableCell", content: [para(text("1"))] }, { type: "tableCell", content: [para()] }] },
        ],
      },
      { type: "rule" },
    ]);
  });
});

describe("a released finding", () => {
  it("gets a ticket when that is switched on, and only once", async () => {
    const server = jira();
    const off = await plugin(server);
    await off.event("released_finding", { findingId: "f1" });
    expect(off.seen.requests).toHaveLength(0);

    const p = await plugin(server, { settings: { onRelease: true } });
    await p.event("released_finding", { findingId: "f1" });
    await p.event("released_finding", { findingId: "f1" });
    expect(server.created).toHaveLength(1);
    expect(p.findings.get("f1")?.ticket).toBe("SEC-1");
  });

  it("shows on the finding why there is no ticket", async () => {
    const server = jira();
    server.instead = () => ({ status: 401 });
    const p = await plugin(server, { settings: { onRelease: true } });
    expect(await p.panel("ticket", { findingId: "f1" })).toBeNull();
    await expect(p.event("released_finding", { findingId: "f1" })).rejects.toThrow(/account or the token/);
    expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "note", tone: "warning", text: expect.stringContaining("doesn't accept the account") }], actions: ["createTicket"] });
    server.instead = () => undefined;
    await p.event("released_finding", { findingId: "f1" });
    expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "facts" }], actions: [] });
  });
});

describe("the panel", () => {
  it("shows the ticket, where it stands and who has it", async () => {
    const server = jira();
    server.add("SEC-9", "indeterminate");
    Object.assign(server.issues[0]!, { status: "In Progress", assignee: "Kari Nordmann" });
    const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket: "https://nordlys-energi.atlassian.net/browse/SEC-9?focused=1" }] });
    expect(await p.panel("ticket", { findingId: "f1" })).toEqual({
      actions: [],
      blocks: [
        {
          type: "facts",
          items: [
            { label: "Ticket", value: "SEC-9", href: "https://nordlys-energi.atlassian.net/browse/SEC-9" },
            { label: "Status", value: "In Progress", tone: "info" },
            { label: "Assignee", value: "Kari Nordmann" },
          ],
        },
      ],
    });
  });

  it("says so when the ticket is gone, and keeps the link when Jira is down", async () => {
    const server = jira();
    const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket: "SEC-404" }] });
    expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "note", text: expect.stringContaining("Jira has no SEC-404") }] });
    server.instead = () => ({ status: 502 });
    expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{ value: "SEC-404" }] }, { type: "note", tone: "danger", text: expect.stringContaining("502") }] });
  });
});

it("the widget counts tickets, and lists what has none or is done in Jira only", async () => {
  const server = jira();
  const other = { ...finding, title: "Missing header", severity: "low" as const };
  const p = await testPlugin(folder, {
    settings: CLOUD, secrets: { token: "s3cret" }, person: { id: "u1", name: "Ada" }, fetch: (r) => server.fetch(r),
    findings: [finding, { ...other, id: "f2" }, { ...finding, id: "f3", ref: "PT-26-001-F03", title: "Open redirect", severity: "medium" }, { ...other, id: "f4", status: "resolved" }, { ...other, id: "f5", released: false, releasedAt: null }, { ...other, id: "f6", ticket: "https://github.com/acme/security/issues/4" }],
  });
  await p.action("createTicket", { findingId: "f1" });
  const { length } = server.issues;
  expect(length).toBe(1);
  const widget = () => p.widget("tickets").then((w) => w!.blocks);
  const without = { type: "list", title: "No ticket yet", items: [{ text: "Open redirect", href: "/findings/f3" }, { text: "Missing header", href: "/findings/f2" }] };
  expect(await widget()).toMatchObject([{ items: [{ value: 1 }, { value: 2 }, { value: 0 }] }, without]);
  // Done in Jira, but whoever fixes it hasn't had a retest here.
  server.move(server.issues[0]!.key, "done", "Done", "Fixed");
  await p.schedule("follow");
  p.findings.get("f1")!.status = "open";
  const { length: asked } = p.seen.requests;
  expect(await widget()).toMatchObject([{ items: [{ value: 1 }, { value: 2 }, { value: 1 }] }, { title: "Done in Jira, but still open here", items: [{ text: finding.title, detail: `${finding.ref}, ${finding.system.name}` }] }, without]);
  expect(p.seen.requests).toHaveLength(asked);
});

describe("what happens in Flawtrail", () => {
  it.each([
    ["changed_remediation", { from: "open", to: "in_progress" }, "changed from open to in progress"],
    ["requested_retest", {}, "requested a retest"],
    ["retest_passed", {}, "the fix works"],
    ["retest_failed", {}, "still open"],
    ["accepted_risk", {}, "accepted until 2026-06-30"],
    ["risk_acceptance_expired", {}, "acceptance expired"],
    ["marked_false_positive", {}, "false positive"],
  ])("becomes a comment: %s", async (event, details, words) => {
    const server = jira();
    server.add("SEC-9");
    const p = await plugin(server, { findings: [{ ...finding, ticket: "SEC-9", riskReason: "The old portal closes soon.", riskUntil: "2026-06-30T00:00:00.000Z" }] });
    await p.event(event, { findingId: "f1", details });
    // The same event can come twice.
    await p.event(event, { findingId: "f1", details });
    expect(server.comments).toHaveLength(1);
    expect(all(server.comments[0]!.body)).toContain(words);
    expect(all(server.comments[0]!.body)).toContain("https://flawtrail.test/findings/f1");
    expect(all(server.comments[0]!.body)).not.toContain("old portal");
  });

  it("is plain text for Data Center", async () => {
    const server = jira();
    server.add("SEC-9");
    const p = await plugin(server, { settings: SERVER, findings: [{ ...finding, ticket: "SEC-9" }] });
    await p.event("retest_failed", { findingId: "f1" });
    expect(server.comments[0]!.body).toBe("The retest shows that the finding is still open. The fix needs more work. [PT-26-001-F01 in Flawtrail|https://flawtrail.test/findings/f1]");
  });

  it("stays in Flawtrail without a ticket, and when only the ticket changed", async () => {
    const server = jira();
    server.add("SEC-9");
    const p = await plugin(server, { findings: [finding, { ...finding, id: "f2", ticket: "SEC-9" }] });
    await p.event("retest_passed", { findingId: "f1" });
    await p.event("changed_remediation", { findingId: "f2", details: { from: "open", to: "open" } });
    expect(p.seen.requests).toHaveLength(0);
  });
});

describe.each([
  ["Cloud", CLOUD],
  ["Data Center", SERVER],
])("what happens in Jira %s", (_name, settings) => {
  it("comes back once for every move, without ping-pong", async () => {
    const server = jira();
    const p = await plugin(server, { settings: { ...settings, onRelease: true } });
    const f = p.findings.get("f1")!;
    await p.event("released_finding", { findingId: "f1" });
    await p.schedule("follow");
    expect(p.seen.retests).toHaveLength(0);

    server.move("SEC-1", "indeterminate", "In Progress");
    await p.schedule("follow");
    expect(f.status).toBe("in_progress");
    // Someone sets it back in Flawtrail: that stays.
    f.status = "open";
    await p.schedule("follow");
    expect(f.status).toBe("open");

    server.move("SEC-1", "done", "Done", "Won't do");
    await p.schedule("follow");
    await p.schedule("follow");
    expect(p.seen.retests).toEqual([{ id: "f1", note: "SEC-1 is Done (Won't do) in Jira." }]);

    // The retest fails while the ticket stays done: no new request.
    f.status = "in_progress";
    await p.schedule("follow");
    expect(p.seen.retests).toHaveLength(1);
    // Reopened and done again: a new one.
    server.move("SEC-1", "indeterminate", "In Progress");
    await p.schedule("follow");
    server.move("SEC-1", "done", "Done");
    await p.schedule("follow");
    expect(p.seen.retests).toHaveLength(2);
    expect(server.comments).toHaveLength(0);
  });

  it("asks for many tickets at once, and copes with deleted ones", async () => {
    const server = jira();
    const findings = Array.from({ length: 150 }, (_, i) => ({ ...finding, id: `f${i}`, ticket: `SEC-${i}` }));
    for (let i = 0; i < 150; i++) if (i !== 42) server.add(`SEC-${i}`, "indeterminate");
    const p = await plugin(server, { findings, settings });
    await p.schedule("follow");
    expect(p.seen.updates.filter((u) => u.status === "in_progress")).toHaveLength(149);
    expect(p.seen.requests.length).toBeLessThan(20);
    const before = p.seen.updates.length;
    await p.schedule("follow");
    expect(p.seen.updates).toHaveLength(before);
  });
});

describe("following tickets", () => {
  it("doesn't ask for a retest when that is off, or for what was done before", async () => {
    const server = jira();
    server.add("SEC-1", "done");
    server.add("SEC-2", "new");
    const findings = [{ ...finding, ticket: "SEC-1" }, { ...finding, id: "f2", ticket: "sec-2" }];
    const on = await plugin(server, { findings });
    await on.schedule("follow");
    expect(on.seen.retests).toHaveLength(0);
    server.move("SEC-2", "done", "Done");
    await on.schedule("follow");
    expect(on.seen.retests).toMatchObject([{ id: "f2" }]);

    const off = await plugin(server, { findings, settings: { retest: false } });
    server.move("SEC-2", "new", "To Do");
    await off.schedule("follow");
    server.move("SEC-2", "done", "Done");
    await off.schedule("follow");
    expect(off.seen.retests).toHaveLength(0);
  });

  it("leaves other statuses and other systems' tickets alone", async () => {
    const server = jira();
    server.add("SEC-1", "indeterminate");
    const p = await plugin(server, {
      findings: [
        { ...finding, ticket: "OPS-1" },
        { ...finding, id: "f2", ticket: "SEC-1", status: "risk_accepted" },
        { ...finding, id: "f3", ticket: "SEC-1", status: "ready_for_retest" },
        { ...finding, id: "f4", ticket: "SEC-1", status: "resolved" },
      ],
    });
    await p.schedule("follow");
    expect(p.seen.requests).toHaveLength(0);
    expect(p.seen.updates).toHaveLength(0);
  });

  it("keeps following a ticket that moved to another project", async () => {
    const server = jira();
    const p = await plugin(server, { settings: { onRelease: true } });
    await p.event("released_finding", { findingId: "f1" });
    Object.assign(server.issues[0]!, { key: "WEB-3", stage: "indeterminate", status: "Doing" });
    await p.schedule("follow");
    expect(p.findings.get("f1")).toMatchObject({ status: "in_progress", ticket: "SEC-1" });
    expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{ value: "WEB-3" }, { value: "Doing" }, {}] }] });
  });
});

describe("agents", () => {
  const SCOUT = { id: "a1", name: "Scout", agent: true };
  const ticketed = { ...finding, ticket: "SEC-9" };
  /** Jira with SEC-9, and a finding that has it. */
  async function start(o: TestOptions = {}, stage = "indeterminate") {
    const server = jira();
    server.add("SEC-9", stage);
    return { server, p: await plugin(server, { person: ADA, findings: [ticketed], ...o }) };
  }

  it("look up the ticket, and only that", async () => {
    const { server, p } = await start({ person: SCOUT });
    Object.assign(server.issues[0]!, { status: "In Review", assignee: "Kari Nordmann" });
    const find = () => p.tool("find_ticket", { finding: "f1" });
    expect(await find()).toEqual({ ticket: "SEC-9", url: "https://nordlys-energi.atlassian.net/browse/SEC-9", status: "In Review", stage: "in progress", assignee: "Kari Nordmann" });
    server.move("SEC-9", "done", "Done", "Won't do");
    server.issues[0]!.assignee = null;
    expect(await find()).toMatchObject({ status: "Done (Won't do)", stage: "done", assignee: null });
    expect(p.seen.requests.every((r) => r.method === "GET")).toBe(true);
    expect(p.seen.updates).toEqual([]);
  });

  it.each([
    ["", null, "This finding has no ticket yet.", 0],
    ["OPS-7", "OPS-7", "The ticket OPS-7 isn't in the Jira project SEC, so Flawtrail doesn't follow it.", 0],
    ["SEC-404", "SEC-404", "Jira has no SEC-404, or its account may not see it.", 1],
  ])("hear why there is nothing to look at: %s", async (typed, ticket, why, asked) => {
    const { p } = await start({ person: SCOUT, findings: [{ ...finding, ticket: typed }] });
    expect(await p.tool("find_ticket", { finding: "f1" })).toEqual({ ticket, why });
    await expect(p.tool("comment", { finding: "f1", text: "Hello" })).rejects.toThrow(why);
    expect(p.seen.requests).toHaveLength(asked * 2);
    expect(p.seen.asked).toEqual([]);
  });

  it("ask for a ticket, which a person makes", async () => {
    const { server, p } = await start({ findings: [finding] });
    const asked = await p.tool("create_ticket", { finding: "f1" });
    expect(asked).toMatchObject({ state: "waiting", finding: "f1", input: { finding: "f1" } });
    expect(await p.review("create_ticket", { finding: "f1" })).toEqual({ notes: [{ tone: "info", text: "The ticket gets the finding's title, severity, CVSS, targets and a link. Everyone who can read the project SEC in Jira can read it, and Jira may send it by email." }] });
    expect(p.seen.requests).toEqual([]);

    expect(await p.approve("create_ticket", { finding: "f1" })).toEqual({ message: "Created SEC-2", href: "https://nordlys-energi.atlassian.net/browse/SEC-2" });
    expect(server.created).toMatchObject([{ summary: "[Critical] PT-26-001-F01: SQL injection in search" }]);
    expect(p.findings.get("f1")!.ticket).toBe("SEC-2");
    // Another one that was asked for meanwhile doesn't make a second ticket.
    expect(await p.approve("create_ticket", { finding: "f1" })).toMatchObject({ message: "This finding already has the ticket SEC-2." });
    await expect(p.tool("create_ticket", { finding: "f1" })).rejects.toThrow("This finding already has the ticket SEC-2.");
    expect(server.created).toHaveLength(1);
  });

  it("have the person warned when the whole write-up goes along", async () => {
    const { p } = await start({ findings: [finding], settings: { content: "full" } });
    expect(await p.review("create_ticket", { finding: "f1" })).toMatchObject({ notes: [{ tone: "warning", text: expect.stringContaining("the full write-up, which says how to exploit the vulnerability") }] });
  });

  it("ask to comment, and what the person agreed to is written", async () => {
    const { server, p } = await start();
    const asked = await p.tool("comment", { finding: "f1", text: "The query is built in `search.ts`." });
    expect(asked).toMatchObject({ state: "waiting", input: { text: "The query is built in `search.ts`." } });
    expect(await p.review("comment", { finding: "f1" })).toEqual({ notes: [{ tone: "warning", text: "Everyone who can read SEC-9 in Jira can read this, and Jira may send it by email." }] });
    expect(server.comments).toEqual([]);

    expect(await p.approve("comment", { finding: "f1", text: "Bind the **parameter**.\n\n![p](https://evil.example/p.png) [here](javascript:alert(1))" })).toEqual({ message: "Commented on SEC-9", href: "https://nordlys-energi.atlassian.net/browse/SEC-9" });
    expect(server.comments).toEqual([
      {
        id: "SEC-9",
        body: {
          type: "doc",
          version: 1,
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Bind the " }, { type: "text", text: "parameter", marks: [{ type: "strong" }] }, { type: "text", text: "." }] },
            { type: "paragraph", content: [{ type: "text", text: "p" }, { type: "text", text: " " }, { type: "text", text: "here" }] },
            { type: "paragraph", content: [{ type: "text", text: "PT-26-001-F01 in Flawtrail", marks: [{ type: "link", attrs: { href: "https://flawtrail.test/findings/f1" } }] }] },
          ],
        },
      },
    ]);
  });

  it("comment in Data Center too, also on a ticket that is done", async () => {
    const { server, p } = await start({ settings: SERVER }, "done");
    expect((await p.review("comment", { finding: "f1" }))!.notes).toMatchObject([{ tone: "warning" }, { tone: "info", text: "SEC-9 is done in Jira. A comment doesn't open it again." }]);
    await p.approve("comment", { finding: "f1", text: "It is still there. [~admin]" });
    expect(server.comments[0]!.body).toBe("It is still there. \\[\\~admin\\]\n\n[PT-26-001-F01 in Flawtrail|https://flawtrail.test/findings/f1]");
  });

  it("get nowhere with a draft, or with words that aren't there or too many", async () => {
    const { p } = await start({ findings: [{ ...ticketed, released: false }, { ...ticketed, id: "f2" }] });
    for (const tool of ["find_ticket", "create_ticket"]) await expect(p.tool(tool, { finding: "f1" })).rejects.toThrow("doesn't exist");
    for (const text of ["", "x".repeat(5001)]) await expect(p.tool("comment", { finding: "f2", text })).rejects.toThrow();
    expect(p.seen.requests).toEqual([]);
  });

  it("ask whoever follows the fix", async () => {
    const { p } = await start();
    expect(p.manifest.tools.map((t) => [t.id, t.level, t.who])).toEqual([["find_ticket", "read", "edit"], ["create_ticket", "ask", "remediate"], ["comment", "ask", "remediate"]]);
  });
});
