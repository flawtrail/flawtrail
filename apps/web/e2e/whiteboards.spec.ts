import type { APIRequestContext } from "@playwright/test";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { agentWith, rpc, use } from "./agent-helpers";
import { apiAs, engagementIds } from "./helpers";
import { installBundled, installFile, pluginFile, remove } from "./plugin-helpers";

const url = "/api/plugins/whiteboards/documents/default";
const content = { elements: [], files: {}, background: "#ffffff" };
let admin: APIRequestContext;
let installed = false;
const created = new Set<string>();

test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  const plugins = await (await admin.get("/api/plugins")).json();
  if (!plugins.installed.some((p: { id: string }) => p.id === "whiteboards")) {
    await installBundled(admin, "whiteboards");
    installed = true;
  }
});
test.afterEach(async () => {
  for (const id of created) {
    const board = await admin.get(url + "/" + id);
    if (board.ok()) await admin.delete(url + "/" + id + "?revision=" + (await board.json()).revision);
  }
  created.clear();
});
test.afterAll(async () => {
  if (installed) await remove(admin, "whiteboards");
  await admin.dispose();
});

test("paged document search restricts the scope before paginating and keeps destinations available", async () => {
  const { places } = await (await admin.get(url + "?placePage=1")).json();
  const customers = places.filter((p: { kind: string }) => p.kind === "customer");
  expect(customers.length).toBeGreaterThanOrEqual(2);
  const prefix = "Gallery " + Date.now();
  for (let i = 0; i < 32; i++) {
    const owner = customers[i === 31 ? 1 : 0];
    const response = await admin.post(url, { data: { owner, title: prefix + " " + i, content } });
    expect(response.ok()).toBe(true);
    created.add((await response.json()).id);
  }
  const list = async (page: number, search = prefix) => (await admin.get(url, {
    params: { page, customer: customers[0].id, kind: "customer", search },
  })).json();
  const first = await list(1), second = await list(2);
  expect(first.more).toBe(true);
  expect(first.items).toHaveLength(30);
  expect(first.places).toHaveLength(1);
  expect(second.more).toBe(false);
  expect(new Set([...first.items, ...second.items].map(b => b.id)).size).toBe(31);
  expect((await list(1, prefix + " 31")).items).toEqual([]);
  expect((await list(1, prefix + " 30")).items).toHaveLength(1);
});

test("customer boards stay private, copies are independent and stale saves are rejected", async ({ playwright, baseURL }) => {
  const owner = await apiAs(playwright, baseURL!, "owner");
  const { places } = await (await admin.get(url)).json() as { places: { kind: string; id: string; writable: boolean; customerId: string | null }[] };
  const target = places.find(p => p.kind === "engagement" && p.customerId && p.writable)!;
  const other = places.find(p => p.kind === "customer" && p.id !== target.customerId)!;
  const board = await admin.post(url, { data: { title: "Original", content, owner: { kind: "customer", id: target.customerId } } });
  expect(board.ok()).toBe(true);
  const { id } = await board.json();
  created.add(id);
  const path = url + "/" + id;
  try {
    for (const suffix of ["", "/history", "/links", "/thumbnail"]) {
      expect([403, 404]).toContain((await owner.get(path + suffix)).status());
    }
    const copy = { title: "Working copy", copy: id };
    expect((await admin.post(url, { data: { ...copy, owner: other } })).status()).toBe(403);
    const response = await admin.post(url, { data: { ...copy, owner: target } });
    expect(response.ok()).toBe(true);
    const duplicate = (await response.json()).id;
    created.add(duplicate);
    const body = { revision: 1, title: "Updated", preview: "", content };
    expect((await admin.put(path, { data: body })).ok()).toBe(true);
    expect((await admin.put(path, { data: body })).status()).toBe(409);
    expect((await admin.delete(path + "?revision=1")).status()).toBe(409);
    expect(await (await admin.get(path + "/history")).json()).toMatchObject([{ revision: 1, title: "Original" }]);
    expect(await (await admin.get(url + "/" + duplicate)).json()).toMatchObject({ revision: 1, title: copy.title });
  } finally { await owner.dispose(); }
});

test("draw, autosave, reopen and restore on the local canvas", async ({ page, baseURL }) => {
  test.setTimeout(100_000);
  const remote = new Set<string>();
  page.on("request", r => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(baseURL!).origin) remote.add(new URL(r.url()).origin);
  });
  const frame = page.frameLocator('iframe[src*="/api/plugins/whiteboards/views/boards"]');
  await page.goto("/plugins/whiteboards/boards");
  const click = (name: string) => frame.getByRole("button", { name, exact: true }).first().click();
  await expect(frame.owner()).toHaveAttribute("sandbox", "allow-scripts");
  await click("New whiteboard");
  const name = "Services " + Date.now();
  await frame.getByPlaceholder("Untitled whiteboard").fill(name);
  await frame.locator("#create-whiteboard select").selectOption({ index: 1 });
  await click("Service map");
  await click("Create whiteboard");
  await page.waitForURL(/at=/, { timeout: 30000 });
  const id = new URL(page.url()).searchParams.get("at")!;
  created.add(id);
  await frame.getByRole("button", { name: "Shape library", exact: true }).waitFor({ timeout: 30000 });
  await expectNoHorizontalOverflow(page);
  const get = async () => (await admin.get(url + "/" + id)).json();
  const count = (await get()).content.elements.length;
  await click("Shape library");
  await click("Firewall");
  await expect.poll(async () => (await get()).content.elements.length).toBeGreaterThan(count);
  await frame.getByLabel("Whiteboard name").fill(name + " edited");
  // Browser Back must flush even within the autosave delay.
  await page.goBack();
  await click(name + " edited");
  await click("Version history");
  await frame.getByRole("button", { name: "Restore" }).last().click();
  await expect.poll(async () => (await get()).title).toBe(name);
  expect((await get()).content.elements.length).toBe(count);
  await click("Back to whiteboards");
  await expectNoHorizontalOverflow(page);
  expect([...remote]).toEqual([]);
});

test("a second editor receives saved changes without reloading", async ({ page }) => {
  const { places } = await (await admin.get(url)).json();
  const owner = places.find((p: { writable: boolean }) => p.writable);
  const { id } = await (await admin.post(url, { data: { owner, title: "Shared", content } })).json();
  created.add(id);
  const frame = page.frameLocator('iframe[src*="/api/plugins/whiteboards/views/boards"]');
  await page.goto("/plugins/whiteboards/boards?at=" + id);
  await expect(frame.getByLabel("Whiteboard name")).toHaveValue("Shared");
  const edit = { revision: 1, title: "Updated elsewhere", preview: "", content };
  expect((await admin.put(url + "/" + id, { data: edit })).ok()).toBe(true);
  await expect(frame.getByLabel("Whiteboard name")).toHaveValue(edit.title);
  await frame.getByRole("button", { name: "Back to whiteboards" }).click();
});

test("MCP lists only authorized board metadata and respects revocation", async ({ playwright, baseURL }) => {
  const agent = await agentWith(playwright, baseURL!, admin, "read");
  const names = async () => (await rpc<{ tools: { name: string }[] }>(agent.api, "tools/list")).tools.map(t => t.name);
  const toggle = async (agentTools: boolean) => expect((await admin.patch("/api/plugins/whiteboards", { data: { agentTools } })).ok()).toBe(true);
  const previous = (await names()).includes("whiteboards_list_boards");
  try {
    await toggle(true);
    expect(await names()).toEqual(expect.arrayContaining(["whiteboards_list_boards", "whiteboards_finding_boards"]));
    const ids = await engagementIds(admin);
    const engagement = ids["PT-26-016"]!;
    const { findings } = await (await agent.api.get("/api/v1/engagements/" + engagement)).json();
    const finding = findings[0].id;
    for (const [kind, id, tool] of [["engagement", engagement, "list_boards"], ["finding", finding, "finding_boards"]] as const) {
      const r = await admin.post(url, { data: { owner: { kind, id }, title: "Team map", content } });
      expect(r.ok(), await r.text()).toBe(true);
      const { id: document } = await r.json();
      created.add(document);
      const answer = await use(agent.api, "whiteboards_" + tool, { [kind]: id });
      expect(answer.error).toBeFalsy();
      expect(answer.value?.boards).toContainEqual({ id: document, revision: 1, title: "Team map", href: "/plugins/whiteboards/boards?at=" + document });
      expect((await agent.api.get(url + "/" + document)).ok()).toBe(false);
    }
    expect((await use(agent.api, "whiteboards_list_boards", { engagement: ids["PT-26-014"] })).error).toBeTruthy();
    await toggle(false);
    expect(await names()).not.toContain("whiteboards_list_boards");
  } finally {
    await toggle(previous);
    await admin.delete("/api/agents/tokens/" + agent.tokenId);
    await agent.api.dispose();
  }
});

test("insert a reviewed snapshot in a report and refresh it explicitly", async ({ page }) => {
  test.setTimeout(90_000);
  const made = await admin.post("/api/engagements", { data: { title: "Snapshot " + Date.now(), type: "web_app" } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id } = await made.json();
  try {
    for (const status of ["active", "reporting"]) expect((await admin.post("/api/engagements/" + id + "/status", { data: { status } })).ok()).toBe(true);
    const name = "Report diagram " + Date.now();
    const frame = page.frameLocator('iframe[src*="/api/plugins/whiteboards/views/diagrams"]');
    await page.goto("/engagements/" + id + "/plugins/whiteboards/diagrams");
    await frame.getByRole("button", { name: "New whiteboard" }).click();
    await frame.getByPlaceholder("Untitled whiteboard").fill(name);
    await frame.getByRole("button", { name: "Network", exact: true }).click();
    await frame.getByRole("button", { name: "Create whiteboard" }).click();
    await page.waitForURL(/at=/);
    const source = new URL(page.url()).searchParams.get("at")!;
    await page.goto("/engagements/" + id + "/report");
    const section = page.getByRole("region", { name: "Scope and approach", exact: true }).locator(".ProseMirror");
    await expect(section).toHaveAttribute("contenteditable", "true");
    await section.click();
    await page.getByRole("button", { name: "More report actions" }).click();
    await page.getByText("Insert whiteboard", { exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Insert whiteboard" });
    await dialog.frameLocator("iframe").getByRole("button", { name }).click();
    await expect(dialog.getByRole("img", { name })).toBeVisible();
    await expect(section.locator("figure")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Insert whiteboard" }).click();
    await expect(dialog).not.toBeVisible();
    const figure = section.locator("figure").first();
    await expect(figure).toBeVisible();
    await figure.click();
    await expect(page.getByRole("link", { name: /Edit source/ }).first()).toHaveAttribute("href", "/plugins/whiteboards/boards?at=" + source);
    await page.getByRole("button", { name: "Refresh snapshot" }).first().click();
    await expect(dialog.getByRole("img", { name })).toBeVisible();
    await dialog.getByRole("button", { name: "Refresh snapshot" }).click();
    await expect(dialog).not.toBeVisible();
    await expect(section.locator("figure")).toHaveCount(1);
    await page.goto("/");
  } finally {
    await admin.delete("/api/engagements/" + id);
  }
});

test("two installed plugins and two collections never share records", async ({ page }) => {
  const filesWere = (await (await admin.get("/api/plugins")).json()).policy.files;
  const plugin = "project-notes";
  const endpoint = "/api/plugins/" + plugin + "/documents/";
  const { places } = await (await admin.get(url)).json();
  const owner = places.find((p: { kind: string; writable: boolean }) => p.kind === "engagement" && p.writable);
  const file = pluginFile({
    id: plugin, permissions: ["read:documents", "write:documents", "read:engagements"],
    views: [{ id: "notes", place: "sidebar", title: "Project notes" }],
    collections: ["default", "internal"].map(id => ({ id, fields: { note: "string" }, owners: ["engagement"] })),
  }, "{}", { notes: { html: "<output></output>", css: "", script:
    'const rows = await flawtrail.documents("default", "list"); document.querySelector("output").textContent = rows.items.map(r => r.title).join(", ");' } });
  await admin.patch("/api/plugins/policy", { data: { files: true } });
  try {
    await installFile(admin, file);
    await admin.patch("/api/plugins/" + plugin, { data: { enabled: true } });
    const data = { owner, title: "Private note", content: { note: "Saved" } };
    const result = await admin.post(endpoint + "default", { data });
    expect(result.ok(), await result.text()).toBe(true);
    const { id } = await result.json();
    await page.goto("/plugins/project-notes/notes");
    const frame = page.frameLocator('iframe[src*="/api/plugins/project-notes/views/notes"]');
    await expect(frame.locator("output")).toHaveText("Private note");
    for (const other of [endpoint + "internal", endpoint + "unknown", url]) {
      expect((await admin.get(other + "/" + id)).status()).toBe(404);
      expect((await admin.delete(other + "/" + id + "?revision=1")).status()).toBe(404);
      expect((await admin.post(other, { data: { owner, title: "Copy", copy: id } })).status()).toBe(404);
    }
    expect((await admin.post(endpoint + "default", { data: { ...data, content: { note: 42 } } })).status()).toBe(400);
    expect((await admin.post(endpoint + "default", { data: { ...data, owner: { id: owner.customerId, kind: "customer" } } })).ok()).toBe(false);
    expect((await admin.get(endpoint + "default/" + id + "/history")).status()).toBe(404);
    await admin.patch("/api/plugins/" + plugin, { data: { enabled: false } });
    expect((await admin.get(endpoint + "default/" + id)).status()).toBe(404);
  } finally {
    await remove(admin, plugin);
    await admin.patch("/api/plugins/policy", { data: { files: filesWere } });
  }
});
