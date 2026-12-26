import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type TestOptions } from "@flawtrail/plugin-kit/testing";
import { github, type FakeGitHub } from "../../shared/test/github.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

const PORTAL = { id: "s1", key: "PORTAL", name: "Customer portal" };
const finding = {
  id: "f1",
  ref: "PT-26-001-F01",
  title: "SQL injection in search",
  severity: "critical" as const,
  cvss: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N", score: 9.1 },
  affected: ["https://portal.example.com/search"],
  system: PORTAL,
  description: "The parameter `q` goes **straight** into the query.",
  steps: "1. Send `' OR 1=1--`",
  canRemediate: true,
};
const ADA = { id: "u1", name: "Ada" };
const HOUR = 3_600_000;

/** A GitHub with one private repository, and the plugin set up for it. */
async function start(o: TestOptions = {}, server: FakeGitHub = github()) {
  const repository = server.repositories[0] ?? server.repository("acme/security");
  const p = await testPlugin(folder, { findings: [finding], person: ADA, secrets: { token: "s3cret", hookSecret: "a-long-random-text" }, fetch: (r) => server.fetch(r), ...o, settings: { repository: "acme/security", ...o.settings } });
  return { p, server, repository, create: (findingId = "f1") => p.action("createIssue", { findingId }) };
}
type Started = Awaited<ReturnType<typeof start>>;
/** The same, started by Flawtrail itself: for schedules, events and hooks that list what is stored. */
const quietly = (o: TestOptions = {}, server?: FakeGitHub) => start({ ...o, person: null }, server);
const follow = ({ p }: Started) => p.schedule("follow");

describe("creating an issue", () => {
  it("makes one with the short text", async () => {
    const { p, repository, create } = await start({ settings: { labels: "security, severity: {severity}", assignees: "@octocat" } });
    expect(await create()).toEqual({ message: "Created acme/security#1.", href: "https://github.com/acme/security/issues/1" });
    expect(p.findings.get("f1")!.ticket).toBe("https://github.com/acme/security/issues/1");
    const [issue] = repository.issues;
    expect(issue).toMatchObject({ title: "[Critical] PT-26-001-F01: SQL injection in search", labels: ["security", "severity: critical"], assignees: ["octocat"] });
    expect(issue!.body).toBe(`[Open PT-26-001-F01 in Flawtrail](https://flawtrail.test/findings/f1)

- **Severity:** Critical
- **CVSS:** 9.1 (\`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N\`)
- **System:** Customer portal

### Affected

- \`https://portal.example.com/search\`

The full write-up is in Flawtrail.

<!-- flawtrail:f1 -->`);
  });

  it("adds the write-up only when an administrator chose that", async () => {
    const { repository, create } = await start({ findings: [{ ...finding, references: ["https://owasp.org/a", "javascript:alert(1)"] }], settings: { content: "full" } });
    await create();
    const { body } = repository.issues[0]!;
    for (const part of ["## Description\n\nThe parameter `q` goes **straight** into the query.", "## Steps to reproduce\n\n1. Send `' OR 1=1--`", "- <https://owasp.org/a>"]) expect(body).toContain(part);
    expect(body).not.toContain("javascript:");
    expect(body.endsWith("<!-- flawtrail:f1 -->")).toBe(true);
  });

  it("goes to the repository of the finding's system", async () => {
    const server = github();
    for (const name of ["acme/security", "acme/portal", "acme/api"]) server.repository(name);
    const settings = { repositories: "\nportal = https://github.com/acme/portal\nAPI = acme/api.git\nacme/*" };
    const findings = [finding, { ...finding, id: "f2", system: { id: "s2", key: "API", name: "API" } }, { ...finding, id: "f3", system: null }];
    const { create } = await start({ settings, findings }, server);
    expect([await create("f1"), await create("f2"), await create("f3")].map((r) => r!.message)).toEqual(["Created acme/portal#1.", "Created acme/api#1.", "Created acme/security#1."]);
    const { create: without } = await start({ settings: { ...settings, repository: "" }, findings }, server);
    await expect(without("f3")).rejects.toThrow("The settings don't say which repository findings without a system go to. An administrator checks this in Settings → Plugins.");
  });

  it("speaks to GitHub Enterprise Server at its own address only", async () => {
    const server = github({ site: "https://github.nordlys.example" });
    server.repository("acme/security");
    const { p, create } = await start({ settings: { server: "https://github.nordlys.example/acme" } }, server);
    expect(await create()).toMatchObject({ href: "https://github.nordlys.example/acme/security/issues/1" });
    expect(p.seen.requests.every((r) => r.url.startsWith("https://github.nordlys.example/api/v3/repos/acme/security") && r.secrets.join() === "token")).toBe(true);
  });

  it("is GitHub.com, however people write that, and not ghe.com", async () => {
    expect(await (await start({ settings: { server: "https://www.github.com/acme" } })).create()).toMatchObject({ message: "Created acme/security#1." });
    await expect((await start({ settings: { server: "https://acme.ghe.com" } })).create()).rejects.toThrow("can't work with GitHub at acme.ghe.com yet");
  });

  it("never makes a second one", async () => {
    const { p, repository, create } = await start();
    await create();
    expect(await create()).toEqual({ message: "This finding already has the ticket https://github.com/acme/security/issues/1.", href: "https://github.com/acme/security/issues/1" });
    // Someone emptied the field: the same issue comes back.
    p.findings.get("f1")!.ticket = "";
    expect(await create()).toMatchObject({ message: "acme/security#1 was already on GitHub. It is linked now." });
    expect(repository.issues).toHaveLength(1);
  });

  it("makes one when two people press the button at the same moment", async () => {
    const { p, repository, create } = await start();
    const both = await Promise.allSettled([create(), create()]);
    expect(both.some((r) => r.status === "fulfilled")).toBe(true);
    expect(repository.issues).toHaveLength(1);
    expect(p.findings.get("f1")!.ticket).toBe("https://github.com/acme/security/issues/1");
  });

  it("finds the issue again when the answer got lost", async () => {
    const { server, repository, create } = await start();
    server.instead = (r) => {
      if (r.method !== "POST") return;
      server.instead = () => undefined;
      server.fetch(r);
      throw new Error("The connection was closed.");
    };
    await expect(create()).rejects.toThrow("The connection was closed.");
    // Somebody writes about it in the meantime. Only the end of an issue counts.
    server.issue(repository, { body: "Look at\n```\n<!-- flawtrail:f1 -->\n```" });
    expect(await create()).toMatchObject({ message: "acme/security#1 was already on GitHub. It is linked now." });
    expect(repository.issues).toHaveLength(2);
  });

  it("makes a new one when the old one was deleted", async () => {
    const { p, repository, create } = await start();
    await create();
    repository.issues.length = 0;
    // Another issue with the same number isn't it.
    repository.issues.push({ id: 1, number: 1, title: "Something else", body: "", state: "open", reason: null, labels: [], assignees: [], created: 0, updated: 0 });
    expect(await p.panel("issue", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "note", text: expect.stringContaining("doesn't have acme/security#1 any more") }] });
    p.findings.get("f1")!.ticket = "";
    expect(await create()).toMatchObject({ message: "Created acme/security#2." });
  });

  it("makes the issue without an assignee who left, and says so", async () => {
    const { repository, create } = await start({ settings: { assignees: "octocat, gone" } });
    expect(await create()).toMatchObject({ message: "Created acme/security#1. GitHub didn't take octocat as assignee, gone as assignee." });
    expect(repository.issues).toMatchObject([{ assignees: [] }]);
  });

  it("only works with released findings, and for people who may set a ticket", async () => {
    const draft = await start({ findings: [{ ...finding, released: false }] });
    await expect(draft.create()).rejects.toThrow("doesn't exist");
    expect(draft.p.seen.requests).toEqual([]);
    expect(draft.p.manifest).toMatchObject({ permissions: ["read:findings", "write:remediation"], hosts: ["api.github.com", "{server}"] });
  });
});

describe("a public repository", () => {
  const open = () => {
    const server = github();
    server.repository("acme/security", { visibility: "public" });
    return server;
  };

  it("is refused", async () => {
    const { p, server, create } = await start({}, open());
    await expect(create()).rejects.toThrow("acme/security is a public repository, so everybody could read about the finding. An administrator can allow that in Settings → Plugins, or choose a private one.");
    expect(server.writes).toEqual([]);
    expect(p.findings.get("f1")!.ticket).toBe("");
  });

  it("is refused as well when GitHub doesn't clearly say that it is private", async () => {
    const { server, create } = await start();
    server.instead = (r) => (r.url.endsWith("/repos/acme/security") ? { body: { full_name: "acme/security" } } : undefined);
    await expect(create()).rejects.toThrow("is a public repository");
  });

  it("gets the number and a link when that is allowed, and nothing else", async () => {
    const { p, server, repository, create } = await start({ person: null, settings: { public: true, content: "full", labels: "security, severity: {severity}" } }, open());
    await create();
    expect(server.writes[0]!.body).toEqual({ title: "Security finding PT-26-001-F01", body: "Read about it in Flawtrail: [PT-26-001-F01 in Flawtrail](https://flawtrail.test/findings/f1)\n\n<!-- flawtrail:f1 -->", labels: ["security"], assignees: [] });
    await p.event("accepted_risk", { findingId: "f1" });
    expect(repository.comments).toEqual([{ number: 1, body: "There is news in Flawtrail: [PT-26-001-F01 in Flawtrail](https://flawtrail.test/findings/f1)" }]);
    expect(await p.panel("issue", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "facts" }] });
  });

  it("gets no comments when it became public later, and the panel warns", async () => {
    const { p, repository, create } = await quietly();
    await create();
    repository.visibility = "public";
    await p.event("retest_failed", { findingId: "f1" });
    expect(repository.comments).toEqual([]);
    expect(p.seen.logs.join()).toContain("acme/security is public, so nothing was written there.");
    expect((await p.panel("issue", { findingId: "f1" }))!.blocks).toMatchObject([{ type: "facts" }, { type: "note", tone: "danger", text: expect.stringContaining("acme/security is public now") }]);
  });
});

describe("hostile text", () => {
  it("stays words: nobody is mentioned, and no other issue is linked", async () => {
    const nasty = {
      ...finding,
      title: `x\n@everyone ${"long ".repeat(100)}`,
      system: { ...PORTAL, name: "Portal](https://evil.example) @ops #4 <img src=x>" },
      affected: ["` @ops `", "``", ...Array.from({ length: 30 }, (_, i) => `host${i}.example.com`)],
      description: "Ask @octocat, see #12, acme/api#3 and GH-7, &#64;octocat or mail ada@example.com. `@code #1` stays, so does https://example.com/@me#1 and [@me #2](https://example.com/#3).\n\n```js\n@decorator // #5\n```\n\n\\`@octocat\\`",
    };
    const { repository, create } = await start({ findings: [nasty], settings: { content: "full" } });
    await create();
    const { title, body } = repository.issues[0]!;
    expect(title.length).toBeLessThanOrEqual(250);
    expect(title).not.toContain("\n");
    expect(body).toContain("- **System:** Portal\\](https://evil.example) @&#8203;ops #&#8203;4 \\<img src=x\\>");
    expect(body).toContain("- `` ` @ops ` ``\n- ``` `` ```\n");
    expect(body).toContain("- And 12 more in Flawtrail.");
    expect(body).toContain("Ask @&#8203;octocat, see #&#8203;12, acme/api#&#8203;3 and GH-&#8203;7, &amp;#&#8203;64;octocat or mail ada@example.com. `@code #1` stays, so does https://example.com/@me#1 and [@&#8203;me #&#8203;2](https://example.com/#3).");
    expect(body).toContain("```js\n@decorator // #5\n```\n\n\\`@&#8203;octocat\\`");
  });

  it("fits into an issue, with its code block closed", async () => {
    const { repository, create } = await start({ findings: [{ ...finding, description: `1. Run\n\n   \`\`\`\n   ${"code\n\n   ".repeat(9000)}\n   \`\`\``, impact: "Not there" }], settings: { content: "full" } });
    await create();
    const { body } = repository.issues[0]!;
    expect(body.length).toBeLessThan(65_536);
    expect(body).toMatch(/code\n {3}```\n\nThe rest didn't fit\. It is in Flawtrail\.\n\n<!-- flawtrail:f1 -->$/);
  });
});

describe("when GitHub says no", () => {
  it.each([
    ["a token that ran out", { status: 401, body: { message: "Bad credentials" } }, "GitHub doesn't accept the token. It may be wrong or expired. An administrator checks this in Settings → Plugins. GitHub says: Bad credentials"],
    ["a token without the right", { status: 403, headers: { "x-accepted-github-permissions": "issues=write; pull_requests=write" }, body: { message: "Resource not accessible by personal access token" } }, "The token may not do this. It needs “Issues: Read and write”. An administrator checks this in Settings → Plugins."],
    ["a repository it can't see", { status: 404, body: { message: "Not Found" } }, "GitHub can't find this, or the token may not see it."],
    ["a text it doesn't take", { status: 422, body: { message: "Validation Failed", errors: [{ resource: "Issue", code: "custom", field: "body", message: "body is too long" }] } }, "GitHub refused this. GitHub says: Validation Failed body is too long"],
    ["an organisation's sign-in", { status: 403, body: { message: "Resource protected by organization SAML enforcement." } }, "GitHub doesn't let the token do this. GitHub says: Resource protected by organization SAML enforcement."],
    ["trouble of its own", { status: 503, body: "" }, "GitHub answered with status 503."],
    ["something else at the address", { status: 200, body: "<html>Sign in</html>" }, "The server's address answers, but not like GitHub."],
  ])("explains %s", async (_what, answer, message) => {
    const { p, server, create } = await start();
    server.instead = (r) => (r.method === "POST" ? answer : undefined);
    await expect(create()).rejects.toThrow(message);
    server.instead = () => undefined;
    // Nothing is in the way of the next try.
    expect(await create()).toMatchObject({ message: "Created acme/security#1." });
    expect(p.seen.storage.has("f1||lost")).toBe(false);
  });

  it.each([
    [{ archived: true }, "acme/security is archived, so nobody can make issues in it."],
    [{ issuesOn: false }, "Issues are switched off in acme/security."],
  ])("explains a repository that can't take issues: %o", async (o, message) => {
    const server = github();
    server.repository("acme/security", o);
    const { create } = await start({}, server);
    await expect(create()).rejects.toThrow(message);
    expect(server.writes).toEqual([]);
  });

  it.each([
    ["the hour is used up", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.round(Date.now() / 1000) + 1500) }, body: { message: "API rate limit exceeded" } }, /Try again in 2[56] minutes/],
    ["it was too fast", { status: 429, headers: { "retry-after": "90" }, body: {} }, /Try again in 2 minutes/],
    ["it doesn't say how long", { status: 403, body: { message: "You have exceeded a secondary rate limit." } }, /Try again in a minute/],
  ])("leaves GitHub alone for a while when %s", async (_what, answer, message) => {
    const { p, server, create } = await start();
    server.instead = () => answer;
    await expect(create()).rejects.toThrow(message);
    server.instead = () => undefined;
    const asked = p.seen.requests.length;
    await expect(create()).rejects.toThrow(/too many requests from this token/);
    expect(p.seen.requests).toHaveLength(asked);
    p.seen.storage.get("||pause")!.until = 0;
    expect(await create()).toMatchObject({ message: "Created acme/security#1." });
  });

  it("follows a repository that got another name, but never to another server", async () => {
    const { p, server, repository, create } = await start();
    server.rename(repository, "acme/safe");
    expect(await create()).toMatchObject({ message: "Created acme/safe#1.", href: "https://github.com/acme/safe/issues/1" });
    server.instead = () => ({ status: 301, headers: { location: "https://evil.example/repos/acme/security" }, body: {} });
    p.findings.get("f1")!.ticket = "";
    await expect(create()).rejects.toThrow("GitHub answered with status 301.");
    expect(new Set(p.seen.requests.map((r) => new URL(r.url).host))).toEqual(new Set(["api.github.com"]));
  });

  it.each(["acme", "acme/../secret", "PORTAL = ", "= acme/portal", "https://gitlab.com/acme/portal"])("explains a line it can't read: %s", async (line) => {
    const { p, create } = await start({ settings: { repositories: line } });
    await expect(create()).rejects.toThrow(`“${line.trim()}” in the settings isn't a repository. Write it as acme/portal, or as PORTAL = acme/portal for one system.`);
    expect(p.seen.requests).toEqual([]);
  });
});

describe("a released finding", () => {
  it("gets an issue by itself only when that is turned on", async () => {
    const off = await quietly();
    await off.p.event("released_finding", { findingId: "f1" });
    expect(off.repository.issues).toHaveLength(0);
    const on = await quietly({ settings: { onRelease: true } });
    await on.p.event("released_finding", { findingId: "f1" });
    await on.p.event("released_finding", { findingId: "f1" });
    expect(on.repository.issues).toHaveLength(1);
  });

  it("is left alone when its system has no repository", async () => {
    const { p } = await quietly({ settings: { onRelease: true, repository: "", repositories: "API = acme/security" } });
    await p.event("released_finding", { findingId: "f1" });
    expect(p.seen.requests).toEqual([]);
  });

  it("says in the panel why it has none, until it has", async () => {
    const { p, server, create } = await quietly({ settings: { onRelease: true } });
    server.rights.issues = "read";
    await expect(p.event("released_finding", { findingId: "f1" })).rejects.toThrow("“Issues: Read and write”");
    expect(await p.panel("issue", { findingId: "f1" })).toEqual({ blocks: [{ type: "note", tone: "warning", text: "There is no issue yet. The token may not do this. It needs “Issues: Read and write”. An administrator checks this in Settings → Plugins." }], actions: ["createIssue"] });
    server.rights.issues = "write";
    await create();
    expect(p.seen.storage.has("f1||problem")).toBe(false);
  });
});

describe("the panel", () => {
  const panel = ({ p }: Started) => p.panel("issue", { findingId: "f1" });

  it("offers an issue to people who may set a ticket, and says where it goes", async () => {
    expect(await panel(await start())).toEqual({ blocks: [{ type: "text", text: "No issue yet. It would go to acme/security." }], actions: ["createIssue"] });
    expect(await panel(await start({ findings: [{ ...finding, canRemediate: false }] }))).toBeNull();
    expect(await panel(await start({ findings: [{ ...finding, status: "resolved" }] }))).toBeNull();
    expect(await panel(await start({ settings: { repository: "" } }))).toBeNull();
  });

  it("shows the issue as it is now", async () => {
    const s = await start({ settings: { assignees: "octocat" } });
    await s.create();
    const facts = (state: object) => ({ blocks: [{ type: "facts", items: [{ label: "Issue", value: "acme/security#1", href: "https://github.com/acme/security/issues/1" }, { label: "State", ...state }, { label: "Assignee", value: "octocat" }] }], actions: [] });
    expect(await panel(s)).toEqual(facts({ value: "Open", tone: "info" }));
    s.server.close(s.repository.issues[0]!);
    expect(await panel(s)).toEqual(facts({ value: "Closed", tone: "success" }));
    s.server.close(s.repository.issues[0]!, "not_planned");
    expect((await panel(s))!.blocks).toMatchObject([{ items: [{}, { value: "Closed as not planned", tone: "neutral" }, {}] }, { type: "note", text: expect.stringContaining("somebody has to accept the risk here") }]);
  });

  it("follows an issue that somebody typed, in the repositories of the settings", async () => {
    const server = github();
    for (const name of ["acme/security", "acme/api", "acme/portal", "other/thing"]) server.issue(server.repository(name), { number: 7 });
    const typed = async (ticket: string) => {
      const s = await start({ findings: [{ ...finding, ticket }], settings: { repositories: "acme/api\nHR = acme/portal" } }, server);
      return { panel: await panel(s), asked: s.p.seen.requests.length };
    };
    for (const ticket of ["https://github.com/acme/api/issues/7", "https://www.github.com/acme/api/issues/7#issuecomment-1", "acme/API#7"]) expect((await typed(ticket)).panel, ticket).toMatchObject({ blocks: [{ items: [{ value: "acme/api#7" }, { value: "Open" }, {}] }] });
    // Named only for another system, or not at all.
    for (const repository of ["acme/portal", "other/thing"]) expect(await typed(`https://github.com/${repository}/issues/7`), repository).toMatchObject({ asked: 0, panel: { blocks: [{ type: "facts" }, { text: expect.stringContaining(`${repository} isn't one of the repositories in the settings for this system`) }] } });
    for (const ticket of ["SEC-12", "other/thing#7", "https://jira.example.com/browse/SEC-1", "https://github.com/acme/api/pull/7", "https://github.com/acme/api/issues/..%2f..%2f7"]) expect(await typed(ticket), ticket).toEqual({ panel: null, asked: 0 });
  });

  it("shows the link when GitHub can't be reached", async () => {
    const s = await start();
    await s.create();
    s.server.instead = () => ({ status: 502 });
    expect(await panel(s)).toMatchObject({ blocks: [{ type: "facts", items: [{ value: "acme/security#1" }] }, { type: "note", tone: "danger", text: "GitHub answered with status 502." }] });
  });
});

it("the widget counts issues, and leaves out systems without a repository", async () => {
  const elsewhere = { id: "s2", key: "API", name: "Partner API" };
  const s = await start({ settings: { repository: "", repositories: "PORTAL = acme/security" }, findings: [finding, { ...finding, id: "f2", title: "Open redirect" }, { ...finding, id: "f3", title: "Not followed", system: elsewhere }, { ...finding, id: "f4", ticket: "SEC-4" }] });
  await s.create();
  const widget = () => s.p.widget("issues").then((w) => w!.blocks);
  expect(await widget()).toMatchObject([{ items: [{ value: 1 }, { value: 1, label: "Without an issue" }, { value: 0 }] }, { title: "No issue yet", items: [{ text: "Open redirect" }] }]);
  await follow(s);
  s.server.close(s.repository.issues[0]!);
  await follow(s);
  s.p.findings.get("f1")!.status = "open";
  expect(await widget()).toMatchObject([{ items: [{ value: 1 }, { value: 1 }, { value: 1 }] }, { title: "Done in GitHub, but still open here", items: [{ text: finding.title }] }, {}]);
});

describe("Flawtrail to GitHub", () => {
  it.each([
    ["changed_remediation", { from: "open", to: "in_progress" }, "The status in Flawtrail changed from open to in progress."],
    ["requested_retest", {}, "Someone asked for a retest of the fix."],
    ["retest_passed", {}, "The retest shows that the fix works. The finding is resolved."],
    ["retest_failed", {}, "The retest shows that the finding is still open. The fix needs more work."],
    ["accepted_risk", {}, "The risk is accepted until 2026-06-30."],
    ["risk_acceptance_expired", {}, "The time the risk was accepted for is over. The finding is open again."],
    ["marked_false_positive", {}, "The testers marked the finding as a false positive. Nothing has to be fixed."],
  ])("comments on %s, once", async (event, details, text) => {
    const { p, repository, create } = await quietly({ findings: [{ ...finding, riskReason: "The old portal closes soon.", riskUntil: "2026-06-30T00:00:00.000Z" }] });
    await create();
    for (let i = 0; i < 2; i++) await p.event(event, { findingId: "f1", details });
    expect(repository.comments).toEqual([{ number: 1, body: `${text} [PT-26-001-F01 in Flawtrail](https://flawtrail.test/findings/f1)` }]);
  });

  it("reopens a closed issue when there is work left, and only then", async () => {
    const { p, server, repository, create } = await quietly();
    await create();
    const [issue] = repository.issues;
    for (const [event, state] of [["accepted_risk", "closed"], ["retest_passed", "closed"], ["retest_failed", "open"], ["risk_acceptance_expired", "open"]] as const) {
      server.close(issue!);
      p.seen.storage.clear();
      await p.event(event, { findingId: "f1" });
      expect(issue!.state, event).toBe(state);
    }
  });

  it("says nothing about findings without an issue, or when only the ticket changed", async () => {
    const { p } = await quietly({ findings: [finding, { ...finding, id: "f2", ticket: "SEC-1" }] });
    await p.event("retest_failed", { findingId: "f1" });
    await p.event("retest_failed", { findingId: "f2" });
    await p.event("changed_remediation", { findingId: "f2", details: { from: "open", to: "open" } });
    expect(p.seen.requests).toEqual([]);
  });
});

describe("GitHub to Flawtrail", () => {
  it("asks for a retest when the issue is closed, and once", async () => {
    const s = await quietly();
    await s.create();
    await follow(s);
    expect(s.p.seen.retests).toEqual([]);
    s.server.close(s.repository.issues[0]!);
    await follow(s);
    expect(s.p.seen.retests).toEqual([{ id: "f1", note: "acme/security#1 was closed on GitHub." }]);

    // The retest failed, and the issue stays closed: nothing new.
    s.p.findings.get("f1")!.status = "open";
    await follow(s);
    expect(s.p.seen.retests).toHaveLength(1);
    // Reopened by the comment about the failed retest, and closed again.
    await s.p.event("retest_failed", { findingId: "f1" });
    s.server.close(s.repository.issues[0]!);
    await follow(s);
    expect(s.p.seen.retests).toHaveLength(2);
    expect(s.p.seen.updates.every((u) => u.status === undefined)).toBe(true);
  });

  it.each([
    ["it was closed as not planned", "not_planned", {}],
    ["it was closed as a duplicate", "duplicate", {}],
    ["the setting is off", "completed", { retest: false }],
  ])("doesn't when %s", async (_why, reason, settings) => {
    const s = await quietly({ settings });
    await s.create();
    s.server.close(s.repository.issues[0]!, reason);
    await follow(s);
    expect(s.p.seen.retests).toEqual([]);
  });

  it("learns about an issue that somebody typed first, and acts on what comes after", async () => {
    const server = github();
    const repository = server.repository("acme/security");
    const issue = server.issue(repository, { created: Date.now() - 90 * 24 * HOUR, updated: Date.now() - 90 * 24 * HOUR });
    server.close(issue);
    issue.updated -= 80 * 24 * HOUR;
    const s = await quietly({ findings: [{ ...finding, ticket: "https://github.com/acme/security/issues/1" }] }, server);
    await follow(s);
    expect(s.p.seen.retests).toEqual([]);
    Object.assign(issue, { state: "open", updated: Date.now() });
    await follow(s);
    server.close(issue);
    await follow(s);
    expect(s.p.seen.retests).toHaveLength(1);
  });

  it("reads through many changes page by page, also when they are of the same second", async () => {
    const s = await quietly();
    await s.create();
    const now = Date.now();
    s.server.close(s.repository.issues[0]!);
    s.repository.issues[0]!.updated = now - 1000;
    for (let i = 0; i < 350; i++) s.server.issue(s.repository, { updated: now - (i < 250 ? 60_000 : 30_000 - i), pull: i % 2 === 0 });
    await follow(s);
    expect(s.p.seen.retests).toHaveLength(1);
    const asked = () => s.p.seen.requests.filter((r) => r.url.includes("/issues?")).length;
    expect(asked()).toBeGreaterThan(3);
    // The next look starts an hour before this one.
    const before = asked();
    s.repository.issues.forEach((i) => (i.updated -= 2 * HOUR));
    s.p.findings.get("f1")!.status = "open";
    await follow(s);
    expect(asked()).toBe(before + 1);
  });

  it("goes on with the other repositories when one can't be read", async () => {
    const server = github();
    const [a, b] = ["acme/a", "acme/b"].map((name) => server.repository(name));
    const s = await quietly({ findings: [finding, { ...finding, id: "f2", system: { ...PORTAL, key: "B" } }], settings: { repository: "acme/a", repositories: "B = acme/b" } }, server);
    await s.create("f1");
    await s.create("f2");
    server.close(a!.issues[0]!);
    server.close(b!.issues[0]!);
    server.instead = (r) => (r.url.includes("/repos/acme/a/") ? { status: 404 } : undefined);
    await expect(follow(s)).rejects.toThrow("acme/a: GitHub can't find this, or the token may not see it.");
    expect(s.p.seen.retests).toMatchObject([{ id: "f2" }]);
    server.instead = () => undefined;
    await follow(s);
    expect(s.p.seen.retests).toMatchObject([{ id: "f2" }, { id: "f1" }]);
  });
});

describe("the webhook", () => {
  const send = ({ p }: Started, event: string, payload: unknown, secret = "a-long-random-text") => {
    const body = typeof payload === "string" ? payload : JSON.stringify(payload);
    return p.hook("changed", { headers: { "x-github-event": event, "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` }, body });
  };

  it("brings the news at once", async () => {
    const s = await quietly();
    await s.create();
    const { id } = s.repository.issues[0]!;
    // It says what to look at. GitHub itself says what happened.
    expect(await send(s, "issues", { action: "closed", issue: { id } })).toMatchObject({ status: 200 });
    expect(s.p.seen.retests).toEqual([]);
    s.server.close(s.repository.issues[0]!);
    for (let i = 0; i < 2; i++) expect(await send(s, "issues", { action: "closed", issue: { id } })).toMatchObject({ status: 200, body: "Thank you." });
    expect(s.p.seen.retests).toHaveLength(1);
  });

  it("listens only to GitHub, and only to issues it knows", async () => {
    const s = await quietly();
    await s.create();
    const asked = s.p.seen.requests.length;
    expect(await send(s, "issues", {}, "wrong")).toMatchObject({ status: 401 });
    expect(await s.p.hook("changed", { body: "{}" })).toMatchObject({ status: 401 });
    expect(await send(s, "ping", { zen: "Keep it logically awesome." })).toMatchObject({ status: 200, body: "Flawtrail is listening." });
    expect(await send(s, "push", {})).toMatchObject({ status: 200, body: "Flawtrail only needs the event “Issues”." });
    expect(await send(s, "issues", "payload=%7B%7D")).toMatchObject({ status: 400, body: expect.stringContaining("application/json") });
    for (const payload of [{ issue: { id: 5 } }, {}, "null"]) expect(await send(s, "issues", payload)).toMatchObject({ status: 200, body: "No finding has this issue." });
    expect(s.p.seen.requests).toHaveLength(asked);
    const without = await quietly({ secrets: { token: "s3cret" } });
    expect(await send(without, "issues", {})).toMatchObject({ status: 403 });
  });
});

describe("trying the connection", () => {
  const settings = { repositories: "PORTAL = acme/portal\nacme/*" };
  const ready = () => {
    const server = github();
    return { server, security: server.repository("acme/security"), portal: server.repository("acme/portal") };
  };

  it("says that all is well, and makes nothing", async () => {
    const { server, security } = ready();
    const { p } = await start({ settings }, server);
    expect(await p.action("test")).toEqual({ message: "The token can make issues in acme/portal, acme/security." });
    expect(security.issues).toEqual([]);
  });

  it("says what is missing", async () => {
    const { server, security, portal } = ready();
    const { p } = await start({ settings }, server);
    const wrong = async () => p.action("test").then(() => "", (e: Error) => e.message.split("\n")[0]);
    server.rights.issues = "read";
    expect(await wrong()).toBe("acme/portal: The token may not do this. It needs “Issues: Read and write”. An administrator checks this in Settings → Plugins. And 1 more, under Latest runs on the plugin's page.");
    server.rights.issues = "write";
    security.visibility = "public";
    expect(await wrong()).toContain("acme/security is a public repository");
    security.visibility = "internal";
    server.rename(portal, "acme/shop");
    expect(await wrong()).toBe("acme/portal is called acme/shop now. Change it in the settings.");
    server.instead = () => ({ status: 401, body: {} });
    expect(await wrong()).toMatch(/^acme\/portal: GitHub doesn't accept the token\. .+Plugins\.$/);
    const empty = await start({ settings: { repository: "" } }, server);
    await expect(empty.p.action("test")).rejects.toThrow("Fill in a repository first.");
  });
});

describe("agents", () => {
  const SCOUT = { id: "a1", name: "Scout", agent: true };
  const asked = ({ p }: Started) => p.seen.requests.filter((r) => r.method !== "GET");

  it("look up the issue, and only that", async () => {
    const s = await start({ settings: { assignees: "octocat" } });
    await s.create();
    const { p } = await start({ person: SCOUT, findings: [{ ...finding, ticket: "https://github.com/acme/security/issues/1" }] }, s.server);
    const find = () => p.tool("find_issue", { finding: "f1" });
    expect(await find()).toEqual({ issue: "acme/security#1", url: "https://github.com/acme/security/issues/1", state: "Open", assignees: ["octocat"] });
    s.server.close(s.repository.issues[0]!, "not_planned");
    expect(await find()).toMatchObject({ state: "Closed as not planned" });
    expect(p.seen.requests.every((r) => r.method === "GET")).toBe(true);
  });

  it.each([
    ["", null, "This finding has no issue yet."],
    ["SEC-12", "SEC-12", "The ticket SEC-12 isn't an issue in the repositories from the settings, so Flawtrail doesn't follow it."],
    ["https://github.com/other/thing/issues/7", "https://github.com/other/thing/issues/7", "isn't an issue in the repositories from the settings"],
    ["acme/security#7", "acme/security#7", "GitHub doesn't have acme/security#7 any more, or the token may not see it."],
  ])("hear why there is nothing to look at: %s", async (ticket, issue, why) => {
    const { p } = await start({ person: SCOUT, findings: [{ ...finding, ticket }] });
    expect(await p.tool("find_issue", { finding: "f1" })).toEqual({ issue, why: expect.stringContaining(why) });
    await expect(p.tool("comment", { finding: "f1", text: "Hello" })).rejects.toThrow(why);
    expect(p.seen.asked).toEqual([]);
  });

  it("ask for an issue, which a person makes", async () => {
    const s = await start();
    const { p, repository } = s;
    expect(await p.tool("create_issue", { finding: "f1" })).toMatchObject({ state: "waiting", finding: "f1" });
    const text = "The issue goes to acme/security and gets the finding's title, severity, CVSS, targets and a link. Everyone who can read acme/security can read it, and GitHub sends it by e-mail to whoever watches the repository.";
    expect(await p.review("create_issue", { finding: "f1" })).toEqual({ notes: [{ tone: "info", text }] });
    expect(asked(s)).toEqual([]);

    expect(await p.approve("create_issue", { finding: "f1" })).toEqual({ message: "Created acme/security#1.", href: "https://github.com/acme/security/issues/1" });
    // Another one that was asked for meanwhile doesn't make a second issue.
    expect(await p.approve("create_issue", { finding: "f1" })).toMatchObject({ message: "This finding already has the ticket https://github.com/acme/security/issues/1." });
    await expect(p.tool("create_issue", { finding: "f1" })).rejects.toThrow("This finding already has the ticket");
    expect(repository.issues).toHaveLength(1);
  });

  it("have the person warned about who can read it", async () => {
    const { p, repository } = await start({ settings: { content: "full", public: true } });
    const note = async () => (await p.review("create_issue", { finding: "f1" }))!.notes;
    repository.visibility = "internal";
    expect(await note()).toMatchObject([{ tone: "warning", text: expect.stringMatching(/the full write-up, which says how to exploit the hole\. Everybody in your GitHub enterprise can read it/) }]);
    repository.visibility = "public";
    expect(await note()).toEqual([{ tone: "warning", text: "acme/security is public, so everybody can read the issue. It gets only the finding's number and a link, never its title or text." }]);
  });

  it.each([
    ["a public repository", { visibility: "public" as const }, {}, "acme/security is a public repository"],
    ["an archived one", { archived: true }, {}, "acme/security is archived"],
    ["a system without one", {}, { repository: "", repositories: "API = acme/security" }, "The settings don't say which repository findings on Customer portal go to."],
  ])("hear at once that no issue can be made in %s", async (_what, o, settings, message) => {
    const server = github();
    server.repository("acme/security", o);
    const { p } = await start({ person: SCOUT, settings }, server);
    await expect(p.tool("create_issue", { finding: "f1" })).rejects.toThrow(message);
    expect(p.seen.asked).toEqual([]);
  });

  it("ask to comment, and what the person agreed to is written", async () => {
    const s = await start();
    const { p, repository, create } = s;
    await create();
    const before = asked(s).length;
    expect(await p.tool("comment", { finding: "f1", text: "The query is built in `search.ts`." })).toMatchObject({ state: "waiting", input: { text: "The query is built in `search.ts`." } });
    expect(await p.review("comment", { finding: "f1" })).toEqual({ notes: [{ tone: "warning", text: "Everyone who can read acme/security can read it, and GitHub sends it by e-mail to whoever watches the repository." }] });
    expect(asked(s)).toHaveLength(before);

    expect(await p.approve("comment", { finding: "f1", text: "Bind the parameter, @octocat, as in #12.\n\n`@code`" })).toEqual({ message: "Written on acme/security#1", href: "https://github.com/acme/security/issues/1" });
    expect(repository.comments).toEqual([{ number: 1, body: "Bind the parameter, @&#8203;octocat, as in #&#8203;12.\n\n`@code`\n\n[PT-26-001-F01 in Flawtrail](https://flawtrail.test/findings/f1)" }]);
    s.server.close(repository.issues[0]!);
    expect((await p.review("comment", { finding: "f1" }))!.notes).toMatchObject([{ tone: "warning" }, { tone: "info", text: "acme/security#1 is closed. A comment doesn't open it again." }]);
  });

  it("never write in a public repository, also when it became one after they asked", async () => {
    const { p, repository, create } = await start({ settings: { public: true } });
    await create();
    await p.tool("comment", { finding: "f1", text: "Hello" });
    repository.visibility = "public";
    const refused = "acme/security is a public repository, so everybody could read the comment.";
    await expect(p.approve("comment", { finding: "f1", text: "Hello" })).rejects.toThrow(refused);
    await expect(p.tool("comment", { finding: "f1", text: "Hello" })).rejects.toThrow(refused);
    expect(repository.comments).toEqual([]);
  });

  it("get nowhere with a draft, or with words that aren't there or too many", async () => {
    const { p } = await start({ findings: [{ ...finding, released: false }, { ...finding, id: "f2" }] });
    for (const tool of ["find_issue", "create_issue"]) await expect(p.tool(tool, { finding: "f1" })).rejects.toThrow("doesn't exist");
    for (const text of ["", "x".repeat(5001)]) await expect(p.tool("comment", { finding: "f2", text })).rejects.toThrow();
    expect(p.seen.requests).toEqual([]);
  });

  it("ask whoever follows the fix", async () => {
    const { p } = await start();
    expect(p.manifest.tools.map((t) => [t.id, t.level, t.who])).toEqual([["find_issue", "read", "edit"], ["create_issue", "ask", "remediate"], ["comment", "ask", "remediate"]]);
  });
});
