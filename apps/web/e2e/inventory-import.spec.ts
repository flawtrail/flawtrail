import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { APIRequestContext, Page } from "@playwright/test";
import { closeDb, contains, count, db, json } from "@flawtrail/db";
import { IMPORT_JOB, deleteInventoryOf, runImportJob } from "@flawtrail/db/inventory";
import { expectUsable } from "./accessible";
import { PEOPLE, seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// Files into the asset inventory, as somebody does it on the page: nothing is written before they have seen what a file
// would do. What each format says is in packages/core/test/inventory-formats.test.ts, and what the worker does with a
// large one in apps/worker/test/inventory-import.test.ts.

const mark = randomBytes(4).toString("hex");
let admin: APIRequestContext;
let aster: string;
let orbit: string;

test.beforeEach(async ({ playwright, baseURL }) => {
  seedAdmin(); // loads .env, so the database address is known
  admin = await apiAs(playwright, baseURL!, "admin");
  const make = async (name: string, key: string) => (await db.Customer.create({ name: `${name} ${mark}`, key: `${key}${mark}`.toUpperCase() })).id;
  aster = await make("Aster AS", "I");
  orbit = await make("Orbit AS", "J");
});
test.afterEach(async () => {
  await admin.dispose();
  for (const { id } of await db.Customer.where((c) => contains(c.name, mark)).select("id").all())
    await db.transaction(async (tx) => {
      await deleteInventoryOf(tx, id);
      await tx.Engagement.where({ customerId: id }).deleteAndCount();
      await tx.Customer.where({ id }).deleteFirst();
    });
});
test.afterAll(() => closeDb());

const host = (ip: string, ports: number[], name = "") =>
  `<host><status state="up"/><address addr="${ip}" addrtype="ipv4"/>${name && `<hostnames><hostname name="${name}" type="PTR"/></hostnames>`}<ports>${ports.map((p) => `<port protocol="tcp" portid="${p}"><state state="open"/><service name="https" product="nginx" version="1.28.0" method="probed" conf="10"/></port>`).join("")}</ports></host>`;
const nmap = (hosts: string) =>
  Buffer.from(`<?xml version="1.0"?>\n<nmaprun scanner="nmap" start="1782032400" version="7.98"><scaninfo type="syn" protocol="tcp" numservices="3" services="22,443,8443"/>${hosts}<runstats><finished time="1782036000"/></runstats></nmaprun>`);
const assets = (customerId: string) => count(db.InventoryAsset.where({ customerId }));
const waitingFiles = () => count(db.Asset.where({ kind: "scan" }).where((a) => contains(a.originalName, mark)));

const choose = (page: Page, name: string, buffer: Buffer) => page.locator("input[type=file]").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
const card = (page: Page, name: string) => page.getByRole("region", { name });
/** The five numbers of a file: new, updated, unchanged, waiting, left out. */
const numbers = (page: Page, name: string) => card(page, name).locator("dl dd");
const preview = (page: Page) => page.getByRole("button", { name: "Preview" });

test("a scan is looked at first, then imported, and the same file again changes nothing", async ({ page }) => {
  test.setTimeout(120_000);
  const name = `office-${mark}.xml`;
  const file = nmap(host("10.42.16.24", [22, 443]) + host("10.42.16.25", [8443], "batch-07"));
  await page.goto(`/inventory/import?customer=${aster}`);
  await expect(preview(page)).toHaveCount(0);
  await choose(page, name, file);
  await expect(card(page, name).getByRole("combobox", { name: "Format" })).toContainText("Nmap");
  await preview(page).click();
  await expect(numbers(page, name)).toHaveText(["2", "0", "0", "0", "0"]);
  await expect(card(page, name).getByRole("listitem")).toHaveText([/10\.42\.16\.24\s*New\s*Ports: 22\/tcp, 443\/tcp/, /10\.42\.16\.25\s*New\s*Hostname is batch-07\s*Ports: 8443\/tcp/]);
  expect(await assets(aster), "nothing is written yet").toBe(0);
  await expectUsable(page);

  // Another choice, another preview: the button doesn't import what nobody has seen.
  await card(page, name).getByText("New assets wait for approval").click();
  await expect(page.getByRole("button", { name: "Import 1 file" })).toHaveCount(0);
  await preview(page).click();
  await expect(numbers(page, name)).toHaveText(["0", "0", "0", "2", "0"]);
  await card(page, name).getByText("New assets wait for approval").click();
  await preview(page).click();
  await expect(numbers(page, name)).toHaveText(["2", "0", "0", "0", "0"]);

  // Pressed twice, it is one import.
  await page.getByRole("button", { name: "Import 1 file" }).dblclick();
  await expect(card(page, name).getByRole("link", { name: "Open this import under Sources" })).toBeVisible();
  expect(await assets(aster)).toBe(2);
  const runs = await db.InventoryRun.where({ customerId: aster }).select("id", "state", "fileName").all();
  expect(runs).toEqual([{ id: expect.any(String), state: "done", fileName: name }]);
  await expect(card(page, name).getByRole("link", { name: "Open this import under Sources" })).toHaveAttribute("href", `/inventory/sources?run=${runs[0]!.id}`);
  expect(await waitingFiles(), "the file is gone from the server").toBe(0);

  await page.getByRole("button", { name: "Import more files" }).click();
  await choose(page, `again-${mark}.xml`, file);
  await preview(page).click();
  await expect(card(page, `again-${mark}.xml`).getByText(/^This file was imported on/)).toBeVisible();
  await expect(page.getByText("There is nothing left to import.")).toBeVisible();
  // Somebody deleted an asset since, and wants it back.
  await card(page, `again-${mark}.xml`).getByRole("button", { name: "Import it once more" }).click();
  await expect(numbers(page, `again-${mark}.xml`)).toHaveText(["0", "0", "2", "0", "0"]);
  await page.getByRole("button", { name: "Import 1 file" }).click();
  await expect(card(page, `again-${mark}.xml`).getByRole("link", { name: "Open this import under Sources" })).toBeVisible();
  expect(await assets(aster)).toBe(2);
});

test("a list of open ports only takes away what somebody says was looked at, and goes where they say", async ({ page }) => {
  test.setTimeout(120_000);
  const open = (port: number, at: number) => Buffer.from(`[{"ip":"10.42.16.24","timestamp":"${at}","ports":[{"port":${port},"proto":"tcp","status":"open"}]},\n]`);
  const states = async () => (await db.InventoryService.where((s) => s.asset.some((a) => a.customerId.eq(orbit))).orderBy((s) => s.port.asc()).select("port", "state").all()).map((s) => `${s.port} ${s.state}`);
  await page.goto(`/inventory/import?customer=${aster}`);
  await page.getByRole("combobox", { name: "Customer", exact: true }).click();
  await page.getByRole("option", { name: `Orbit AS ${mark}` }).click();
  await expect(page).toHaveURL(new RegExp(`customer=${orbit}`));
  await page.getByRole("combobox", { name: "Network" }).fill("Factory floor");
  for (const [n, port, scanned] of [[1, 443, ""], [2, 8443, ""], [3, 8443, "443,8443"]] as const) {
    const name = `open-${n}-${mark}.json`;
    await choose(page, name, open(port, 1782032400 + n * 86_400));
    if (scanned) {
      await card(page, name).getByText("I know which ports were looked at").click();
      await card(page, name).getByLabel("TCP ports that were looked at").fill("nothing");
      await preview(page).click();
      await expect(card(page, name).getByRole("alert")).toHaveText("Those aren't ports. Write them as 22,80,8000-8100.");
      await card(page, name).getByLabel("TCP ports that were looked at").fill(scanned);
    }
    await preview(page).click();
    await page.getByRole("button", { name: "Import 1 file" }).click();
    await page.getByRole("button", { name: "Import more files" }).click();
    expect(await states()).toEqual(n === 1 ? ["443 open"] : n === 2 ? ["443 open", "8443 open"] : ["443 missing", "8443 open"]);
  }
  expect((await db.InventorySpace.where({ customerId: orbit, kind: "internal" }).select("name").all()).map((s) => s.name)).toEqual(["Factory floor"]);
  expect(await assets(aster)).toBe(0);
});

test("a file that can't be read says why, and what was chosen and left is deleted", async ({ page }) => {
  await page.goto(`/inventory/import?customer=${aster}`);
  const letter = `letter-${mark}.txt`;
  await choose(page, letter, Buffer.from("Dear all,\nthis is a letter and not a scan.\n"));
  await expect(card(page, letter).getByRole("alert")).toContainText("doesn't know this kind of file");
  await expect(preview(page)).toBeDisabled();
  await card(page, letter).getByRole("combobox", { name: "Format" }).click();
  await page.getByRole("option", { name: "Nmap" }).click();
  await preview(page).click();
  await expect(card(page, letter).getByRole("alert")).toBeVisible();
  // The focus goes to where the next file is chosen.
  await page.getByRole("button", { name: `Remove ${letter}` }).press("Enter");
  await expect(page.locator("input[type=file]")).toBeFocused();
  await expect.poll(waitingFiles).toBe(0);

  // It says whose it is, and that isn't who was chosen.
  const theirs = `orbit-${mark}.json`;
  await choose(page, theirs, Buffer.from(JSON.stringify({ format: "flawtrail.inventory/1", customer: `Orbit AS ${mark}`, assets: [{ type: "domain", value: "portal.orbit.example" }, { type: "ip", value: "10.42.300.1" }] })));
  await preview(page).click();
  await expect(card(page, theirs)).toContainText(`The file says that it is about Orbit AS ${mark}, and you chose Aster AS ${mark}.`);
  await expect(card(page, theirs).getByRole("listitem").first()).toHaveText(/10\.42\.300\.1\s*Left out\s*10\.42\.300\.1 isn't an IP address/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
  await expectUsable(page);
  await page.getByRole("link", { name: "Asset inventory" }).last().click();
  await expect(page).toHaveURL(/\/inventory\?/);
  await expect.poll(waitingFiles).toBe(0);
});

/** Where no worker runs, this does its part, and only for this test. */
async function asTheWorker() {
  const job = await db.Job.where({ type: IMPORT_JOB, status: "queued" }).orderBy((j) => j.createdAt.desc()).first();
  if (!job || (job.payload as { customerId?: string }).customerId !== aster) return;
  if (!(await db.Job.where({ id: job.id, status: "queued" }).updateAndCount({ status: "running", attempts: 1, lockedAt: new Date(), lockedBy: "e2e" }))) return;
  const result = await runImportJob(db, { ...job, attempts: 1 });
  await db.Job.where({ id: job.id }).updateFirst({ status: "done", result: json(result), finishedAt: new Date(), lockedAt: null, lockedBy: null });
}

test("a large file goes to the worker, and the page says how far it is", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `everything-${mark}.xml.gz`;
  const hosts = Array.from({ length: 2300 }, (_, i) => host(`10.42.${100 + (i >> 8)}.${i & 255}`, [443])).join("");
  await page.goto(`/inventory/import?customer=${aster}`);
  await choose(page, name, gzipSync(nmap(hosts)));
  await preview(page).click();
  await expect(card(page, name).getByText("Reading the file")).toBeVisible();
  await expect.poll(async () => (await asTheWorker(), numbers(page, name).allTextContents()), { timeout: 60_000 }).toEqual(["2,300", "0", "0", "0", "0"]);
  await card(page, name).getByRole("button", { name: "Show 200 assets" }).click();
  await expect(card(page, name).getByRole("listitem")).toHaveCount(200);
  await expect(card(page, name)).toContainText("The first 200 of 2,300 are shown.");
  await expect(card(page, name).getByRole("listitem").nth(8)).toBeFocused();
  expect(await assets(aster)).toBe(0);
  await page.getByRole("button", { name: "Import 1 file" }).click();
  await expect(card(page, name).getByText("You can leave this page.")).toBeVisible();
  await expect.poll(async () => (await asTheWorker(), assets(aster)), { timeout: 90_000 }).toBe(2300);
  await expect(card(page, name).getByRole("link", { name: "Open this import under Sources" })).toBeVisible();
  expect(await waitingFiles()).toBe(0);
});

test("only who may change that inventory imports into it, and nobody gets at another's file", async ({ playwright, baseURL }) => {
  const tester = await apiAs(playwright, baseURL!, "tester");
  const owner = await apiAs(playwright, baseURL!, "owner");
  const nobody = await playwright.request.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL! } });
  try {
    const send = (as: APIRequestContext, data: Buffer) => as.post(`/api/inventory/import/files?name=list-${mark}.txt`, { headers: { "content-type": "application/octet-stream" }, data });
    const list = Buffer.from("10.42.16.24\n10.42.16.0/24\nportal.aster.example\n");
    const mine = (await (await send(admin, list)).json()) as { id: string; format: string };
    expect(mine.format).toBe("list");
    const body = { customer: aster, file: mine.id, fileName: "list.txt", preview: true };
    expect((await admin.post("/api/inventory/import", { data: body })).status()).toBe(200);
    // Somebody else's file isn't there, whatever they may do.
    for (const as of [tester, owner, nobody]) {
      expect([401, 403, 404]).toContain((await as.post("/api/inventory/import", { data: body })).status());
      expect([401, 403, 404]).toContain((await as.delete(`/api/inventory/import/files/${mine.id}`)).status());
    }
    for (const as of [owner, nobody]) expect([401, 403]).toContain((await send(as, list)).status());
    // It can't be opened as a file either.
    expect([403, 404]).toContain((await admin.get(`/api/assets/${mine.id}`)).status());
    expect((await admin.post("/api/inventory/import", { data: { ...body, customer: "nobody" } })).status()).toBe(404);
    expect((await admin.delete(`/api/inventory/import/files/${mine.id}`)).status()).toBe(200);
    expect((await admin.post("/api/inventory/import", { data: body })).status()).toBe(404);
    const large = await send(admin, randomBytes(45 * 1024 * 1024 + 1));
    expect([large.status(), await large.text()]).toEqual([413, expect.stringContaining("max 45 MB")]);
    expect(await waitingFiles()).toBe(0);
  } finally {
    await Promise.all([tester.dispose(), owner.dispose(), nobody.dispose()]);
  }
});

/** A test for Aster, with somebody from outside on the team. */
async function workFor(customerId: string, more: { pluginsExcluded?: boolean } = {}): Promise<string> {
  const lars = (await db.User.where({ email: PEOPLE.consultant }).select("id").first())!.id;
  const { id } = await db.Engagement.create({ code: `INV-${randomBytes(4).toString("hex")}`, title: `Office network ${mark}`, type: "internal_network", status: "active", label: "internal", customerId, ...more, members: (m) => m.create({ userId: lars, role: "tester" }) });
  return id;
}
const rules = (customerId: string, scans: { offer: boolean; ticked: boolean }) =>
  db.InventoryPolicy.create({ id: customerId, customerId, data: json({ scans }) });
const nuclei = (ip: string) =>
  Buffer.from(`${JSON.stringify({ "template-id": "old-portal", info: { name: `Old portal ${mark}`, severity: "medium", description: "The portal is an old version." }, type: "http", host: `https://${ip}:8443`, ip, port: "8443", scheme: "https", "matched-at": `https://${ip}:8443/login`, timestamp: "2026-12-04T14:05:00Z" })}\n`);
const hostsOf = async (customerId: string) => (await db.InventoryAsset.where({ customerId }).orderBy((a) => a.key.asc()).select("key").all()).map((a) => a.key);

test("the hosts in a scan go to the inventory beside its findings, when somebody says so", async ({ page }) => {
  test.setTimeout(120_000);
  const work = await workFor(aster);
  const titles = async () => (await db.Finding.where({ engagementId: work }).select("title", "state").all()).map((f) => `${f.title}, ${f.state}`);
  const dialog = page.getByRole("dialog", { name: "Import scan results" });
  const open = async (name: string, file: Buffer) => {
    await page.goto(`/engagements/${work}/triage`);
    await page.getByRole("button", { name: /^Import/ }).first().click();
    await dialog.locator("input[type=file]").setInputFiles({ name, mimeType: "application/octet-stream", buffer: file });
  };
  const also = dialog.getByRole("checkbox", { name: "Also add hosts and services to the asset inventory" });
  await open("scan.jsonl", nuclei("10.42.16.24"));
  // It is offered, and nobody has said yes to it.
  await expect(also).not.toBeChecked();
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Review in triage" })).toBeVisible();
  expect(await titles()).toEqual([`Old portal ${mark}, triage`]);
  expect(await hostsOf(aster)).toEqual([]);

  await open("scan-2.jsonl", nuclei("10.42.16.25"));
  await dialog.getByText("Also add hosts and services to the asset inventory").click();
  await expect(dialog).toContainText(`They go to Aster AS ${mark}.`);
  await dialog.getByRole("combobox", { name: "Network" }).fill("Office");
  await expectUsable(page);
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  const region = dialog.getByRole("region", { name: "Asset inventory" });
  await expect(region.locator("dl dd")).toHaveText(["1", "0", "0", "0", "0"]);
  await expectUsable(page);
  expect(await hostsOf(aster)).toEqual(["10.42.16.25"]);
  const run = await db.InventoryRun.where({ customerId: aster }).select("id", "fileName").first();
  expect(run!.fileName).toBe("scan-2.jsonl");
  await expect(region.getByRole("link")).toHaveAttribute("href", `/inventory/sources?run=${run!.id}`);
  // Both are in the log.
  const log = await db.ActivityEvent.where((a) => a.entityId.eq(run!.id)).select("action").all();
  expect(log.map((a) => a.action)).toEqual(["imported_assets"]);
});

test("one of the two goes wrong and the other doesn't, and the inventory's rules decide what is offered", async ({ page, playwright, baseURL }) => {
  test.setTimeout(120_000);
  // Without plugins nobody reads findings from an Nmap file. The inventory still reads the hosts.
  const work = await workFor(aster, { pluginsExcluded: true });
  await rules(aster, { offer: true, ticked: true });
  await page.goto(`/engagements/${work}/triage`);
  await page.getByRole("button", { name: /^Import/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import scan results" });
  await expect(dialog.getByRole("checkbox", { name: "Also add hosts and services to the asset inventory" })).toBeChecked();
  await dialog.locator("input[type=file]").setInputFiles({ name: "letter.xml", mimeType: "application/xml", buffer: Buffer.from("<letter>Dear all</letter>") });
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Couldn't tell which scanner made letter.xml");
  // It is still there to be changed.
  await dialog.locator("input[type=file]").setInputFiles({ name: "office.xml", mimeType: "application/xml", buffer: nmap(host("10.42.16.24", [22, 443])) });
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog).toContainText("No findings were imported. Couldn't tell which scanner made office.xml");
  await expect(dialog.getByRole("region", { name: "Asset inventory" }).locator("dl dd")).toHaveText(["1", "0", "0", "0", "0"]);
  expect(await hostsOf(aster)).toEqual(["10.42.16.24"]);
  expect(await count(db.Finding.where({ engagementId: work }))).toBe(0);

  const lars = await apiAs(playwright, baseURL!, "consultant");
  const send = (as: APIRequestContext, id: string, name = "scan.jsonl") =>
    as.post(`/api/engagements/${id}/imports`, { multipart: { file: { name, mimeType: "application/json", buffer: nuclei("10.42.16.99") }, inventory: "true" } });
  try {
    // Somebody from outside imports scans, and has no say in the inventory.
    expect(await (await lars.get(`/api/engagements/${work}/imports`)).json()).toEqual({ inventory: null });
    expect((await send(lars, work)).status()).toBe(403);
    const other = await workFor(orbit);
    await rules(orbit, { offer: false, ticked: true });
    expect(await (await admin.get(`/api/engagements/${other}/imports`)).json()).toEqual({ inventory: null });
    expect((await send(admin, other)).status()).toBe(403);
    expect(await count(db.Finding.where((f) => f.engagementId.in([work, other]))), "nothing came of what was refused").toBe(0);
    expect(await hostsOf(orbit)).toEqual([]);
  } finally {
    await lars.dispose();
  }
});
