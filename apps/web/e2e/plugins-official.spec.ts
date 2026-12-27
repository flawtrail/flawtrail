import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { APIRequestContext } from "@playwright/test";
import * as ad from "../../../plugins/bloodhound/test/build";
import { github, serve } from "../../../plugins/shared/test/github";
import { zipOf } from "../test/tool-files";
import { storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";
import { installBundled, remove, run } from "./plugin-helpers";

// The plugins that come with Flawtrail, in Flawtrail itself. What each of them does
// in detail is tested in plugins/*/test; here it is about the whole way:
// installing, the settings, and what people see. Nothing goes to the internet.

const fixture = (name: string) => readFileSync(new URL(`../../../plugins/scanners/test/fixtures/${name}`, import.meta.url));

let admin: APIRequestContext;
let engagement: string;
test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  engagement = (await engagementIds(admin))["PT-26-014"]!;
});
test.afterAll(() => admin.dispose());

const ids = ["azure-devops", "bloodhound", "bugcrowd", "cve-lookup", "example", "github", "github-issues", "hackerone", "jira", "markdown-export", "planner", "scanners", "servicenow", "slack", "teams", "toolbox"];

test("every official plugin can be looked at and installed", async () => {
  const { available } = await (await admin.get("/api/plugins")).json();
  expect(available.map((a: { id: string }) => a.id)).toEqual(expect.arrayContaining(ids));
  for (const id of ids) {
    await remove(admin, id);
    await installBundled(admin, id);
    await remove(admin, id);
  }
});

test("scan files from the scanners plugin land in triage, once", async () => {
  await remove(admin, "scanners");
  await installBundled(admin, "scanners");
  const made: string[] = [];
  try {
    for (const [name, tag] of [["nmap.xml", "nmap"], ["testssl.json", "testssl"], ["openvas.xml", "openvas"], ["qualys.csv", "qualys"], ["nexpose.xml", "nexpose"], ["acunetix.xml", "acunetix"], ["netsparker.xml", "invicti"], ["nikto.json", "nikto"], ["prowler.ocsf.json", "prowler"], ["scoutsuite_results_aws-123456789012.js", "scoutsuite"], ["pingcastle.xml", "pingcastle"]] as const) {
      const send = async () => {
        const r = await admin.post(`/api/engagements/${engagement}/imports`, { multipart: { file: { name, mimeType: "application/octet-stream", buffer: fixture(name) } } });
        expect(r.ok(), await r.text()).toBe(true);
        return r.json();
      };
      const before = new Set((await findings()).map((f) => f.id));
      const first = await send();
      const fresh = (await findings()).filter((f) => !before.has(f.id));
      made.push(...fresh.map((f) => f.id));
      expect(first.created, name).toBeGreaterThan(0);
      expect(fresh).toHaveLength(first.created);
      const one = await (await admin.get(`/api/findings/${fresh[0]!.id}`)).json();
      expect(JSON.stringify(one.tags ?? one.finding?.tags), name).toContain(tag);
      expect((await send()).created, `${name} again`).toBe(0);
    }
  } finally {
    for (const id of made) await admin.delete(`/api/findings/${id}`);
    await remove(admin, "scanners");
  }

  async function findings(): Promise<{ id: string }[]> {
    return (await (await admin.get(`/api/findings?engagement=${engagement}&take=1000`)).json()).items;
  }
});

test("a ZIP from a BloodHound collector becomes findings in triage and a proposed attack path", async ({ page }) => {
  await remove(admin, "bloodhound");
  await installBundled(admin, "bloodhound");
  // Everyone → helpdesk → a service account → a server where an administrator is signed in.
  const files = ad.collection(
    ad.world((w) => {
      ad.find(w.groups, "HELPDESK").Aces.push(ad.ace(ad.sid(513), "AddMember"));
      ad.find(w.users, "SVC-BACKUP").Aces.push(ad.ace(ad.sid(1151), "ForceChangePassword"));
      Object.assign(ad.find(w.computers, "FILES01"), { LocalGroups: [ad.localGroup(ad.sid(1202), 544, [ad.sid(512), ad.sid(1104)])], Sessions: ad.sessions(ad.sid(1101)) });
    }),
  );
  const { id } = await (await admin.post("/api/engagements", { data: { title: "Internal network (e2e)", type: "internal_network", systemIds: [] } })).json();
  const send = async (data: Buffer, name: string) => {
    const r = await admin.post(`/api/engagements/${id}/imports`, { multipart: { file: { name, mimeType: "application/octet-stream", buffer: data } } });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const paths = async () => (await (await admin.get(`/api/engagements/${id}/attack-paths`)).json()).items as { inReport: boolean; source: string; steps: { title: string; finding: unknown }[] }[];
  try {
    const first = await send(zipOf(files), "20260601120000_BloodHound.zip");
    expect(first.created).toBeGreaterThan(2);
    expect(first.attackPaths).toBe(1);
    const [path] = await paths();
    // It waits for somebody to read it, and points at the findings of the same import.
    expect(path).toMatchObject({ inReport: false, source: "BloodHound" });
    expect(path!.steps.filter((s) => s.finding).length).toBeGreaterThan(2);
    const again = await send(zipOf(files), "20260601120000_BloodHound.zip");
    expect([again.created, again.attackPaths, (await paths()).length]).toEqual([0, 0, 1]);
    // One of its files by itself says the same.
    expect((await send(Buffer.from(files["20260601120000_groups.json"]!), "groups.json")).created).toBe(0);

    await page.goto(`/engagements/${id}/paths`);
    await expect(page.getByRole("heading", { name: /^From DOMAIN USERS to DOMAIN ADMINS/ })).toBeVisible();
    await expect(page.getByText("HELPDESK can reset the password of SVC-BACKUP")).toBeVisible();
    await page.goto(`/engagements/${id}/triage`);
    await expect(page.getByText("Everyone in the domain can change or take over objects").first()).toBeVisible();
  } finally {
    await admin.delete(`/api/engagements/${id}`);
    await remove(admin, "bloodhound");
  }
});

test("the toolbox names a hash, decodes in steps and reads a token", async ({ page }) => {
  await remove(admin, "toolbox");
  await installBundled(admin, "toolbox");
  try {
    await page.goto("/plugins/toolbox/toolbox");
    const box = page.frameLocator("iframe");
    await box.getByLabel("Hashes, one on each line").fill("admin:500:aad3b435b51404eeaad3b435b51404ee:8846f7eaee8fb117ad06bdd830b7586c:::");
    await expect(box.getByRole("cell", { name: "NTLM" })).toBeVisible();
    await expect(box.getByRole("button", { name: "Copy the result" })).toBeVisible();

    await box.getByRole("tab", { name: "Decoder" }).click();
    await box.getByLabel("Text", { exact: true }).fill("JTdCJTIyYWRtaW4lMjIlM0F0cnVlJTdE");
    await box.getByRole("button", { name: "Guess the steps" }).click();
    await expect(box.getByText("All 3 steps work.")).toBeVisible();
    await expect(box.locator("pre").last()).toHaveText('{\n  "admin": true\n}');

    await box.getByRole("tab", { name: "JWT" }).click();
    // Signed with HS256 and "secret". It has no expiry.
    await box.getByRole("textbox", { name: "JWT" }).fill("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZGEifQ.Sl2SLd0LojSQ-rhW2V5n4GC4rb0qp17dPUjkNSSZpKc");
    await expect(box.getByText("It never expires (no exp).", { exact: false })).toBeVisible();
    await box.getByLabel("Secret", { exact: true }).fill("secret");
    await expect(box.getByText("This is the secret.", { exact: false })).toBeVisible();
  } finally {
    await remove(admin, "toolbox");
  }
});

test("a Jira ticket is made from a finding, shown beside it and not made twice", async ({ page }) => {
  test.skip(!process.env.PLUGIN_ALLOWED_HOSTS?.includes("localhost:3066"), "The server has to be allowed to reach localhost:3066 (PLUGIN_ALLOWED_HOSTS).");
  const jira = await fakeJira();
  await remove(admin, "jira");
  await installBundled(admin, "jira");
  const { items } = await (await admin.get("/api/findings?status=open&released=1")).json();
  const finding = items.find((f: { ticket: string; status: string }) => !f.ticket && f.status === "open");
  try {
    // Asks for its settings first, and says which.
    await page.goto("/settings/plugins/jira");
    await page.getByLabel("Site address").fill("http://localhost:3066");
    await page.getByLabel("Token").fill("a-jira-token");
    await page.getByLabel("Project key").fill("SEC");
    await page.getByRole("combobox", { name: "Kind of Jira" }).click();
    await page.getByRole("option", { name: /Data Center/ }).click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await admin.patch("/api/plugins/jira", { data: { enabled: true } });

    await page.goto(`/findings/${finding.id}`);
    await page.getByRole("button", { name: "More actions" }).last().click();
    await page.getByRole("menuitem", { name: "Create Jira ticket" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Create Jira ticket" }).click();
    await expect(page.getByText("Created SEC-1")).toBeVisible();
    const panel = page.getByRole("region", { name: "Jira" });
    await expect(panel.getByRole("link", { name: "SEC-1" })).toHaveAttribute("href", "http://localhost:3066/browse/SEC-1");
    await expect(panel.getByText("To do")).toBeVisible();

    const again = await admin.post("/api/plugins/jira/run", { data: { kind: "action", name: "createTicket", findingId: finding.id } });
    expect(JSON.stringify(await again.json())).toContain("already has the ticket SEC-1");
    expect(jira.created).toHaveLength(1);
    expect(jira.created[0]!.summary).toContain(finding.title);
    expect(jira.tokens).toEqual(new Set(["Bearer a-jira-token"]));
  } finally {
    await admin.post(`/api/findings/${finding.id}/remediation`, { data: { ticket: "" } });
    await remove(admin, "jira");
    await new Promise((r) => jira.server.close(r));
  }
});

/** Just enough of Jira Data Center for one ticket. */
async function fakeJira(): Promise<{ server: Server; created: { summary: string }[]; tokens: Set<string | undefined> }> {
  const created: { summary: string }[] = [];
  const tokens = new Set<string | undefined>();
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += part;
    tokens.add(req.headers.authorization);
    const issue = { id: "10001", key: "SEC-1", fields: { status: { name: "To do", statusCategory: { key: "new" } }, resolution: null, assignee: null } };
    const path = req.url!.replace(/^\/rest\/api\/2/, "").split("?")[0];
    const answer = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (path === "/issue") {
      created.push(JSON.parse(text).fields);
      answer(201, { id: issue.id, key: issue.key });
    } else if (path === "/search") answer(200, { issues: created.length ? [issue] : [] });
    else if (path?.endsWith("/comment")) answer(201, { id: "1" });
    else answer(200, issue);
  });
  await new Promise<void>((r) => server.listen(3066, r));
  return { server, created, tokens };
}

const GITHUB = "http://localhost:3066";
const noGitHub = () => test.skip(!process.env.PLUGIN_ALLOWED_HOSTS?.includes("localhost:3066"), "The server has to be allowed to reach localhost:3066 (PLUGIN_ALLOWED_HOSTS).");

/** A finding that was just delivered to the owner of a system. */
async function delivered(owner: APIRequestContext, title: string) {
  const post = async (url: string, data: object) => {
    const r = await admin.post(url, { data });
    expect(r.ok(), `${url}: ${await r.text()}`).toBe(true);
    return r.json();
  };
  const [system] = (await (await owner.get("/api/workspace")).json()).systems as { id: string; key: string }[];
  const { id: engagement } = await post("/api/engagements", { title: `${title} (e2e)`, type: "web_app", systemIds: [system!.id] });
  const { id } = await post(`/api/engagements/${engagement}/findings`, { title, severity: "high", systemId: system!.id });
  for (const to of ["in_review", "ready"]) await post(`/api/findings/${id}/transition`, { to });
  await post(`/api/engagements/${engagement}/status`, { status: "active" });
  await post(`/api/engagements/${engagement}/deliver`, { force: true });
  return {
    id: id as string,
    system: system!.key,
    status: async () => (await (await admin.get(`/api/findings/${id}`)).json()).status as string,
    // What was delivered can only be closed.
    close: () => admin.post(`/api/engagements/${engagement}/status`, { data: { status: "closed" } }),
  };
}

test("a GitHub issue is made from a finding, never in public, and closing it asks for a retest", async ({ page, playwright, baseURL }) => {
  noGitHub();
  const hub = github({ site: GITHUB });
  const repository = hub.repository("acme/portal", { visibility: "public" });
  const running = await serve(hub);
  const owner = await apiAs(playwright, baseURL!, "owner");
  const finding = await delivered(owner, "Orders of other customers are readable");
  await remove(admin, "github-issues");
  await installBundled(admin, "github-issues");
  try {
    await page.goto("/settings/plugins/github-issues");
    await page.getByLabel("Address of your own server").fill(GITHUB);
    await page.getByLabel("Token (required)").fill("a-token");
    await page.getByLabel("Repository", { exact: true }).fill("acme/portal");
    await page.getByLabel("Webhook secret").fill("a-long-random-text");
    await expectNoHorizontalOverflow(page);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await admin.patch("/api/plugins/github-issues", { data: { enabled: true } });

    // The whole world could read it there.
    const refused = await run(admin, "github-issues", { kind: "action", name: "createIssue", findingId: finding.id });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).toContain("public");
    expect(hub.writes).toEqual([]);

    repository.visibility = "private";
    await page.goto(`/findings/${finding.id}`);
    const panel = page.getByRole("region", { name: "GitHub issue" });
    await panel.getByRole("button", { name: "Create GitHub issue" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Create GitHub issue" }).click();
    await expect(panel.getByRole("link", { name: "acme/portal#1" })).toHaveAttribute("href", `${GITHUB}/acme/portal/issues/1`);
    await expect(panel.getByText("Open", { exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(repository.issues).toHaveLength(1);
    expect(repository.issues[0]!.title).toContain("Orders of other customers are readable");
    expect([...running.tokens]).toEqual(["Bearer a-token"]);

    // Closed on GitHub, which says so at once. Only a tester closes the finding.
    hub.close(repository.issues[0]!);
    const { hooks } = await (await admin.get("/api/plugins/github-issues")).json();
    const body = JSON.stringify({ action: "closed", issue: { id: repository.issues[0]!.id, number: 1 }, repository: { full_name: "acme/portal" } });
    const call = (secret: string) => admin.post(new URL(hooks[0].address).pathname, { data: body, headers: { "content-type": "application/json", "x-github-event": "issues", "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` } });
    expect((await call("another secret")).status()).toBe(401);
    expect(await finding.status()).toBe("open");
    expect((await call("a-long-random-text")).status()).toBe(200);
    expect(await finding.status()).toBe("ready_for_retest");
  } finally {
    await remove(admin, "github-issues");
    await finding.close();
    await owner.dispose();
    await running.close();
  }
});

test("a finding shows its code to the team and its links to the owner, and a merged fix asks for a retest", async ({ page, browser, playwright, baseURL }) => {
  noGitHub();
  const hub = github({ site: GITHUB });
  const repository = hub.repository("acme/portal");
  const sha = "3f2a91c0b7d4e8f6a1c25b9d0e7f3a4b6c8d9e01";
  hub.commit(repository, sha, { "src/orders.ts": "import { db } from './db';\n\nexport const order = (id: string) =>\n  db.query(`SELECT * FROM orders WHERE id = ${id}`);\n" }, ["heads/main"]);
  const fix = hub.pull(repository, { number: 7, title: "Only show people their own orders" });
  const running = await serve(hub);
  const owner = await apiAs(playwright, baseURL!, "owner");
  const finding = await delivered(owner, "Any order can be read by its number");
  await remove(admin, "github");
  await installBundled(admin, "github");
  try {
    await admin.patch("/api/plugins/github", { data: { settings: { server: GITHUB, repositories: `${finding.system} = acme/portal` }, secrets: { token: "a-token" } } });
    await admin.patch("/api/plugins/github", { data: { enabled: true } });
    await page.goto(`/findings/${finding.id}`);
    const box = page.frameLocator('iframe[title^="GitHub, from"]');
    const address = box.getByLabel("Link code or a pull request");
    const code = box.getByText("db.query(`SELECT * FROM orders");
    // As tall as what is in it before anybody scrolls to it: otherwise it grows under the pointer.
    await expect(address).toBeAttached();
    await expect.poll(async () => (await page.locator('iframe[title^="GitHub, from"]').boundingBox())!.height).toBeGreaterThan(100);
    await address.fill(`${GITHUB}/acme/portal/blob/main/src/orders.ts#L3-L4`);
    await box.getByRole("button", { name: "Link", exact: true }).click();
    await expect(box.getByRole("button", { name: "src/orders.ts:3-4", exact: true })).toBeVisible();
    // It stays on the commit, also when the branch moves on.
    hub.commit(repository, "b".repeat(40), {}, ["heads/main"]);
    await page.reload();
    await expect(code).toBeVisible();
    await address.fill(`${GITHUB}/acme/portal/pull/7`);
    await address.press("Enter");
    await expect(box.getByRole("button", { name: "Only show people their own orders", exact: true })).toBeVisible();
    await address.fill(`${GITHUB}/acme/secret/pull/1`);
    await address.press("Enter");
    await expect(box.getByRole("alert")).toContainText("acme/secret");
    await expectNoHorizontalOverflow(page);

    hub.merge(fix);
    const theirs = await browser.newContext({ baseURL, storageState: storageFor("owner"), viewport: page.viewportSize() });
    try {
      const other = await theirs.newPage();
      await other.goto(`/findings/${finding.id}`);
      const box = other.frameLocator('iframe[title^="GitHub, from"]');
      await expect(box.getByRole("button", { name: "src/orders.ts:3-4", exact: true })).toBeVisible();
      await expect(box.getByText("Merged", { exact: true })).toBeVisible();
      await expect(box.getByRole("button", { name: "Show code" })).toHaveCount(0);
      const { value } = (await run(owner, "github", { name: "links", findingId: finding.id })).body;
      expect((await run(owner, "github", { name: "code", findingId: finding.id, input: { key: value.links[0].key } })).status).toBe(422);

      const panel = other.getByRole("region", { name: "Merged on GitHub" });
      await panel.getByRole("button", { name: "Ask for a retest" }).click();
      await other.getByRole("dialog").getByRole("button", { name: "Ask for a retest" }).click();
      await expect(panel).toHaveCount(0);
      expect(await finding.status()).toBe("ready_for_retest");
    } finally {
      await theirs.close();
    }
  } finally {
    await remove(admin, "github");
    await finding.close();
    await owner.dispose();
    await running.close();
  }
});

test("the planner shows who tests what, warns about double bookings, and keeps to what somebody may open", async ({ page, playwright, baseURL, isMobile }) => {
  await remove(admin, "planner");
  await installBundled(admin, "planner");
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const made: { id: string; code: string; title: string }[] = [];
  const consultant = await apiAs(playwright, baseURL!, "consultant");
  try {
    for (const [title, from, to] of [["Booked first", 3, 9], ["Booked second", 8, 14]] as const) {
      const r = await admin.post("/api/engagements", { data: { title: `${title} (e2e)`, type: "web_app", systemIds: [], startDate: day(from), endDate: day(to) } });
      expect(r.ok(), await r.text()).toBe(true);
      made.push(await r.json());
    }
    await page.goto("/plugins/planner/planning");
    const box = page.frameLocator("iframe");
    // Whoever makes an engagement leads it, until somebody else is chosen.
    // A time line where there is room for one, and a list on a phone.
    const rowOf = (name: string | RegExp) => (isMobile ? box.locator("section").filter({ has: box.getByRole("heading", { name, exact: true }) }) : box.getByRole("row").filter({ has: box.getByRole("rowheader", { name, exact: true }) }));
    // On a phone the warnings are counted, and one tap away.
    const mine = rowOf(isMobile ? "Admin" : "Admin, Admin");
    if (isMobile) await mine.getByText(/^\d+ warnings?$/).click();
    await expect(mine.getByText(/^Booked twice .*: /)).toBeVisible();
    await box.getByRole("button", { name: isMobile ? /^Needs attention: / : /booked twice$/ }).click();
    await expect(box.getByRole("list", { name: /booked twice$/ }).getByRole("button", { name: /^PT-.* Booked second \(e2e\)$/ })).toBeVisible();

    // The choice is there again the next time.
    const first = rowOf(/Booked first \(e2e\)/);
    await box.getByRole("button", { name: "Engagements", exact: true }).click();
    await expect(first).toBeVisible();
    await page.reload();
    await expect(first).toBeVisible();

    await first.locator("button.bar, button.entry").first().click();
    await expect(page).toHaveURL(new RegExp(`/engagements/${made[0]!.id}`));

    // Somebody who isn't on them doesn't learn that they exist, or who else works here.
    const theirs = await run(consultant, "planner", { name: "plan", input: { from: day(-60), to: day(60) } });
    expect(theirs.status).toBe(200);
    expect(JSON.stringify(theirs.body)).not.toContain("(e2e)");
    expect(theirs.body.value.testers).toHaveLength(1);
  } finally {
    for (const e of made) await admin.delete(`/api/engagements/${e.id}`);
    await consultant.dispose();
    await remove(admin, "planner");
  }
});

test("whoever plans assigns a tester and sets the dates from the planner, and nobody else can", async ({ page, browser, isMobile }) => {
  await remove(admin, "planner");
  await installBundled(admin, "planner");
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const made: string[] = [];
  const make = async (title: string, from?: string, to?: string) => {
    const r = await admin.post("/api/engagements", { data: { title, type: "web_app", systemIds: [], startDate: from, endDate: to } });
    expect(r.ok(), await r.text()).toBe(true);
    const e = (await r.json()) as { id: string; code: string };
    made.push(e.id);
    return e;
  };
  const read = async (id: string) => (await admin.get(`/api/engagements/${id}`)).json();
  try {
    const dated = await make("Needs a tester (e2e)", day(3), day(9));
    const undated = await make("Needs dates (e2e)");
    await page.goto("/plugins/planner/planning");
    const box = page.frameLocator("iframe");
    const jonas = isMobile ? box.locator("section").filter({ has: box.getByRole("heading", { name: "Jonas Berg" }) }) : box.getByRole("row").filter({ has: box.getByRole("rowheader", { name: "Jonas Berg, Pentester" }) });
    const dialog = page.getByRole("dialog", { name: /^Assign/ });

    // From a person: which engagement?
    await jonas.getByRole("button", { name: /^Assign Jonas Berg/ }).click();
    await expect(dialog).toContainText("Assign Jonas Berg");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await dialog.getByRole("combobox", { name: "Engagement" }).click();
    await page.getByRole("option", { name: /Needs a tester \(e2e\)/ }).click();
    await expect(dialog.getByRole("combobox", { name: "Role of Jonas Berg" })).toContainText("Tester");
    // The others are there by role, and whoever is free says so.
    await dialog.getByRole("combobox", { name: "Add a person to the team" }).click();
    await expect(page.getByRole("group", { name: "Pentester" }).getByRole("option").first()).toBeVisible();
    await expect(page.getByRole("option", { name: "Maria Haugen" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    // It is on the plan at once.
    await expect(jonas.getByRole("button", { name: new RegExp(`^${dated.code}`) })).toBeVisible();
    expect((await read(dated.id)).team.map((m: { name: string; role: string }) => `${m.name}:${m.role}`)).toContain("Jonas Berg:tester");

    // Now that Jonas is on it, the calendar shows those days in red when they are assigned elsewhere: only theirs, with the reason.
    const calendar = page.getByRole("dialog", { name: "Testing window" });
    const dayOf = (n: number) => calendar.getByRole("button", { name: new RegExp(`^${new Date(day(n)).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`) });
    await jonas.getByRole("button", { name: /^Assign Jonas Berg/ }).click();
    await dialog.getByRole("combobox", { name: "Engagement" }).click();
    await page.getByRole("option", { name: /Needs dates \(e2e\)/ }).click();
    await dialog.getByRole("button", { name: /Testing window/ }).click();
    await calendar.getByLabel("Start date").fill(day(4));
    await expect(dayOf(4)).toHaveAccessibleName(new RegExp(`Jonas Berg is on ${dated.code}`));
    await expect(calendar.getByRole("listitem").filter({ hasText: `Jonas Berg is on ${dated.code}` })).toBeVisible();
    await expect(calendar.getByText(/^Admin is on/)).toHaveCount(0);
    await calendar.getByRole("button", { name: "Cancel" }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    // From an engagement without dates, which the time line can't show. Here the whole team counts.
    await box.getByRole("button", { name: isMobile ? /^Needs attention: / : /without dates$/ }).click();
    await box.getByRole("button", { name: `Set dates: ${undated.code} Needs dates (e2e)` }).click();
    await expect(dialog).toContainText(`${undated.code} Needs dates (e2e)`);
    await dialog.getByRole("button", { name: /Testing window/ }).click();
    await calendar.getByLabel("Start date").fill(day(4));
    await calendar.getByLabel("End date").fill(day(6));
    await expect(dayOf(5)).toHaveAccessibleName(new RegExp(`Admin is on ${dated.code}`));
    await calendar.getByRole("button", { name: "Apply" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    const after = await read(undated.id);
    expect([after.startDate, after.endDate].map((d: string) => d.slice(0, 10))).toEqual([day(4), day(6)]);

    // A pentester who leads neither sees the plan, without a button to change these.
    const context = await browser.newContext({ storageState: storageFor("tester") });
    const theirs = await context.newPage();
    await theirs.goto("/plugins/planner/planning");
    const frame = theirs.frameLocator("iframe");
    await frame.getByRole("button", { name: "Engagements", exact: true }).click();
    await expect(frame.getByText("Needs a tester (e2e)").first()).toBeVisible();
    await expect(frame.getByRole("button", { name: /^Assign( testers to)? Needs a tester/ })).toHaveCount(0);
    await context.close();
  } finally {
    for (const id of made) await admin.delete(`/api/engagements/${id}`);
    await remove(admin, "planner");
  }
});
