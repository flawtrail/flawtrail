import type { APIRequestContext, Page } from "@playwright/test";
import { agentWith, use } from "./agent-helpers";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// A page, a script or a log can be evidence. It is kept and read as text, and never
// opened as what it is. Leads and imports without anything new are here too: what the
// journal keeps, and what it doesn't.

const PAGE = '<!doctype html>\n<title>Pay</title>\n<form action="https://shop.example/pay"></form>\n<script>window.top.opened = "yes"</script>\n';
const as = (name: string, data: string | Buffer) => ({ name, mimeType: "text/html", buffer: Buffer.from(data as string) });

let admin: APIRequestContext;
let engagement: string, finding: string;
interface Item { id: string; kind: string; assetId: string; caption: string; file: { name: string; shape: string } | null }
const evidence = async () => ((await (await admin.get(`/api/findings/${finding}`)).json()) as { evidence: Item[] }).evidence;
const region = (page: Page) => page.getByRole("region", { name: "Evidence" });

test.beforeEach(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  engagement = (await engagementIds(admin))["PT-26-016"]!;
  const r = await admin.post(`/api/engagements/${engagement}/findings`, { data: { title: `Proof in files ${Date.now()}`, severity: "medium" } });
  expect(r.ok(), await r.text()).toBe(true);
  finding = ((await r.json()) as { id: string }).id;
});
test.afterEach(async () => {
  await admin.delete(`/api/findings/${finding}`);
  await admin.dispose();
});

test("a page that proves something is shown as text, and its address only downloads it", async ({ page }) => {
  await page.goto(`/engagements/${engagement}/findings/${finding}`);
  await region(page).getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Screenshot or file" }).click();
  await region(page).locator("input[type=file]").first().setInputFiles(as("csrf-pay.html", PAGE));
  await expect(region(page).getByText("csrf-pay.html")).toBeVisible();
  await region(page).getByRole("button", { name: "Add evidence" }).click();
  await expect.poll(async () => (await evidence()).map((e) => [e.kind, e.file?.name, e.file?.shape])).toEqual([["file", "csrf-pay.html", "text"]]);

  await region(page).getByRole("button", { name: "Show" }).click();
  await expect(region(page).getByText('window.top.opened = "yes"')).toBeVisible();
  await expect(region(page).locator("form[action], iframe")).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await region(page).getByRole("button", { name: "Hide" }).click();
  await expect(region(page).getByText('window.top.opened = "yes"')).toHaveCount(0);

  const [item] = await evidence();
  for (const address of [`/api/assets/${item!.assetId}`, `/api/assets/${item!.assetId}?light=1`, `/api/assets/${item!.assetId}?download=0`]) {
    const r = await admin.get(address);
    expect(r.headers(), address).toMatchObject({ "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "content-disposition": expect.stringMatching(/^attachment; .*csrf-pay\.html/) });
    expect(r.headers()["content-security-policy"], address).toMatch(/sandbox/);
    expect(await r.text()).toBe(PAGE);
  }
  // Somebody who follows a link to it gets a file, and stays where they are.
  const down = page.waitForEvent("download");
  await page.evaluate((to) => void (location.href = to), `/api/assets/${item!.assetId}`);
  expect((await down).suggestedFilename()).toBe("csrf-pay.html");
  await expect(page).toHaveURL(new RegExp(`/findings/${finding}$`));
  expect(await page.evaluate(() => (window as { opened?: string }).opened)).toBeUndefined();

  const text = await admin.get(`/api/assets/${item!.assetId}/text`);
  expect(text.headers()["content-type"]).toContain("application/json");
  expect(await text.json()).toEqual({ text: PAGE, more: false });
});

test("a file has to be what its name says, and be one of those that evidence can be", async ({ page }) => {
  const send = (name: string, data: string | Buffer) => admin.post("/api/assets", { multipart: { kind: "evidence", file: as(name, data) } });
  for (const [name, data] of [["run.exe", "hello"], ["page.html.exe", "hello"], ["notes.txt", Buffer.from("4d5a000100", "hex")], ["login.pcap", "hello"], ["no-ending", "hello"]] as const) expect((await send(name, data)).status(), name).toBe(415);
  expect((await send("long.log", Buffer.alloc(10 * 1024 * 1024 + 1, 32))).status()).toBe(413);

  await page.goto(`/engagements/${engagement}/findings/${finding}`);
  const drop = async (name: string, data: string) => {
    const files = await page.evaluateHandle(([n, d]) => {
      const t = new DataTransfer();
      t.items.add(new File([d!], n!, { type: "" }));
      return t;
    }, [name, data]);
    await region(page).dispatchEvent("dragover", { dataTransfer: files });
    await region(page).dispatchEvent("drop", { dataTransfer: files });
  };
  await drop("setup.exe", "hello");
  await expect(page.getByText(/setup\.exe can't be evidence/)).toBeVisible();
  await drop("scan-output.log", "22/tcp open ssh\n");
  await expect(region(page).getByText("scan-output.log")).toBeVisible();
});

test("an agent sends a script, corrects what it said about it, and takes it back", async ({ page, playwright, baseURL }) => {
  const agent = await agentWith(playwright, baseURL!, admin, "write", [engagement]);
  let mine = "";
  try {
    ({ findingId: mine } = (await use(agent.api, "submit_finding", { engagementId: engagement, title: `Order numbers can be counted ${Date.now()}`, severity: "low", description: "Every order has the next number." })).value as { findingId: string });
    const way = (await use(agent.api, "get_upload_address")).value as { address: string; header: string };
    const put = (name: string) => agent.api.put(`${way.address}${name}`, { data: Buffer.from("import requests\nprint(1)\n"), headers: { authorization: way.header.slice("Authorization: ".length) } });
    expect((await put("")).status()).toBe(415);
    const sent = await put("count_orders.py");
    expect(sent.status(), await sent.text()).toBeLessThan(300);
    const { fileId } = (await sent.json()) as { fileId: string };
    const { evidenceIds } = (await use(agent.api, "add_evidence", { findingId: mine, evidence: [{ kind: "file", fileId, caption: "Counts them" }] })).value as { evidenceIds: string[] };
    const read = (await use(agent.api, "read_evidence", { evidenceId: evidenceIds[0] })).value;
    expect(read).toMatchObject({ file: { name: "count_orders.py" }, fileText: "import requests\nprint(1)\n", canUpdate: true });
    // That it read it is in the audit log, once, and not in the news of the finding.
    const again = await agent.api.get(`/api/v1/evidence/${evidenceIds[0]}`);
    expect(await again.json()).toEqual(read);
    expect(read).not.toHaveProperty("audit");
    const { rows } = (await (await admin.get(`/api/activity?finding=${mine}&action=fetched_evidence`)).json()) as { rows: { token: { id: string } | null; metadata: object }[] };
    expect(rows).toEqual([expect.objectContaining({ metadata: expect.objectContaining({ what: "Counts them" }) })]);
    expect(JSON.stringify(await (await admin.get(`/api/findings/${mine}/activity`)).json())).not.toContain("fetched_evidence");
    expect((await use(agent.api, "update_evidence", { evidenceId: evidenceIds[0], caption: "Counts ten orders and stops" })).error).toBeUndefined();

    await page.goto(`/engagements/${engagement}/triage`);
    await page.locator(`[data-queue="${mine}"]`).click();
    await expect(page.getByText("Counts ten orders and stops").first()).toBeVisible();
    await expect(page.getByText("count_orders.py").first()).toBeVisible();

    // What a person added isn't the agent's to change.
    await admin.post(`/api/findings/${mine}/evidence`, { data: { kind: "note", body: "Seen by a person." } });
    const theirs = ((await use(agent.api, "get_finding", { findingId: mine })).value as { evidence: { id: string }[] }).evidence.find((e) => e.id !== evidenceIds[0])!.id;
    expect((await use(agent.api, "remove_evidence", { evidenceId: theirs })).error).toContain("only evidence that you added");
    expect((await use(agent.api, "remove_evidence", { evidenceId: evidenceIds[0] })).value).toMatchObject({ removed: true });
    const { changes } = (await use(agent.api, "list_changes", { findingId: mine })).value as { changes: { action: string; own?: boolean }[] };
    expect(changes.every((c) => !c.own)).toBe(true);
  } finally {
    if (mine) await admin.delete(`/api/findings/${mine}`);
    await admin.delete(`/api/agents/tokens/${agent.tokenId}`);
    await agent.api.dispose();
  }
});

test("a lead is kept until somebody is done with it, or makes a finding of it", async ({ page }) => {
  const [first, second] = [`The old API still answers ${Date.now()}`, `Uploads take SVG ${Date.now()}`];
  await page.goto(`/engagements/${engagement}/journal?view=leads`);
  for (const text of [first, second]) {
    await page.getByRole("textbox", { name: "New lead" }).fill(text);
    await page.getByRole("button", { name: "Add lead" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: text })).toBeVisible();
  }
  await expectNoHorizontalOverflow(page);
  const row = (text: string) => page.getByRole("listitem").filter({ hasText: text });
  await row(first).getByRole("button", { name: "Mark as done" }).click();
  await row(first).getByRole("textbox").fill("It is only the health check.");
  await row(first).getByRole("button", { name: "Mark as done" }).click();
  await expect(row(first)).toHaveCount(0);

  await row(second).getByRole("button", { name: "Create finding" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(second);
  await dialog.getByRole("button", { name: /^Create/ }).click();
  await expect(page).toHaveURL(/\/findings\/\w+$/);
  const made = page.url().split("/").pop()!;
  try {
    await page.goto(`/engagements/${engagement}/journal?view=leads`);
    await expect(row(second)).toHaveCount(0);
    await page.getByRole("radiogroup").getByText("Done", { exact: true }).click();
    await expect(row(first)).toContainText("It is only the health check.");
    await expect(row(second).getByRole("link")).toHaveAttribute("href", new RegExp(made));
  } finally {
    await admin.delete(`/api/findings/${made}`);
    const { items } = (await (await admin.get(`/api/engagements/${engagement}/notes?state=done`)).json()) as { items: { id: string; body: string }[] };
    for (const n of items.filter((i) => [first, second].includes(i.body))) await admin.delete(`/api/notes/${n.id}`);
  }
});

test("an import without anything new says so, and leaves no record", async () => {
  const host = `h${Date.now()}.shop.example:443`;
  const bring = async () => (await (await admin.post(`/api/engagements/${engagement}/imports`, { multipart: { file: { name: "scan.jsonl", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ "template-id": `t-${host}`, info: { name: `Old TLS on ${host}`, severity: "low" }, type: "ssl", host, "matched-at": host })) } } })).json()) as { batchId: string | null; created: number };
  const records = async () => ((await (await admin.get(`/api/engagements/${engagement}/notes?kind=import`)).json()) as { items: { id: string }[] }).items;
  const before = (await records()).length;
  const first = await bring();
  expect(first).toMatchObject({ created: 1, batchId: expect.any(String) });
  expect(await bring()).toMatchObject({ created: 0, batchId: null });
  const after = await records();
  expect(after).toHaveLength(before + 1);
  const { items } = (await (await admin.get(`/api/engagements/${engagement}/findings?state=triage`)).json()) as { items: { id: string; title: string }[] };
  for (const f of items.filter((i) => i.title.includes(host))) await admin.delete(`/api/findings/${f.id}`);
  await admin.delete(`/api/notes/${after[0]!.id}`);
});
