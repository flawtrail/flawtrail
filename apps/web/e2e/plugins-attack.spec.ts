import { readFile } from "node:fs/promises";
import type { APIRequestContext } from "@playwright/test";
import { build } from "@flawtrail/core";
import { db, json, there } from "@flawtrail/db";
import { agentWith, use } from "./agent-helpers";
import { storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";
import { installBundled, remove, run } from "./plugin-helpers";

// MITRE ATT&CK in Flawtrail itself: from a suggestion on a finding to the table
// in the delivered report. What it suggests and counts is tested in plugins/attack/test.

let admin: APIRequestContext;
test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  await remove(admin, "attack");
  await installBundled(admin, "attack");
});
test.afterAll(async () => {
  await remove(admin, "attack");
  await admin.dispose();
});

test("techniques go from a finding to the matrix, the Navigator and the report", async ({ page, browser, playwright, baseURL }) => {
  const owner = await apiAs(playwright, baseURL!, "owner");
  const [system] = (await (await owner.get("/api/workspace")).json()).systems as { id: string }[];
  const { id: engagement } = await (await admin.post("/api/engagements", { data: { title: "Customer portal (e2e)", type: "web_app", systemIds: [system!.id] } })).json();
  try {
    await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "active" } });
    const make = async (title: string, cwe = "") => {
      const { id } = await (await admin.post(`/api/engagements/${engagement}/findings`, { data: { title, systemId: system!.id } })).json();
      if (cwe) expect((await admin.patch(`/api/findings/${id}`, { data: { cwe } })).ok()).toBe(true);
      return id as string;
    };
    const sql = await make("SQL injection in the search", "CWE-89");
    await make("No lockout on the sign-in");

    // Nothing is there until somebody says so.
    await page.goto(`/findings/${sql}`);
    const box = page.frameLocator('iframe[title^="ATT&CK techniques, from"]');
    await expect(box.getByText("No technique yet.", { exact: false })).toBeAttached();
    const suggestion = box.getByRole("listitem").filter({ hasText: "From CWE-89" }).first();
    await expect(suggestion).toContainText("T1190 Exploit Public-Facing Application");
    await suggestion.getByRole("button", { name: "Add T1190 Exploit Public-Facing Application" }).click();
    await expect(box.getByRole("button", { name: "Remove T1190 Exploit Public-Facing Application" })).toBeVisible();

    await box.getByText("Find a technique").click();
    await box.getByLabel("Search").fill("password spray");
    await expect(box.getByRole("status")).toHaveText("1 technique");
    await box.getByLabel("Tactic").selectOption("Discovery");
    await expect(box.getByRole("status")).toContainText("No technique has all of these words.");
    await box.getByLabel("Tactic").selectOption("");
    await box.getByRole("button", { name: "Add T1110.003 Brute Force: Password Spraying" }).click();
    await expect(box.getByText("Added", { exact: true })).toBeVisible();
    await box.getByRole("button", { name: "Remove T1110.003 Brute Force: Password Spraying" }).click();
    await expect(box.getByText("Added", { exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);

    // The engagement: the technique, its finding, and what is left.
    await page.goto(`/engagements/${engagement}/plugins/attack/matrix`);
    const matrix = page.frameLocator('iframe[title^="ATT&CK, from"]');
    await expect(matrix.getByText("1 technique in 1 of 15 tactics, from 1 of 2 findings.", { exact: false })).toBeVisible();
    await expect(matrix.getByRole("button", { name: "No lockout on the sign-in" })).toBeVisible();
    await matrix.getByText("Exploit Public-Facing Application").click();
    await expect(matrix.getByRole("button", { name: "SQL injection in the search" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const downloading = page.waitForEvent("download");
    await matrix.getByRole("button", { name: "Download Navigator layer" }).click();
    const file = await downloading;
    expect(file.suggestedFilename()).toMatch(/ATT.CK layer\.json$/);
    expect(JSON.parse(await readFile(await file.path(), "utf8"))).toMatchObject({ domain: "enterprise-attack", techniques: [{ techniqueID: "T1190", score: 1 }] });
    const exported = await admin.post(`/api/engagements/${engagement}/exports`, { data: { plugin: "attack", exporter: "navigator" } });
    expect(await exported.json()).toMatchObject({ techniques: [{ techniqueID: "T1190" }] });

    // The report, live and as it was delivered.
    const { id: section } = await (await admin.post(`/api/engagements/${engagement}/sections`, { data: { title: "Techniques" } })).json();
    there(await db.ReportSection.where({ id: section }).updateFirst({ content: json(build.doc(build.cmp("attack-matrix"), build.cmp("attack-techniques"))) }));
    const reads = async (query: string) => {
      await page.goto(`/print/${engagement}?${query}`);
      await page.waitForFunction(() => "__FLAWTRAIL_READY" in window);
      const pages = page.locator(".sk-paged");
      await expect(pages.getByRole("row", { name: "Initial Access 1 T1190 Exploit Public-Facing Application" })).toBeVisible();
      const row = pages.getByRole("row", { name: /^T1190 Exploit Public-Facing Application Initial Access/ });
      await expect(row).toContainText("SQL injection in the search");
      const target = await row.getByRole("link").last().getAttribute("href");
      await expect(pages.locator(`[id="${target!.slice(1)}"]`)).toHaveCount(1);
      await expect(pages.getByText("© The MITRE Corporation.", { exact: false }).first()).toBeVisible();
    };
    await reads("drafts=1");
    for (const to of ["in_review", "ready"]) expect((await admin.post(`/api/findings/${sql}/transition`, { data: { to } })).ok()).toBe(true);
    const { version } = await (await admin.post(`/api/engagements/${engagement}/deliver`, { data: { force: true } })).json();

    // The owner reads it, with nothing to press. A later change leaves the delivered version alone.
    const theirs = await browser.newContext({ baseURL, storageState: storageFor("owner"), viewport: page.viewportSize() });
    const other = await theirs.newPage();
    await other.goto(`/findings/${sql}`);
    await expect(other.getByRole("region", { name: "ATT&CK techniques" }).getByRole("link", { name: "T1190 Exploit Public-Facing Application" })).toHaveAttribute("href", "https://attack.mitre.org/techniques/T1190/");
    await expect(other.locator('iframe[title^="ATT&CK"]')).toHaveCount(0);
    expect((await run(owner, "attack", { name: "change", findingId: sql, input: { remove: "T1190" } })).status).not.toBe(200);
    await theirs.close();
    expect((await run(admin, "attack", { name: "change", findingId: sql, input: { remove: "T1190" } })).body.value.chosen).toEqual([]);
    await reads(`v=${version}`);
  } finally {
    // What was delivered can only be closed.
    await admin.delete(`/api/engagements/${engagement}`);
    await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "closed" } });
    await owner.dispose();
  }
});

test("an agent sets techniques on what it submitted, and only there", async ({ playwright, baseURL }) => {
  const agents = await Promise.all((["write", "read"] as const).map((scope) => agentWith(playwright, baseURL!, admin, scope)));
  const [agent, reader] = agents.map((a) => a.api) as [APIRequestContext, APIRequestContext];
  const engagement = (await engagementIds(admin))["PT-26-016"]!;
  const { id: ours } = await (await admin.post(`/api/engagements/${engagement}/findings`, { data: { title: "Written by a person (e2e)" } })).json();
  let submitted = "";
  try {
    const set = async (api: APIRequestContext, finding: string, techniques: string[]) => use(api, "attack_set_techniques", { finding, techniques });
    expect((await use(agent, "attack_search_techniques", { words: "password spraying" })).value).toMatchObject({ techniques: [{ id: "T1110.003", tactics: ["Credential Access"] }] });
    const sent = await use(agent, "submit_finding", { engagementId: engagement, title: "No lockout on the sign-in (e2e)", severity: "medium", description: "The sign-in takes any number of passwords." });
    submitted = (sent.value as { findingId: string }).findingId;
    expect((await set(agent, submitted, ["T1110.003"])).value).toMatchObject({ techniques: [{ id: "T1110.003" }] });
    expect((await use(reader, "attack_read_finding", { finding: submitted })).value).toMatchObject({ techniques: [{ id: "T1110.003" }] });
    expect((await set(reader, submitted, [])).error).toMatch(/is read-only/);
    expect((await set(agent, submitted, ["T0000"])).error).toMatch(/T0000 isn't in the list/);
    expect((await set(agent, ours, ["T1110.003"])).error).toMatch(/only to findings you submitted/);
    expect((await set(agent, submitted, [])).value).toEqual({ techniques: [] });
  } finally {
    for (const id of [ours, submitted]) if (id) await admin.delete(`/api/findings/${id}`);
    for (const a of agents) await admin.delete(`/api/agents/tokens/${a.tokenId}`);
    await Promise.all([agent, reader].map((c) => c.dispose()));
  }
});
