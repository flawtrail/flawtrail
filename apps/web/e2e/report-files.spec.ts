import { readFile } from "node:fs/promises";
import type { APIRequestContext, Page } from "@playwright/test";
import { openZip } from "@flawtrail/core/unzip";
import { db, and, closeDb, holds, there } from "@flawtrail/db";
import { storageFor } from "./env";
import { expect, isMobile, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";
import { paint, upload } from "./picture-helpers";

// The report as a PDF and as a Word file, from the button to what is in the file.

test.afterAll(() => closeDb());
test.setTimeout(120_000);

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Lets system owners have reports as Word, or not, as in Settings → Roles. */
async function wordForOwners(on: boolean) {
  const { permissions } = there(await db.Role.first({ key: "system_owner" }));
  there(await db.Role.where({ key: "system_owner" }).updateFirst({ permissions: [...permissions.filter((p) => p !== "reports.word"), ...(on ? ["reports.word"] : [])] }));
}

/** What a Word file says, and the pictures in it. */
async function opened(file: Buffer) {
  const parts = await openZip(new Blob([new Uint8Array(file)]), "The Word file");
  const xml = Buffer.from(await parts.find((p) => p.path === "word/document.xml")!.read()).toString("utf8");
  return {
    text: xml.replace(/<\/w:p>/g, "\n").replace(/<w:instrText.*?<\/w:instrText>|<[^>]+>/g, "").replace(/&amp;/g, "&"),
    pictures: parts.map((p) => p.path).filter((p) => p.startsWith("word/media/")),
  };
}

/** Presses Download, picks one, and gives back what was saved. */
async function saved(page: Page, button: string, item: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 90_000 }),
    (async () => {
      await page.getByRole("button", { name: button }).click();
      // All of the menu is on the screen, on a phone too.
      for (const entry of await page.getByRole("menuitem").all()) await expect(entry).toBeInViewport({ ratio: 0.99 });
      await page.getByRole("menuitem", { name: item }).click();
    })(),
  ]);
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}

/** Makes a file through the API, as somebody. */
async function made(api: APIRequestContext, engagement: string, body: { format: "pdf" | "docx"; version?: number; drafts?: boolean }): Promise<string> {
  const r = await api.post(`/api/engagements/${engagement}/report/file`, { data: body });
  expect(r.ok(), await r.text()).toBe(true);
  const { assetId, jobId } = (await r.json()) as { assetId: string | null; jobId: string | null };
  if (assetId) return assetId;
  let job: { status: string; error: string | null; result: { assetId: string } | null } | undefined;
  await expect.poll(async () => ((job = await (await api.get(`/api/jobs/${jobId}`)).json()), job!.status), { timeout: 60_000 }).toMatch(/done|failed/);
  expect(job!.error).toBeNull();
  return job!.result!.assetId;
}

test("the report as it stands goes out as Word and as PDF", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  await page.goto(`/engagements/${(await engagementIds(admin))["PT-26-011"]}/report`);
  const [button, word, pdf] = isMobile(page) ? ["More report actions", "Download as Word", "Download PDF"] : ["Download the current report", "Word", "PDF"];

  const first = await saved(page, button!, word!);
  await expect(page.getByText("Word file ready")).toBeVisible();
  expect(first.name).toMatch(/^PT-26-011.*\.docx$/);
  const { text } = await opened(first.data);
  for (const s of ["Customer portal", "Executive summary", "Invoices of other customers"]) expect(text).toContain(s);

  const second = await saved(page, button!, pdf!);
  expect(second.name).toMatch(/^PT-26-011.*\.pdf$/);
  expect(second.data.subarray(0, 5).toString()).toBe("%PDF-");
  await admin.dispose();
});

test("says what to do when the Word file can't be made", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(admin))["PT-26-011"];
  await admin.dispose();
  await page.route("**/report/file", (r) => r.fulfill({ json: { assetId: null, jobId: "j1" } }));
  await page.route("**/api/jobs/j1", (r) => r.fulfill({ json: { status: "failed", result: null, error: "Not every picture in the report could be read" } }));
  await page.goto(`/engagements/${id}/report`);
  await page.getByRole("button", { name: isMobile(page) ? "More report actions" : "Download the current report" }).click();
  await page.getByRole("menuitem", { name: isMobile(page) ? "Download as Word" : "Word" }).click();
  await expect(page.getByText("Couldn't generate the Word file")).toBeVisible();
  await expect(page.getByText("Not every picture in the report could be read")).toBeVisible();
  const again = page.waitForRequest("**/report/file");
  await page.getByRole("button", { name: "Try again" }).click();
  expect((await again).postDataJSON()).toMatchObject({ format: "docx" });
});

test("a delivered version stays as it was, and its files are for its readers only", async ({ page, playwright, baseURL }) => {
  const [admin, owner, tester, consultant] = await Promise.all((["admin", "owner", "tester", "consultant"] as const).map((who) => apiAs(playwright, baseURL!, who)));
  const { items: systems } = (await (await owner!.get("/api/systems", { params: { mine: "1" } })).json()) as { items: { id: string }[] };
  const r = await admin!.post("/api/engagements", { data: { title: `Files ${Date.now()}`, type: "web_app", systemIds: [systems[0]!.id] } });
  expect(r.ok(), await r.text()).toBe(true);
  const { id: engagement } = (await r.json()) as { id: string };
  // A kind of picture Word can't show: it is drawn again for it.
  const picture = await upload(admin!, await paint(page, 640, 360, { type: "image/webp" }), "screen.webp", "image/webp");
  const add = async (title: string, state?: "ready") => {
    const f = await admin!.post(`/api/engagements/${engagement}/findings`, { data: { title, systemId: systems[0]!.id, evidence: [{ kind: "image", assetId: picture, caption: "Login" }] } });
    const { id } = (await f.json()) as { id: string };
    if (state) there(await db.Finding.where({ id }).updateFirst({ state }));
    return id;
  };
  try {
    there(await db.Engagement.where({ id: engagement }).updateFirst({ status: "reporting" }));
    const released = await add("As it was written", "ready");
    await add("Still in QA");

    // The same rule as the PDF for what isn't ready: only when asked for.
    const read = async (api: APIRequestContext, asset: string) => opened(await (await api.get(`/api/assets/${asset}`)).body());
    const live = await made(admin!, engagement, { format: "docx" });
    expect((await read(admin!, live)).text).not.toContain("Still in QA");
    expect((await read(admin!, await made(admin!, engagement, { format: "docx", drafts: true }))).text).toContain("Still in QA");

    const delivered = await admin!.post(`/api/engagements/${engagement}/deliver`, { data: { versionLabel: "1.0", force: true } });
    expect(delivered.ok(), await delivered.text()).toBe(true);
    there(await db.Finding.where({ id: released }).updateFirst({ title: "Written differently since" }));

    // Word is something to edit, so a role has to have it. A system owner's hasn't.
    const refused = await owner!.post(`/api/engagements/${engagement}/report/file`, { data: { format: "docx", version: 1 } });
    expect([refused.status(), ((await refused.json()) as { statusMessage: string }).statusMessage]).toEqual([403, "Your role can only download reports as PDF."]);
    await made(owner!, engagement, { format: "pdf", version: 1 });

    await wordForOwners(true);
    const version = await made(owner!, engagement, { format: "docx", version: 1 });
    const { text, pictures } = await read(owner!, version);
    expect(text).toContain("As it was written");
    expect(text).not.toMatch(/Written differently since|Still in QA/);
    expect(pictures).toEqual([expect.stringMatching(/\.(png|jpg)$/)]);

    const answer = await owner!.get(`/api/assets/${version}`);
    expect(answer.headers()).toMatchObject({ "content-type": WORD, "x-content-type-options": "nosniff" });
    expect(answer.headers()["content-disposition"]).toMatch(/^attachment; filename="[\x20-\x7e]+\.docx"/);

    // A system owner has the versions, never the report being written. Others have nothing.
    const status = async (api: APIRequestContext | undefined, data: object) => (await api!.post(`/api/engagements/${engagement}/report/file`, { data })).status();
    expect(await status(owner, { format: "docx" })).toBe(404);
    expect(await status(owner, { format: "docx", version: 7 })).toBe(404);
    expect(await status(owner, { format: "exe", version: 1 })).toBe(400);
    expect(await status(consultant, { format: "docx", version: 1 })).toBe(404);
    // And a file is only for whoever asked for it.
    for (const api of [owner!, tester!, consultant!]) expect((await api.get(`/api/assets/${live}`)).status()).toBe(404);
    expect((await consultant!.get(`/api/assets/${version}`)).status()).toBe(404);
    // A file made before the right was taken away is gone with it.
    await wordForOwners(false);
    expect((await owner!.get(`/api/assets/${version}`)).status()).toBe(404);

    const log = await db.ActivityEvent.where({ engagementId: engagement, action: "exported_word" }).orderBy((a) => a.createdAt.asc()).select("metadata").all();
    expect(log.map((e) => e.metadata)).toEqual([expect.objectContaining({ version: null, drafts: false }), expect.objectContaining({ version: null, drafts: true }), expect.objectContaining({ version: 1 })]);
  } finally {
    await wordForOwners(false);
    await db.Job.where((j) => and(j.type.in(["pdf", "docx"]), holds(j.payload, { engagementId: engagement }))).deleteAndCount();
    await db.Engagement.where({ id: engagement }).deleteAndCount();
    await Promise.all([admin, owner, tester, consultant].map((a) => a!.dispose()));
  }
});

test.describe("as a system owner", () => {
  test.use({ storageState: storageFor("owner") });

  test("the delivered report is a PDF, and Word for whose role has it", async ({ page, playwright, baseURL }) => {
    const owner = await apiAs(playwright, baseURL!, "owner");
    const report = `/engagements/${(await engagementIds(owner))["PT-26-011"]}/report`;
    await owner.dispose();
    await page.goto(report);
    const pdf = page.waitForEvent("download", { timeout: 90_000 });
    await page.getByRole("button", { name: "Download PDF" }).click();
    expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);

    await wordForOwners(true);
    await page.reload();
    const download = page.waitForEvent("download", { timeout: 90_000 });
    await page.getByRole("button", { name: "Download", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "PDF" })).toBeVisible();
    await page.keyboard.press("w");
    await expect(page.getByRole("menuitem", { name: /^Word/ })).toHaveAttribute("data-highlighted");
    await page.keyboard.press("Enter");
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.docx$/);
    expect((await opened(await readFile(await file.path()))).text).toContain("Invoices of other customers");
  });
  test.afterAll(() => wordForOwners(false));
});

test("large screenshots stay sharp in the PDF, and wait on the screen until they are near", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "The pages are the same on a phone");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const { items: systems } = (await (await admin.get("/api/systems", { params: { q: "Customer portal" } })).json()) as { items: { id: string; name: string }[] };
  const system = systems.find((s) => s.name === "Customer portal")!.id;
  const r = await admin.post("/api/engagements", { data: { title: `Screenshots ${Date.now()}`, type: "web_app", systemIds: [system] } });
  expect(r.ok(), await r.text()).toBe(true);
  const { id: engagement } = (await r.json()) as { id: string };
  try {
    // One of a large screen, one that can be seen through at its edge, a small one, and enough to fill some pages.
    const seeThrough = Buffer.from(
      await page.evaluate(() => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 2600, height: 1500 });
        const g = canvas.getContext("2d")!;
        g.fillStyle = `hsl(${Math.random() * 360} 80% 50%)`;
        g.fillRect(200, 200, 2200, 1100);
        return canvas.toDataURL("image/png").split(",")[1]!;
      }),
      "base64",
    );
    const files = [await paint(page, 3840, 2160), seeThrough, await paint(page, 640, 360)];
    for (let i = 0; i < 6; i++) files.push(await paint(page, 1600, 1000));
    const ids: string[] = [];
    for (const file of files) ids.push(await upload(admin, file));
    const f = await admin.post(`/api/engagements/${engagement}/findings`, { data: { title: "Many screens", systemId: system, evidence: ids.map((assetId, i) => ({ kind: "image", assetId, caption: `Screen ${i}` })) } });
    expect(f.ok(), await f.text()).toBe(true);
    const { id: finding } = (await f.json()) as { id: string };
    there(await db.Finding.where({ id: finding }).updateFirst({ state: "ready" }));

    await page.goto(`/print/${engagement}`);
    await page.waitForFunction(() => "__FLAWTRAIL_READY" in window);
    const shown = await page.locator('.sk-paged .sk-page img[alt^="Screen"]').evaluateAll((all) => (all as HTMLImageElement[]).map((i) => ({ kind: i.src.replace(/^data:([^;,]+).*|^.*(\/api\/assets\/).*/s, "$1$2"), width: i.naturalWidth, height: i.naturalHeight })));
    expect(shown).toHaveLength(files.length);
    expect(shown[0]!.kind).toMatch(/image\/png|\/api\/assets\//);
    expect(shown[0]!.width / shown[0]!.height).toBeCloseTo(16 / 9, 2);
    expect(shown[1]!.kind).toMatch(/image\/png|\/api\/assets\//);
    expect(shown[2]).toEqual({ kind: "/api/assets/", width: 640, height: 360 });

    // On the screen: the same pages, before the pictures are there, and the real ones when they are near.
    const asked = new Set<string>();
    page.on("request", (q) => void asked.add(/\/api\/assets\/([\w-]+)/.exec(q.url())?.[1] ?? ""));
    await page.goto(`/engagements/${engagement}/report`);
    const pictures = page.locator('.sk-paged .sk-page img[alt^="Screen"]');
    await expect(pictures).toHaveCount(files.length);
    const heights = () => pictures.evaluateAll((all) => all.map((i) => Math.round(i.getBoundingClientRect().height)));
    const before = await heights();
    expect(asked.has(ids.at(-1)!)).toBe(false);
    // The pages are laid out once more when live editing has connected, also while somebody scrolls.
    const comeTo = (i: number, seen = i) =>
      expect(async () => {
        await pictures.nth(i).scrollIntoViewIfNeeded({ timeout: 2000 });
        expect(await pictures.nth(seen).getAttribute("src", { timeout: 2000 })).toContain(`/api/assets/${ids[seen]}`);
      }).toPass({ timeout: 20_000 });
    // The next one is there before somebody comes to it.
    await comeTo(0, 1);
    for (let i = 0; i < files.length; i++) await comeTo(i);
    await expect.poll(() => pictures.last().evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1600);
    expect(await heights()).toEqual(before);
    expect(asked.has(ids.at(-1)!)).toBe(true);

    // On the finding they have their room before they are there, so the page doesn't move.
    let come = () => {};
    const wait = new Promise<void>((done) => (come = done));
    await page.route("**/api/assets/*", async (route) => (await wait, route.continue()));
    await page.goto(`/engagements/${engagement}/findings/${finding}`);
    const evidence = page.locator('button[aria-label^="Enlarge"] img');
    await expect(evidence).toHaveCount(files.length);
    const sizes = () => evidence.evaluateAll((all) => all.slice(0, 2).map((i) => [i.getBoundingClientRect().width, i.getBoundingClientRect().height].map(Math.round)));
    const empty = await sizes();
    expect(empty[0]![1]).toBeGreaterThan(200);
    come();
    await expect.poll(() => evidence.first().evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(3840);
    expect(await sizes()).toEqual(empty);
  } finally {
    await db.Engagement.where({ id: engagement }).deleteAndCount();
    await admin.dispose();
  }
});
