import { createServer } from "node:http";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { usualRules, type AssetReport } from "@flawtrail/core/inventory";
import { closeDb, there } from "@flawtrail/db";
import { addInventoryDefaults, byHand, sourceFor, takeIn } from "@flawtrail/db/inventory";
import { runInventoryBulk } from "../../worker/src/inventory-bulk";
import { testDatabase } from "../../worker/test/database";

// Changing all that a list shows, also when that is more than anybody waits for: the worker asks for one part after the
// other. Over the endpoints, against a real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_web_inv_bulk_test");
const { account, ask, emptied, told } = await import("./endpoints");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!process.env.TEST_DATABASE_URL)("changing many assets", () => {
  let aster: string;
  const MANY = 4100;
  const address = (i: number) => `10.42.${i >> 8}.${i & 255}`;
  const give = async (assets: AssetReport[], customerId = aster) => takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap", usualRules("import")), customerId, assets });
  const fill = (from: number, to: number, more: (i: number) => Partial<AssetReport> = () => ({})) => give(Array.from({ length: to - from }, (_, i): AssetReport => ({ type: "ip", value: address(from + i), ...more(from + i) })));
  const all = (filters: object = {}) => ({ customer: aster, filters: { kind: "hosts", ...filters } });
  const tags = (target: object, change: object, as = "ada") => ask("inventory/tags.post", { as, body: { target, ...change } });
  const state = (target: object, to: string, as = "ada") => ask("inventory/state.post", { as, body: { target, state: to } });
  const count = async (rule: Parameters<typeof db.InventoryAsset.where>[0]) => (await db.InventoryAsset.where({ customerId: aster }).where(rule).select("id").all()).length;
  const tagged = async (tag: string) => (await db.InventoryAsset.where({ customerId: aster }).select("tags").all()).filter((a) => a.tags.includes(tag)).length;
  const far = (id: string, as = "ada") => ask("inventory/bulk/[id]/index.get", { as, id });
  /** What the worker does when it takes the job. */
  const claim = (id: string) => db.Job.where({ id }).updateFirst({ status: "running" });
  const next = async (id: string) => (await import("../server/utils/inventory/targets")).nextPart(id);

  beforeEach(async () => {
    await emptied();
    await addInventoryDefaults(db);
    await db.Role.create({ id: "team", key: "team", name: "Team", permissions: ["inventory.view", "inventory.view_all", "inventory.edit"] });
    for (const id of ["ada", "bo"]) await db.User.create({ id, email: `${id}@example.com`, name: id, roleId: "team" });
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    await byHand(db);
  });
  afterAll(async () => closeDb());

  it("says beforehand how many each part of it is for", async () => {
    await give([{ type: "ip", value: "10.42.0.1", tags: ["PCI"] }, { type: "ip", value: "10.42.0.2", tags: ["pci", "Old"] }, { type: "ip", value: "10.42.0.3" }]);
    const would = { add: [{ tag: "Pci", count: 1 }, { tag: "Office", count: 3 }], remove: [{ tag: "old", count: 1 }, { tag: "Nobody", count: 0 }], changes: 3, stays: 0, job: null };
    expect(await tags(all(), { add: ["Pci", "Office"], remove: ["old", "Nobody"], preview: true })).toEqual(would);
    expect(await tags(all(), { add: ["PCI"], preview: true })).toMatchObject({ add: [{ tag: "PCI", count: 1 }], changes: 1, stays: 2 });
    expect(told).not.toHaveBeenCalled();
    // PCI and pci are one tag, so who has the one keeps it.
    expect(await tags(all(), { add: ["Pci", "Office"], remove: ["old", "Nobody"] })).toEqual(would);
    expect((await db.InventoryAsset.where({ customerId: aster }).orderBy((a) => a.key.asc()).select("tags").all()).map((a) => a.tags.toSorted())).toEqual([["Office", "PCI"], ["Office", "pci"], ["Office", "Pci"]]);
    expect(told).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ action: "tagged_assets", entityId: null, metadata: { name: "3 assets", count: 3, assets: ["10.42.0.1", "10.42.0.2", "10.42.0.3"], added: ["Pci", "Office"], removed: ["old", "Nobody"] } }));
    // Again, there is nothing to do and nothing to tell.
    expect(await tags(all(), { add: ["Office"] })).toMatchObject({ changes: 0, stays: 3 });
    expect(await state(all(), "active")).toEqual({ changes: 0, job: null });
    expect(told).toHaveBeenCalledOnce();
    expect(await tags(all(), {})).toMatchObject({ changes: 0 });
    await expect(tags(all({ q: "10.99" }), { add: ["Office"] })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("is done part by part when there are thousands, and only to those that were meant", async () => {
    const orbit = (await db.Customer.create({ key: "ORBIT", name: "Orbit AS" })).id;
    await give([{ type: "ip", value: address(0) }], orbit);
    await fill(0, MANY, (i) => ({ tags: i % 2 ? ["Odd"] : [] }));
    const { job, changes } = await tags(all(), { add: ["Office"], remove: ["Odd"] });
    expect(changes).toBe(MANY);
    expect(await tagged("Office")).toBe(0);
    expect(await far(job)).toEqual({ id: job, change: { add: ["Office"], remove: ["Odd"] }, state: "working", done: 0, total: MANY });
    // Pressed twice, it is one job, and one line in the audit log.
    expect((await tags(all(), { add: ["Office"], remove: ["Odd"] })).job).toBe(job);
    expect(told).toHaveBeenCalledOnce();
    expect((await ask("inventory/place.get", { as: "ada", query: { customer: aster } })).working).toHaveLength(1);
    // Nobody else hears of it, and it isn't in another customer's inventory.
    await expect(far(job, "bo")).rejects.toMatchObject({ statusCode: 404 });
    expect((await ask("inventory/place.get", { as: "bo", query: { customer: aster } })).working).toEqual([]);
    expect((await ask("inventory/place.get", { as: "ada", query: { customer: orbit } })).working).toEqual([]);

    // It waits for the worker. Nothing goes on before.
    expect(await next(job)).toMatchObject({ more: false });
    expect(await tagged("Office")).toBe(0);
    await claim(job);
    await new Promise((r) => setTimeout(r, 5));
    await give([{ type: "ip", value: "10.43.0.1" }]);
    expect(await next(job)).toMatchObject({ more: true, far: { done: 2000 } });
    expect(await far(job)).toMatchObject({ state: "working", done: 2000 });
    expect(await tagged("Office")).toBe(2000);
    expect(await next(job)).toMatchObject({ more: true, far: { done: 4000 } });
    expect(await next(job)).toMatchObject({ more: false, far: { done: MANY } });
    expect([await tagged("Office"), await tagged("Odd")]).toEqual([MANY, 0]);
    // One that came later wasn't meant, and neither was the other customer's.
    expect(there(await db.InventoryAsset.where({ customerId: aster, key: "10.43.0.1" }).first()).tags).toEqual([]);
    expect(there(await db.InventoryAsset.where({ customerId: orbit }).first()).tags).toEqual([]);
    expect((await db.InventoryChange.where({ customerId: aster, byId: "ada" }).select("assetId").all()).length).toBe(MANY);
  });

  it("goes through a list that gets shorter meanwhile", async () => {
    await fill(0, MANY);
    const { job } = await state(all(), "archived");
    await claim(job);
    while ((await next(job)).more);
    expect(await count((a) => a.state.eq("archived"))).toBe(MANY);
    expect(await far(job)).toMatchObject({ done: MANY, change: { state: "archived" } });
    expect(await ask("inventory/assets/index.get", { as: "ada", query: { customer: aster, kind: "hosts" } })).toMatchObject({ total: 0 });
  });

  it("can be stopped, and stops by itself for whoever may not do it any more", async () => {
    await fill(0, MANY);
    const first = (await tags(all(), { add: ["Office"] })).job;
    await claim(first);
    await next(first);
    await expect(ask("inventory/bulk/[id]/index.delete", { as: "bo", id: first })).rejects.toMatchObject({ statusCode: 404 });
    expect(await ask("inventory/bulk/[id]/index.delete", { as: "ada", id: first })).toMatchObject({ state: "stopped", done: 2000 });
    expect(await next(first)).toMatchObject({ more: false });
    expect(await tagged("Office")).toBe(2000);
    // The rest, later: those that have it already aren't counted again.
    const { job, changes } = await tags(all(), { add: ["Office"] });
    expect(changes).toBe(MANY - 2000);
    await claim(job);
    await db.Role.where({ id: "team" }).updateFirst({ permissions: ["inventory.view", "inventory.view_all"] });
    const { more, far: ended } = await next(job);
    expect([more, ended]).toEqual([false, { done: 0, last: "", ended: "refused" }]);
    expect(await tagged("Office")).toBe(2000);
    await db.Job.where({ id: job }).updateFirst({ status: "done", result: { ...ended } });
    expect(await far(job)).toMatchObject({ state: "failed", done: 0 });
    // Neither may an account that was closed.
    await db.Role.where({ id: "team" }).updateFirst({ permissions: ["inventory.view", "inventory.view_all", "inventory.edit"] });
    const last = (await tags(all(), { add: ["Office"] })).job;
    await claim(last);
    await db.User.where({ id: "ada" }).updateFirst({ isActive: false });
    expect(await next(last)).toMatchObject({ more: false, far: { ended: "refused" } });
  });

  it("goes on where it was when the web app was away for a moment", async () => {
    await fill(0, MANY);
    const { job } = await state(all(), "archived");
    await claim(job);
    const handler = (await import("../server/api/inventory/bulk/[id]/next.post")).default as unknown as (e: object) => Promise<unknown>;
    vi.stubGlobal("getHeader", (e: { headers: Record<string, string> }, name: string) => e.headers[name]);
    let asked = 0;
    const server = createServer(async (req, res) => {
      const answer = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      // The second time nothing happens, and the third the answer gets lost on its way.
      const turn = ++asked;
      if (turn === 2) return answer(502, {});
      const said = await handler({ id: decodeURIComponent(req.url!.split("/").at(-2)!), headers: req.headers }).catch((e: { statusCode: number }) => e);
      if (turn === 3) return req.socket.destroy();
      answer((said as { statusCode?: number }).statusCode ?? 200, said);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      expect(await runInventoryBulk(origin, { id: job }, 1)).toMatchObject({ done: MANY });
      expect(asked).toBe(4);
      expect(await count((a) => a.state.eq("archived"))).toBe(MANY);
      // One line each in the history, however often it was asked for.
      expect((await db.InventoryChange.where({ customerId: aster, kind: "state" }).select("id").all()).length).toBe(MANY);
      // Another job has another key, and one that is gone ends at once.
      await expect(handler({ id: job, headers: {} })).rejects.toMatchObject({ statusCode: 401 });
      await expect(runInventoryBulk(origin, { id: "gone" }, 1)).rejects.toThrow("404");
    } finally {
      server.close();
    }
  });

  it("isn't for somebody who only reads", async () => {
    await db.Role.create({ id: "reads", key: "reads", name: "Reads", permissions: ["inventory.view", "inventory.view_all"] });
    await db.User.create({ id: "cy", email: "cy@example.com", name: "Cy", roleId: "reads" });
    await fill(0, 3);
    await expect(tags(all(), { add: ["Office"], preview: true }, "cy")).rejects.toMatchObject({ statusCode: 403 });
    await expect(state(all(), "archived", "cy")).rejects.toMatchObject({ statusCode: 403 });
    expect((await account("cy")).id).toBe("cy");
  });
});
