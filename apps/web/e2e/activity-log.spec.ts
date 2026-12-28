import { randomBytes } from "node:crypto";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { db, addAll, and, count, there, json } from "@flawtrail/db";
import { tokenFor, use } from "./agent-helpers";
import { PEOPLE, seedAdmin, storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, test, writeDays } from "./fixtures";
import { apiAs } from "./helpers";

// The activity log of an engagement: written by hand, by agents and from a file,
// and asked when a customer wants to know whether something was them.

const mark = randomBytes(3).toString("hex");
let baseURL: string;
let work: { id: string; code: string };
let findingId: string;
let recon: { id: string; name: string };
let tester: { id: string; name: string };
const contexts: APIRequestContext[] = [];
let person: (who: Parameters<typeof apiAs>[2]) => Promise<APIRequestContext>;
let withToken: (access?: "read" | "write") => Promise<APIRequestContext>;

test.beforeEach(async ({ playwright, baseURL: url }) => {
  seedAdmin(); // loads .env, so the database address is known
  baseURL = url!;
  const keep = (c: APIRequestContext) => (contexts.push(c), c);
  person = async (who) => keep(await apiAs(playwright, baseURL, who));
  const admin = await person("admin");
  recon = (await (await admin.get("/api/agents")).json()).find((a: { name: string }) => a.name === "Recon agent");
  tester = there(await db.User.where({ email: PEOPLE.tester }).select("id", "name").first());
  withToken = async (access = "write") => {
    const { secret } = await (await admin.post(`/api/agents/${recon.id}/tokens`, { data: tokenFor(`log ${mark}`, [work.id], access) })).json();
    return keep(await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${secret}` } }));
  };
  work = await db.Engagement.select("id", "code").create({ code: `LOG-${randomBytes(3).toString("hex")}`, title: `Webshop ${mark}`, type: "web_app", status: "active", label: "internal", members: (e) => e.create([{ userId: tester.id, role: "tester" }, { userId: recon.id, role: "agent" }]) });
  findingId = (await db.Finding.create({ engagementId: work.id, number: 3, title: "Open admin page", severity: "high", state: "draft", source: "manual", createdById: tester.id })).id;
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  await db.ApiToken.where({ name: `log ${mark}` }).deleteAndCount();
  await db.ActivityEvent.where({ engagementId: work.id }).deleteAndCount();
  there(await db.Engagement.where({ id: work.id }).deleteFirst());
});

const ok = async <T>(res: APIResponse, status = 200): Promise<T> => {
  expect(res.status(), await res.text()).toBe(status);
  return (await res.json()) as T;
};
const v1 = () => `/api/v1/engagements/${work.id}/log`;
const web = () => `/api/engagements/${work.id}/log`;
type Listed = { entries: { id: string; tool: string; who: string; own: boolean; endedAt: string | null; outcome: string }[]; next: string | null };
const scan = (change: object = {}) => ({ startedAt: "2026-12-04T13:05:10Z", endedAt: "2026-12-04T13:20:00Z", tool: "nmap", command: "nmap -sV 10.20.3.0/24", source: "203.0.113.40", target: "10.20.3.0/24", ...change });

test.describe("in the journal", () => {
  test.use({ storageState: async ({}, use) => use(storageFor("tester")), timezoneId: "Europe/Oslo" });

  test("log by hand, find it again, and answer whether it was you", async ({ page }) => {
    await page.goto(`/engagements/${work.id}/journal`);
    await page.getByText("Activity log", { exact: true }).click();
    await expect(page.getByText("No entries yet")).toBeVisible();
    await expect(page).toHaveURL(/view=log/);

    await page.getByRole("button", { name: "Add entry" }).click();
    const form = page.getByRole("form", { name: "New entry" });
    await expect(form.getByLabel("Tool")).toBeFocused();
    await form.getByLabel("Tool").fill("curl");
    await form.getByLabel("Target").fill("https://shop.example/admin");
    await form.getByLabel("From address").fill("203.0.113.24");
    const command = form.getByLabel("Command or request");
    await command.fill("curl -u admin:Hunter2-e2e https://shop.example/admin");

    // It says so, and changes nothing until they ask.
    await expect(form.getByText("This may contain a password.")).toBeVisible();
    await expect(command).toHaveValue(/Hunter2-e2e/);
    await form.getByRole("button", { name: "Remove" }).click();
    await expect(command).toHaveValue("curl -u admin:… https://shop.example/admin");
    await form.getByRole("button", { name: "Undo" }).click();
    await expect(command).toHaveValue(/Hunter2-e2e/);
    await form.getByRole("button", { name: "Remove" }).click();
    await form.getByLabel("Outcome").fill("Let in");
    await form.getByRole("button", { name: "Account, tags, output and finding" }).click();
    await form.getByRole("combobox", { name: "Finding" }).click();
    await page.getByRole("option", { name: /F-03/ }).click();
    await form.getByRole("button", { name: "Add entry" }).click();

    const row = page.getByRole("listitem").filter({ hasText: "Let in" });
    await expect(row).toContainText("curl");
    await expect(row).toContainText("https://shop.example/admin");
    await expect(row).toContainText(tester.name);
    await expect(row.getByRole("link", { name: /F-03/ })).toBeVisible();
    expect(JSON.stringify(await db.LogEntry.where({ engagementId: work.id }).all())).not.toContain("Hunter2-e2e");

    // The next one begins where this one was, and only the command is empty.
    await expect(command).toHaveValue("");
    await expect(command).toBeFocused();
    await expect(form.getByLabel("Tool")).toHaveValue("curl");
    await expect(form.getByLabel("Target")).toHaveValue("https://shop.example/admin");
    await command.fill("curl https://shop.example/admin/users");
    await command.press("Control+Enter");
    await expect(page.getByRole("listitem").filter({ hasText: "/admin/users" })).toBeVisible();
    await form.getByRole("button", { name: "Close" }).click();
    await expectNoHorizontalOverflow(page);

    // Changing one keeps the rest of it.
    await row.getByRole("button", { name: "Actions for this entry" }).click();
    await page.getByRole("menuitem", { name: "Set end time to now" }).click();
    await expect(page.getByText("Entry ended", { exact: true }).first()).toBeVisible();
    await row.getByRole("button", { name: "Actions for this entry" }).click();
    await expect(page.getByRole("menuitem", { name: "Edit" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Set end time to now" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await row.getByRole("button", { name: "Actions for this entry" }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const edit = page.getByRole("dialog", { name: "Edit entry" });
    await expect(edit.getByLabel("Command or request")).toHaveValue("curl -u admin:… https://shop.example/admin");
    await edit.getByLabel("Outcome").fill("Let in as an administrator");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("Let in as an administrator");
    await row.getByRole("button", { expanded: false }).first().click();
    await expect(row.getByText(`Changed by ${tester.name}`)).toBeVisible();

    // A secret that got in some other way can be taken out, and is gone from the screen too.
    await db.LogEntry.where({ engagementId: work.id, outcome: "Let in as an administrator" }).updateAndCount({ command: "curl -u admin:Hunter3-e2e https://shop.example/admin" });
    await page.reload();
    await row.getByRole("button", { expanded: false }).first().click();
    await expect(row).toContainText("Hunter3-e2e");
    await row.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText("Secrets removed", { exact: true }).first()).toBeVisible();
    await expect(row).not.toContainText("Hunter3-e2e");

    await page.getByLabel("Search the log").fill("users");
    await expect(row).toHaveCount(0);
    await expect(page).toHaveURL(/q=users/);
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: "/admin/users" })).toBeVisible();
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(row).toBeVisible();
  });

  test("was this us", async ({ page }) => {
    await addAll(db, "LogEntry", [
      { who: tester.name, authorId: tester.id, tool: "nmap", target: "10.20.3.0/24", source: "203.0.113.24", startedAt: new Date("2026-12-04T13:05:00Z"), endedAt: new Date("2026-12-04T13:20:00Z") },
      { who: tester.name, authorId: tester.id, tool: "ffuf", target: "https://shop.example", startedAt: new Date("2026-12-04T13:10:00Z"), endedAt: new Date("2026-12-04T13:12:00Z") },
      { who: recon.name, authorId: recon.id, tool: "nuclei", target: "shop.example", startedAt: new Date("2026-12-05T01:00:00Z") },
    ].map((e) => ({ ...e, engagementId: work.id })));
    await page.goto(`/engagements/${work.id}/journal?view=log`);
    await page.getByRole("button", { name: "Was this us?" }).click();
    const dialog = page.getByRole("dialog", { name: "Was this us?" });
    const ask = async (time: string, zone: string, address = "") => {
      await dialog.getByLabel("Time", { exact: true }).fill(time);
      await dialog.getByLabel("Time zone").fill(zone);
      await dialog.getByLabel("Address (optional)").fill(address);
      await dialog.getByRole("button", { name: "Search the log" }).click();
    };
    await dialog.getByLabel("Day").click();
    const calendar = page.getByRole("dialog", { name: "Day" });
    await writeDays(calendar, "2026-12-04");
    await calendar.getByRole("button", { name: "Apply" }).click();

    await ask("14:10", "Europe/Oslo", "10.20.3.14");
    await expect(dialog.getByRole("heading", { name: "Yes, this looks like us" })).toBeVisible();
    await expect(dialog.getByText("Other entries around that time")).toBeVisible();
    await ask("14:10", "Europe/Oslo");
    await expect(dialog.getByRole("heading", { name: "Our team was active then" })).toBeVisible();
    await ask("14:10", "Europe/Oslo", "10.99.0.1");
    await expect(dialog.getByRole("heading", { name: "Our team was active then, but not on that address" })).toBeVisible();
    // The same clock elsewhere is another moment.
    await ask("14:10", "America/New_York");
    await expect(dialog.getByRole("heading", { name: "No activity logged then" })).toBeVisible();
    await expect(dialog.getByText("ask the team before you rule it out")).toBeVisible();
    await expect(dialog.getByText("14:10 in America/New_York is 20:10 on 4 December for you.")).toBeVisible();
    await expect(dialog.getByText("Last entry before")).toBeVisible();
    await ask("23:30", "America/New_York");
    await expect(dialog.getByRole("heading", { name: "Maybe" })).toBeVisible();
    await ask("14:10", "Nowhere/City");
    await expect(dialog.getByText("Choose a time zone")).toBeVisible();
    // The list finds a city by its name, and only the list closes with Escape.
    const zone = dialog.getByRole("combobox", { name: "Time zone" });
    await zone.fill("Nowhere");
    await expect(zone).toHaveAttribute("aria-expanded", "false");
    await zone.fill("new y");
    await page.getByRole("option", { name: "America/New_York" }).click();
    await expect(zone).toHaveValue("America/New_York");
    await zone.click();
    await expect(page.getByRole("option").first()).toBeVisible();
    await zone.press("Escape");
    await expect(page.getByRole("option")).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("a file comes in once, can be taken back, and goes out safe for a spreadsheet", async ({ page }) => {
    const csv = ["Start Date,End Date,Source IP,Destination,Tool,Command,Operator,Finding,Odd", '2026-12-04 14:05:00,2026-12-04 14:20:00,203.0.113.24,10.20.3.0/24,nmap,"=HYPERLINK(""https://evil.example"")",Mina Dahl,F-03,1', "2026-12-04 15:00:00,,203.0.113.24,shop.example,curl,curl -u admin:Hunter2-csv shop.example,Mina Dahl,,2", "soon,,,,nmap,,,,3"].join("\r\n");
    await page.goto(`/engagements/${work.id}/journal?view=log`);
    const open = async () => {
      await page.getByRole("button", { name: "Import and download" }).click();
      await page.getByRole("menuitem", { name: "Import from CSV" }).click();
    };
    await open();
    const dialog = page.getByRole("dialog", { name: "Import a log" });
    await dialog.locator("input[type=file]").setInputFiles({ name: "log.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await dialog.getByLabel("Time zone").fill("Pacific/Auckland");
    await expect(dialog.getByText("2 entries, 4 December 2026")).toBeVisible();
    await expect(dialog.getByText("Times below are in your time zone, Europe/Oslo.")).toBeVisible();
    await expect(dialog.getByRole("list", { name: "First entries" })).toContainText("02:05");
    await dialog.getByLabel("Time zone").fill("Europe/Oslo");
    await expect(dialog.getByRole("list", { name: "First entries" })).toContainText("14:05");
    await expect(dialog.getByText("Left out: Odd.")).toBeVisible();
    await expect(dialog.getByText("Row 4: “soon” isn't a time.")).toBeVisible();
    await expect(dialog.getByText("1 row looks like it holds a password or a token.")).toBeVisible();
    await dialog.getByText("Remove what looks like passwords and tokens").click();
    await dialog.getByRole("button", { name: "Import 2 entries" }).click();
    await expect(page.getByText("2 entries imported")).toBeVisible();
    const row = page.getByRole("main").getByRole("listitem").filter({ hasText: "10.20.3.0/24" });
    await expect(row).toContainText("Mina Dahl");
    await expect(row.getByRole("link", { name: /F-03/ })).toBeVisible();
    const kept = await db.LogEntry.where({ engagementId: work.id }).orderBy((l) => l.startedAt.asc()).all();
    expect(kept.map((e) => [e.startedAt.toISOString(), e.authorId, e.who])).toEqual([["2026-12-04T13:05:00.000Z", tester.id, "Mina Dahl"], ["2026-12-04T14:00:00.000Z", tester.id, "Mina Dahl"]]);
    expect(JSON.stringify(kept)).not.toContain("Hunter2-csv");

    const me = await person("tester");
    const again = await ok<{ added: number; known: number }>(await me.post(`${web()}/imports`, { data: { text: csv, zone: "Europe/Oslo", clean: true } }));
    expect(again).toMatchObject({ added: 0, known: 2 });

    const file = await me.get(`${web()}/export?q=nmap`);
    expect(file.headers()["content-disposition"]).toContain(`activity-log-${work.code}`);
    const text = await file.text();
    expect(text).toContain(`"'=HYPERLINK(""https://evil.example"")"`);
    expect(text).not.toContain("curl");
    // What went out comes in as it was.
    const other = await db.Engagement.create({ code: `LOG2-${mark}`, title: "Another", type: "web_app", status: "active", label: "internal", members: (e) => e.create({ userId: tester.id, role: "tester" }) });
    try {
      await ok(await me.post(`/api/engagements/${other.id}/log/imports`, { data: { text } }));
      expect(there(await db.LogEntry.first({ engagementId: other.id }))).toMatchObject({ command: '=HYPERLINK("https://evil.example")', startedAt: kept[0]!.startedAt, endedAt: kept[0]!.endedAt, who: "Mina Dahl", findingId: null });
    } finally {
      await db.ActivityEvent.where({ engagementId: other.id }).deleteAndCount();
      there(await db.Engagement.where({ id: other.id }).deleteFirst());
    }

    await open();
    await dialog.getByRole("button", { name: "Undo import" }).click();
    await expect(page.getByText("2 entries removed")).toBeVisible();
    expect(await count(db.LogEntry.where({ engagementId: work.id }))).toBe(0);
  });
});


test.describe("over the API", () => {
  test.skip(({ isMobile }) => isMobile, "no screen in it");

  test("an agent logs what it ran, once, and finishes its own", async () => {
    const agent = await withToken();
    const sent = { entries: [scan({ key: "scan-1", endedAt: undefined, findingId, tags: ["perimeter", "perimeter"] }), scan({ key: "scan-2", tool: "curl", command: "curl -H 'Authorization: Bearer abcdef123' x?sale=50%_off" })] };
    const first = await ok<{ added: number; known: number; ids: string[]; warnings: string[] }>(await agent.post(v1(), { data: sent }), 201);
    expect(first).toMatchObject({ added: 2, known: 0, warnings: [expect.stringContaining("Entry 2 looks like it holds an Authorization header")] });
    const again = await ok<typeof first>(await agent.post(v1(), { data: { entries: [...sent.entries, scan({ key: "scan-3" }), scan({ key: "scan-3" })] } }), 201);
    expect(again).toMatchObject({ added: 1, known: 3 });
    expect(again.ids.slice(0, 2)).toEqual(first.ids);
    expect(again.ids[2]).toBe(again.ids[3]);

    const page1 = await ok<Listed>(await agent.get(`${v1()}?limit=2`));
    const page2 = await ok<Listed>(await agent.get(`${v1()}?limit=2&after=${page1.next}`));
    expect([page1.entries.length, page2.entries.length, page2.next]).toEqual([2, 1, null]);
    expect(new Set([...page1.entries, ...page2.entries].map((e) => e.id))).toEqual(new Set(again.ids));
    expect(page1.entries[0]).toMatchObject({ who: "Recon agent", kind: "agent", own: true });

    // What was going on between two moments, also when it began before.
    const n = async (q: string) => (await ok<Listed>(await agent.get(`${v1()}?${q}`))).entries.length;
    expect(await n("from=2026-12-04T13:10:00Z&to=2026-12-04T13:11:00Z")).toBe(2);
    expect(await n("from=2026-12-04T13:21:00Z")).toBe(0);
    expect(await n("to=2026-12-04T13:00:00Z")).toBe(0);
    expect(await n("q=CURL")).toBe(1);
    // A percent sign and an underscore are what they are, not wildcards.
    expect(await n("q=50%25_o")).toBe(1);
    expect(await n("q=curl%25off")).toBe(0);
    expect(await n("q=nma_")).toBe(0);
    expect(await n("q=perimeter")).toBe(1);

    const done = await ok<{ id: string }>(await agent.patch(`${v1()}/${first.ids[0]}`, { data: { endedAt: "2026-12-04T13:20:00Z", outcome: "Two web servers", tool: "other" } }));
    expect(done.id).toBe(first.ids[0]);
    expect(there(await db.LogEntry.first({ id: first.ids[0]! }))).toMatchObject({ tool: "nmap", outcome: "Two web servers", endedAt: new Date("2026-12-04T13:20:00Z"), tags: ["perimeter"], findingId, authorId: recon.id });
    expect((await agent.patch(`${v1()}/${first.ids[0]}`, { data: { endedAt: "2026-12-04T13:00:00Z" } })).status()).toBe(400);

    // Somebody else's, one that isn't there, and a finding of another engagement.
    const mine = await db.LogEntry.create({ engagementId: work.id, authorId: tester.id, who: tester.name, startedAt: new Date(), tool: "x" });
    expect((await agent.patch(`${v1()}/${mine.id}`, { data: { outcome: "x" } })).status()).toBe(403);
    expect((await agent.patch(`${v1()}/nothing`, { data: { outcome: "x" } })).status()).toBe(404);
    const elsewhere = there(await db.Finding.where((f) => f.engagementId.neq(work.id)).select("id").first());
    expect((await agent.post(v1(), { data: { entries: [scan({ findingId: elsewhere.id })] } })).status()).toBe(400);
    // The finding it led to is often there only afterwards.
    expect((await agent.patch(`${v1()}/${first.ids[1]}`, { data: { findingId: elsewhere.id } })).status()).toBe(400);
    await ok(await agent.patch(`${v1()}/${first.ids[1]}`, { data: { findingId } }));
    expect(there(await db.LogEntry.first({ id: first.ids[1]! }))).toMatchObject({ tool: "curl", findingId });

    // The news of the engagement isn't flooded; the audit log has it.
    const admin = await person("admin");
    const news = await ok<{ items: { action: string }[] }>(await admin.get(`/api/engagements/${work.id}/activity`));
    expect(news.items.filter((e) => /log/.test(e.action))).toEqual([]);
    const audit = await db.ActivityEvent.where((a) => and(a.engagementId.eq(work.id), a.action.in(["logged_activity", "changed_log"]))).orderBy((a) => a.createdAt.asc()).select("action", "actorId", "metadata").all();
    expect(audit.map((a) => a.action)).toEqual(["logged_activity", "logged_activity", "changed_log", "changed_log"]);
    expect(JSON.stringify(audit)).not.toContain("10.20.3");
  });

  test("an agent that submits a finding without having logged anything is reminded", async () => {
    const agent = await withToken();
    const submit = (title: string) => use(agent, "submit_finding", { engagementId: work.id, title, severity: "low", description: "x" });
    expect((await submit("Orders can be counted")).value).toMatchObject({ state: "triage", reminder: expect.stringContaining("log_activity") });
    expect((await use(agent, "log_activity", { engagementId: work.id, entries: [scan()] })).value).toMatchObject({ added: 1 });
    expect((await submit("Orders can be listed")).value).not.toHaveProperty("reminder");
    // What it logged the day before says nothing about today.
    await db.LogEntry.where({ engagementId: work.id }).updateAndCount({ createdAt: new Date(Date.now() - 25 * 3_600_000) });
    expect((await submit("Orders can be changed")).value).toHaveProperty("reminder");
  });

  test("only the team of the engagement gets to it", async () => {
    const entry = await db.LogEntry.create({ engagementId: work.id, authorId: recon.id, who: "Recon agent", startedAt: new Date("2026-12-04T13:05:00Z"), tool: "nmap", target: "10.20.3.14" });
    const at = "2026-12-04T13:05:00Z";
    const paths = [web(), `${web()}/known`, `${web()}/export`, `${web()}/imports`, `${web()}/around?at=${at}`];
    // The owner of a system in it, and a consultant who isn't on it.
    const system = there(await db.System.where((s) => s.owners.some((sy) => sy.user.some({ email: PEOPLE.owner }))).first());
    await db.EngagementSystem.create({ engagementId: work.id, systemId: system.id });
    there(await db.Finding.where({ id: findingId }).updateFirst({ state: "ready", systemId: system.id, releasedAt: new Date(), status: "open" }));
    const owner = await person("owner");
    expect((await owner.get(`/api/findings/${findingId}`)).status()).toBe(200);
    for (const who of [owner, await person("consultant")]) {
      for (const p of paths) expect((await who.get(p)).status(), p).toBe(404);
      expect((await who.post(web(), { data: scan() })).status()).toBe(404);
      expect((await who.post(`${web()}/imports`, { data: { text: "start,tool\n2026-12-04 10:00,x" } })).status()).toBe(404);
      for (const r of [await who.patch(`/api/log/${entry.id}`, { data: scan() }), await who.delete(`/api/log/${entry.id}`)]) expect(r.status()).toBe(404);
    }
    // A tester reads what an agent logged, and only the lead changes it.
    const me = await person("tester");
    for (const p of paths) expect((await me.get(p)).status(), p).toBe(200);
    expect((await me.patch(`/api/log/${entry.id}`, { data: scan() })).status()).toBe(403);
    expect((await me.delete(`/api/log/${entry.id}`)).status()).toBe(403);
    there(await db.EngagementMember.where({ engagementId: work.id, userId: tester.id }).updateFirst({ role: "lead" }));
    await ok(await me.patch(`/api/log/${entry.id}`, { data: scan({ target: "10.20.3.15" }) }));
    expect(there(await db.LogEntry.first({ id: entry.id }))).toMatchObject({ target: "10.20.3.15", who: "Recon agent", authorId: recon.id, editedById: tester.id });

    const reader = await withToken("read");
    expect((await reader.get(v1())).status()).toBe(200);
    expect((await reader.post(v1(), { data: { entries: [scan()] } })).status()).toBe(403);
    expect((await reader.patch(`${v1()}/${entry.id}`, { data: { outcome: "x" } })).status()).toBe(403);

    // Nobody writes in one that is closed, and an agent off the team reaches nothing.
    there(await db.Engagement.where({ id: work.id }).updateFirst({ status: "closed" }));
    const agent = await withToken();
    expect((await agent.post(v1(), { data: { entries: [scan()] } })).status()).toBe(409);
    expect((await me.post(web(), { data: scan() })).status()).toBe(403);
    expect((await me.delete(`/api/log/${entry.id}`)).status()).toBe(403);
    await db.EngagementMember.where({ engagementId: work.id, userId: recon.id }).deleteAndCount();
    expect((await agent.get(v1())).status()).toBe(404);
  });

  test("the report has it only when somebody puts it there, without the commands", async () => {
    await db.LogEntry.create({ engagementId: work.id, authorId: tester.id, who: tester.name, startedAt: new Date("2026-12-04T13:05:00Z"), tool: "nmap", command: "nmap --secret-e2e", target: "10.20.3.14", source: "203.0.113.24", tags: ["recon", "internal-tag-e2e"] });
    const section = await db.ReportSection.create({ engagementId: work.id, title: "Appendix", order: 1, content: { type: "doc", content: [{ type: "paragraph" }] } });
    const me = await person("tester");
    const report = async () => ok<{ data: { activity?: { entries: { who: string; command: string; source: string }[] } } }>(await me.get(`/api/engagements/${work.id}/report`));
    expect((await report()).data.activity).toBeUndefined();
    const put = (props: object) => db.ReportSection.where({ id: section.id }).updateFirst({ content: json({ type: "doc", content: [{ type: "componentBlock", attrs: { name: "activity-log", props } }] }) }).then(there);
    await put({ showSource: false });
    const shown = await report();
    expect(shown.data.activity?.entries).toMatchObject([{ who: tester.name, command: "", source: "" }]);
    expect(JSON.stringify(shown)).not.toMatch(/secret-e2e|internal-tag-e2e/);
    await put({ tag: "web" });
    expect((await report()).data.activity).toEqual({ entries: [], more: 0 });
    await put({ tag: "recon", showCommands: true });
    expect((await report()).data.activity?.entries[0]).toMatchObject({ command: "nmap --secret-e2e", source: "203.0.113.24", tags: ["recon"] });
  });
});
