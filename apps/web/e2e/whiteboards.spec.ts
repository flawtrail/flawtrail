import type { APIRequestContext } from "@playwright/test";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs } from "./helpers";
import { installBundled, remove } from "./plugin-helpers";

const url = "/api/whiteboards";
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

test("customer boards stay private, copies are independent and stale saves are rejected", async ({ playwright, baseURL }) => {
  const owner = await apiAs(playwright, baseURL!, "owner");
  const { places } = await (await admin.get(url)).json() as { places: { kind: string; id: string; writable: boolean; customerId: string | null }[] };
  const target = places.find(p => p.kind === "engagement" && p.customerId && p.writable)!;
  const other = places.find(p => p.kind === "customer" && p.id !== target.customerId)!;
  const board = await admin.post(url, { data: { title: "Original", owner: { kind: "customer", id: target.customerId } } });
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
    const body = { revision: 1, title: "Updated", preview: "", scene: { elements: [], files: {}, background: "#ffffff" } };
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
  await page.goto("/plugins/whiteboards/boards");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
  await click("New whiteboard");
  const name = "Services " + Date.now();
  await page.getByPlaceholder("Untitled whiteboard").fill(name);
  await page.locator("#create-whiteboard select").selectOption({ index: 1 });
  await click("Service map");
  await click("Create whiteboard");
  await page.waitForURL(/board=/, { timeout: 30000 });
  const id = new URL(page.url()).searchParams.get("board")!;
  created.add(id);
  await page.getByRole("button", { name: "Shape library", exact: true }).waitFor({ timeout: 30000 });
  await expectNoHorizontalOverflow(page);
  const get = async () => (await admin.get(url + "/" + id)).json();
  const count = (await get()).content.elements.length;
  await click("Shape library");
  await click("Firewall");
  await expect.poll(async () => (await get()).content.elements.length).toBeGreaterThan(count);
  await page.getByLabel("Whiteboard name").fill(name + " edited");
  await click("Back to whiteboards");
  await click(name + " edited");
  await click("Version history");
  await page.getByRole("button", { name: "Restore" }).last().click();
  await expect.poll(async () => (await get()).title).toBe(name);
  expect((await get()).content.elements.length).toBe(count);
  await click("Back to whiteboards");
  await expectNoHorizontalOverflow(page);
  expect([...remote]).toEqual([]);
});

test("a second editor receives saved changes without reloading", async ({ page }) => {
  const { places } = await (await admin.get(url)).json();
  const owner = places.find((p: { writable: boolean }) => p.writable);
  const { id } = await (await admin.post(url, { data: { owner, title: "Shared" } })).json();
  created.add(id);
  await page.goto("/plugins/whiteboards/boards?board=" + id);
  await expect(page.getByLabel("Whiteboard name")).toHaveValue("Shared");
  const scene = { elements: [], files: {}, background: "#ffffff" };
  const edit = { revision: 1, title: "Updated elsewhere", preview: "", scene };
  expect((await admin.put(url + "/" + id, { data: edit })).ok()).toBe(true);
  await expect(page.getByLabel("Whiteboard name")).toHaveValue(edit.title);
  await page.getByRole("button", { name: "Back to whiteboards" }).click();
});
