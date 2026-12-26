import type { APIRequestContext, Page } from "@playwright/test";
import { readFindings } from "@flawtrail/core";
import { zip } from "../server/utils/zip";
import { unzip } from "../app/utils/archives";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Findings somebody wrote elsewhere come in as drafts, with their pictures
// and evidence, and go out again as the same files.

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
const stamp = Date.now();
const FIRST = `First of the import (e2e ${stamp})`;
const SECOND = `Second of the import (e2e ${stamp})`;

const notes = () =>
  zip(
    Object.entries({
      "notes/one.md": `---
title: ${FIRST}
severity: high
cvss: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N
cwe: 639
affected: [GET /v2/meters/{id}]
---
## Description
Any **customer** can read it.

## Steps to reproduce
1. Open the page
![The page as B](shots/page.png)
2. Change the number

## Evidence
### Reading of customer B
\`\`\`http
GET /v2/meters/8 HTTP/1.1
Host: api.example
\`\`\`
![Shown to A](shots/page.png)
`,
      "notes/two.md": `# [Low] ${SECOND}\nIt is there.\n\n![](shots/gone.png)\n`,
      "notes/shots/page.png": PNG,
    }).map(([path, data]) => ({ path, data: Buffer.from(data) })),
  );

interface Row { id: string; title: string; ref: string }
async function imported(api: APIRequestContext, engagementId: string): Promise<Row[]> {
  const { items } = (await (await api.get(`/api/engagements/${engagementId}/findings`)).json()) as { items: Row[] };
  return items.filter((f) => f.title.includes(`(e2e ${stamp})`)).sort((a, b) => a.title.localeCompare(b.title));
}
const dialogOf = (page: Page) => page.getByRole("dialog");
const pick = (page: Page, name: string, mimeType: string, buffer: Buffer) => dialogOf(page).locator('input[type="file"]').first().setInputFiles({ name, mimeType, buffer });

test("findings come in from a ZIP and go out again", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  try {
    await page.goto(`/engagements/${engagementId}/findings`);
    await page.getByRole("button", { name: /New finding/ }).first().click();
    await page.getByRole("menuitem", { name: /Import from files/ }).click();
    const dialog = dialogOf(page);

    await pick(page, "notes.txt", "text/plain", Buffer.from("x"));
    await expect(dialog.getByRole("alert")).toContainText("There is nothing in there that Flawtrail can read");
    await pick(page, "notes.zip", "application/zip", notes());

    // What is in it, before anything is saved.
    const first = dialog.locator("li[data-found]").filter({ hasText: FIRST });
    const second = dialog.locator("li[data-found]").filter({ hasText: SECOND });
    await expect(first).toContainText("notes/one.md, CWE-639, 1 picture, 2 pieces of evidence");
    await expect(second).toContainText("Not found, so left out: shots/gone.png");
    await first.getByRole("button", { name: /What is in/ }).click();
    await expect(first).toContainText("Any customer can read it.");
    await expect(first).toContainText("[Picture: The page as B]");
    await expectNoHorizontalOverflow(page);
    expect(await imported(admin, engagementId)).toEqual([]);

    await dialog.getByRole("button", { name: "Import 2 findings" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("link", { name: FIRST })).toBeVisible();
    await expect(page.getByRole("link", { name: SECOND })).toBeVisible();

    const [one, two] = await imported(admin, engagementId);
    const f = (await (await admin.get(`/api/findings/${one!.id}`)).json()) as { state: string; source: string; sourceDetail: string; severity: string; cwe: string; cvss: { score: number }; affected: string[]; evidence: { kind: string; caption: string; assetId: string | null }[] };
    expect(f).toMatchObject({ state: "draft", source: "import", sourceDetail: "notes/one.md", severity: "high", cwe: "639", cvss: { score: 6.5 }, affected: ["GET /v2/meters/{id}"] });
    expect(f.evidence.map((e) => [e.kind, e.caption, !!e.assetId])).toEqual([["http", "Reading of customer B", false], ["image", "Shown to A", true]]);

    // The picture is in the text, and the finding can be edited as any other.
    await page.goto(`/engagements/${engagementId}/findings/${one!.id}`);
    const steps = page.locator('.ProseMirror[aria-label="Steps to reproduce"]');
    await expect(steps).toContainText("Change the number");
    const picture = steps.locator("img").first();
    await expect(picture).toHaveAttribute("src", /\/api\/assets\//);
    await expect.poll(() => picture.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(10);

    // Out again, as files the import reads back.
    const res = await admin.get(`/api/engagements/${engagementId}/findings/export`);
    expect(res.headers()["content-disposition"]).toContain("PT-26-016-findings.zip");
    const files = new Map((await unzip(new Blob([new Uint8Array(await res.body())]), "x.zip")).map((x) => [x.path, x.file]));
    const path = `findings/PT-26-016-${one!.ref.replace("-", "")}.md`;
    const [again] = readFindings(await files.get(path)!.text(), path).findings;
    expect(again).toMatchObject({ title: FIRST, severity: "high", cwe: "639", affected: ["GET /v2/meters/{id}"], warnings: [] });
    expect(Buffer.from(await files.get(again!.evidence[1]!.file.replace("../", ""))!.arrayBuffer()).equals(PNG)).toBe(true);

    // A second time they are already here, so nothing is chosen.
    await page.goto(`/engagements/${engagementId}/findings?import=1`);
    await pick(page, "notes.zip", "application/zip", notes());
    await expect(dialog.getByText(`${one!.ref} already has this title.`)).toBeVisible();
    await expect(dialog.getByText(`${two!.ref} already has this title.`)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import 0 findings" })).toBeDisabled();

    // One line in the engagement's history, not one for every finding.
    const { items } = (await (await admin.get(`/api/engagements/${engagementId}/activity`)).json()) as { items: { action: string; finding: { id: string } | null; metadata: Record<string, unknown> }[] };
    expect(items.find((i) => i.action === "imported_findings")).toMatchObject({ metadata: { created: 2 } });
    expect(items.some((i) => i.action === "created_finding" && [one!.id, two!.id].includes(i.finding?.id ?? ""))).toBe(false);
  } finally {
    for (const f of await imported(admin, engagementId)) await admin.delete(`/api/findings/${f.id}`);
    await admin.dispose();
  }
});

test("only the team can import and download, and an import is all or nothing", async ({ playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const owner = await apiAs(playwright, baseURL!, "owner");
  const consultant = await apiAs(playwright, baseURL!, "consultant");
  const ids = await engagementIds(admin);
  const engagementId = ids["PT-26-016"]!;
  const finding = (title: string, more: object = {}) => ({ title, severity: "low", cvssVector: "", cwe: "", owasp: "", affected: [], references: [], tags: [], systemId: null, ...more });
  const send = (api: APIRequestContext, id: string, findings: object[]) => api.post(`/api/engagements/${id}/findings/import`, { data: { findings } });
  try {
    // What the owner can open is the delivered report, not the team's files.
    const mine = (await (await owner.get("/api/engagements?status=all")).json()) as { items: { id: string }[] };
    expect(mine.items.length).toBeGreaterThan(0);
    for (const { id } of [...mine.items, { id: engagementId }]) {
      expect((await owner.get(`/api/engagements/${id}/findings/export`)).status()).toBe(404);
      expect((await send(owner, id, [finding(FIRST)])).status()).toBe(404);
    }
    const theirs = new Set(((await (await consultant.get("/api/engagements?status=all")).json()) as { items: { id: string }[] }).items.map((e) => e.id));
    const other = Object.values(ids).find((id) => !theirs.has(id))!;
    expect((await consultant.get(`/api/engagements/${other}/findings/export`)).status()).toBe(404);
    expect((await send(consultant, other, [finding(FIRST)])).status()).toBe(404);

    for (const wrong of [{ cvssVector: "CVSS:3.1/AV:N" }, { systemId: "nope" }, { references: ["javascript:alert(1)"] }, { evidence: [{ kind: "image", assetId: "nope" }] }, { impact: { type: "doc", content: [{ type: "nope" }] } }]) {
      const res = await send(admin, engagementId, [finding(FIRST), finding(SECOND, wrong)]);
      expect(res.status(), JSON.stringify(wrong)).toBe(400);
    }
    expect((await send(admin, engagementId, [])).status()).toBe(400);
    expect(await imported(admin, engagementId)).toEqual([]);
  } finally {
    for (const f of await imported(admin, engagementId)) await admin.delete(`/api/findings/${f.id}`);
    await Promise.all([admin.dispose(), owner.dispose(), consultant.dispose()]);
  }
});

test("a download never has a picture of another engagement", async ({ playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const ids = await engagementIds(admin);
  const [here, there] = [ids["PT-26-016"]!, ids["PT-26-011"]!];
  try {
    const secret = Buffer.concat([PNG, Buffer.from(`only for the other team ${stamp}`)]);
    const up = await admin.post("/api/assets", { multipart: { kind: "image", engagement: there, file: { name: "secret.png", mimeType: "image/png", buffer: secret } } });
    const { id: assetId } = (await up.json()) as { id: string };
    const res = await admin.post(`/api/engagements/${here}/findings/import`, {
      data: { findings: [{ title: FIRST, severity: "low", cvssVector: "", cwe: "", owasp: "", affected: [], references: [], tags: [], systemId: null, impact: { type: "doc", content: [{ type: "figure", attrs: { assetId, caption: "Not mine" } }] } }] },
    });
    expect(res.ok()).toBe(true);
    const files = await unzip(new Blob([new Uint8Array(await (await admin.get(`/api/engagements/${here}/findings/export`)).body())]), "x.zip");
    for (const { path, file } of files) expect(Buffer.from(await file.arrayBuffer()).includes("only for the other team"), path).toBe(false);
    const texts = await Promise.all(files.filter((f) => f.path.endsWith(".md")).map((f) => f.file.text()));
    expect(texts.some((t) => t.includes("*Not mine*"))).toBe(true);
  } finally {
    for (const f of await imported(admin, here)) await admin.delete(`/api/findings/${f.id}`);
    await admin.dispose();
  }
});
