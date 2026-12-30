import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeRequest, type FakeResponse, type TestOptions } from "@flawtrail/plugin-kit/testing";
import { ASTER, ORBIT, address, later, overview, setUp, start, target, told, type Plugin } from "../../shared/test/provider.ts";
import { answer, host, quiet } from "./fixtures.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

const ipOf = (r: FakeRequest) => new URL(r.url).pathname.split("/").at(-1)!;
const censys = (r: FakeRequest): FakeResponse => ({ body: answer(host(ipOf(r))) });
const plugin = (many = 2, o: TestOptions = {}, fetch = censys) => testPlugin(folder, setUp(many, fetch, o));
const sync = (p: Plugin) => p.schedule("sync");
/** Everything that was asked about, in order. */
const asked = (p: Plugin) => p.seen.requests.map(ipOf);

describe("asking Censys", () => {
  it("reads one host with the key, and the organisation when there is one", async () => {
    const p = await plugin(1, { settings: { organisation: "0e1a-example" } });
    expect(await p.action("lookUp", { assetId: "aster-1" })).toEqual({ message: "Updated 203.0.113.1 with what Censys has." });
    expect(p.seen.requests).toHaveLength(1);
    expect(p.seen.requests[0]).toMatchObject({ url: "https://api.platform.censys.io/v3/global/asset/host/203.0.113.1?organization_id=0e1a-example", method: "GET", secrets: ["apiKey"], body: null });
    expect(JSON.stringify(p.seen.requests)).not.toContain("not-a-real-key");
  });

  it("leaves the organisation out for a free account", async () => {
    const p = await plugin(1);
    await p.action("lookUp", { assetId: "aster-1" });
    expect(new URL(p.seen.requests[0]!.url).search).toBe("");
  });

  it.each([
    [401, { error: { code: 401, message: "Access credentials are invalid" } }, /doesn't accept the API key.*Settings → Plugins.*Censys says: Access credentials are invalid/],
    [402, { title: "Payment Required" }, /nothing left to pay for lookups/],
    [403, { title: "Forbidden", detail: "insufficient role" }, /plan or its role may not include it.*insufficient role/],
    [422, { detail: "organization_id is not a UUID" }, /can't use the organisation ID/],
    [429, { detail: "concurrency" }, /too many requests, or the number that comes with the plan is used up/],
    [500, "<html>", /answered with status 500/],
  ])("says what status %i means", async (status, body, words) => {
    const p = await plugin(1, {}, () => ({ status, body }));
    await expect(p.action("lookUp", { assetId: "aster-1" })).rejects.toThrow(words);
    expect(p.seen.inventory).toEqual([]);
  });

  it("says so when Censys knows nothing, or has nothing new to tell", async () => {
    const p = await plugin(1, {}, () => ({ status: 404, body: { title: "Not Found" } }));
    expect(await p.action("lookUp", { assetId: "aster-1" })).toEqual({ message: "Censys has nothing about 203.0.113.1." });
    expect(p.seen.inventory).toEqual([]);
  });
});

describe("Look up in Censys, on an asset", () => {
  it("isn't for a customer that nobody approved, and asks nothing then", async () => {
    const p = await plugin(0, { inventory: { targets: [target(1), target(2, ORBIT.id)] } });
    await expect(p.action("lookUp", { assetId: "orbit-2" })).rejects.toThrow(/isn't asked about this one/);
    p.inventory.state = "paused";
    await expect(p.action("lookUp", { assetId: "aster-1" })).rejects.toThrow(/isn't asked about this one/);
    expect(p.seen.requests).toEqual([]);
  });

  it("counts towards the day's limit", async () => {
    const p = await plugin(2, { settings: { perDay: 1 } });
    await p.action("lookUp", { assetId: "aster-1" });
    await expect(p.action("lookUp", { assetId: "aster-2" })).rejects.toThrow(/Today's lookups are used up: 1 at most/);
    expect(p.seen.requests).toHaveLength(1);
    expect((await overview(p)).numbers[2]).toEqual({ label: "Lookups today", value: "1 of 1" });
  });
});

describe("a sync", () => {
  it("says how many credits it will use, and asks nothing before somebody starts it", async () => {
    const p = await plugin(60, { inventory: { everyMinutes: 1440 } });
    const before = await overview(p);
    expect(before).toMatchObject({ status: "never", start: "Start the first sync", stop: "", blocked: "" });
    expect(before.next).toBe("A sync now looks up 60 addresses and uses 60 of your Censys credits. With at most 25 a day it is done in 3 days.");
    expect(before.table.rows).toEqual([["Aster AS", "60", "60"]]);
    // On the schedule it only says that it waits, and only once.
    await expect(sync(p)).rejects.toThrow(/start the first sync under Settings → Plugins → Censys → Lookups/);
    await sync(p);
    expect(p.seen.requests).toEqual([]);
  });

  it("stops at the day's limit and goes on the day after", async () => {
    const p = await plugin(60);
    await start(p);
    expect(p.seen.started).toEqual(["sync"]);
    await sync(p);
    expect(p.seen.requests).toHaveLength(25);
    expect(await overview(p)).toMatchObject({ status: "waiting", results: "25 addresses looked up, 25 with something new", stop: "Stop", start: "" });
    await sync(p);
    expect(p.seen.requests).toHaveLength(25);
    later(p, 1);
    await sync(p);
    later(p, 1);
    await sync(p);
    expect(new Set(asked(p)).size).toBe(60);
    expect(p.seen.requests).toHaveLength(60);
    expect(await overview(p)).toMatchObject({ status: "done", results: "60 addresses looked up, 60 with something new", problem: "" });
  });

  it("doesn't ask again before the answers are old, and then by itself when the source says how often", async () => {
    const p = await plugin(2, { inventory: { everyMinutes: 1440 } });
    await start(p);
    await sync(p);
    later(p, 5);
    await sync(p);
    expect(p.seen.requests).toHaveLength(2);
    expect((await overview(p)).next).toBe("Every address was looked up lately. There is nothing to do.");
    later(p, 26);
    await sync(p);
    expect(p.seen.requests).toHaveLength(4);
  });

  it("only runs when somebody starts it, when the source has no interval", async () => {
    const p = await plugin(1);
    await start(p);
    await sync(p);
    later(p, 100);
    await sync(p);
    expect(p.seen.requests).toHaveLength(1);
    expect((await overview(p)).often).toBe("It only runs when somebody starts it.");
  });

  it("looks an address up once when two customers have it, and tells each about their own", async () => {
    const p = await plugin(0, { inventory: { customers: [ASTER, ORBIT], targets: [target(1), target(1, ORBIT.id), target(2, ORBIT.id)] } });
    expect((await overview(p)).next).toContain("looks up 2 addresses and uses 2 of your Censys credits");
    await start(p);
    await sync(p);
    expect(asked(p).sort()).toEqual([address(1), address(2)]);
    expect(told(p).sort()).toEqual([["aster", address(1)], ["orbit", address(1)], ["orbit", address(2)]]);
  });

  it("looks up what came in later without asking about the rest again", async () => {
    const p = await plugin(2);
    await start(p);
    await sync(p);
    p.inventory.targets.push(target(3));
    expect((await overview(p)).next).toBe("A sync now looks up 1 address and uses one of your Censys credits.");
    await start(p);
    await sync(p);
    expect(asked(p)).toEqual([address(1), address(2), address(3)]);
  });

  it.each([401, 402, 403, 429])("stops at once on %i, says why, and tries again an hour later", async (status) => {
    let broken = true;
    const p = await plugin(5, {}, (r) => (broken && ipOf(r) === address(3) ? { status, body: {} } : censys(r)));
    await start(p);
    await expect(sync(p)).rejects.toThrow(/Censys/);
    const after = p.seen.requests.length;
    expect(told(p)).toHaveLength(2);
    expect(await overview(p)).toMatchObject({ status: "waiting", start: "Try again now", problem: expect.stringMatching(/Censys/) as string });
    await sync(p);
    expect(p.seen.requests).toHaveLength(after);
    // Try again, beside the source.
    p.inventory.problem = "";
    await expect(sync(p)).rejects.toThrow(/Censys/);
    broken = false;
    await start(p);
    await sync(p);
    expect(told(p)).toHaveLength(5);
    expect(await overview(p)).toMatchObject({ status: "done", problem: "" });
  });

  it("goes past one address that Censys has trouble with, and says so", async () => {
    const p = await plugin(3, {}, (r) => (ipOf(r) === address(2) ? { status: 500, body: {} } : censys(r)));
    await start(p);
    await sync(p);
    expect(told(p).map(([, ip]) => ip)).toEqual([address(1), address(3)]);
    expect(await overview(p)).toMatchObject({ status: "done", problem: "Censys gave no answer about 1 address. The next sync asks again." });
  });

  it("gives up when nothing answers, instead of spending everything on it", async () => {
    const p = await plugin(80, { settings: { perDay: 1000 } }, () => ({ status: 500, body: {} }));
    await start(p);
    await expect(sync(p)).rejects.toThrow(/status 500/);
    expect(p.seen.requests).toHaveLength(20);
  });

  it("asks nothing while the source is paused or has no customer", async () => {
    const p = await plugin(2);
    await start(p);
    p.inventory.state = "paused";
    await sync(p);
    expect(await overview(p)).toMatchObject({ start: "", blocked: "This source is paused in the asset inventory, so nothing is asked." });
    p.inventory.state = "active";
    p.inventory.customers = [];
    await sync(p);
    expect((await overview(p)).blocked).toMatch(/No customer has been chosen/);
    expect(p.seen.requests).toEqual([]);
  });

  it("can be stopped", async () => {
    const p = await plugin(60, { inventory: { everyMinutes: 1440 } });
    await start(p);
    await sync(p);
    await p.call("stop");
    later(p, 40);
    await sync(p);
    expect(p.seen.requests).toHaveLength(25);
    expect(await overview(p)).toMatchObject({ status: "done", start: "Sync now", stop: "" });
  });

  it("goes on in another turn when there are many", async () => {
    const p = await plugin(100, { settings: { perDay: 1000 } });
    await start(p);
    await sync(p);
    expect(p.seen.requests).toHaveLength(90);
    expect(p.seen.started).toEqual(["sync", "sync"]);
    await sync(p);
    expect(p.seen.requests).toHaveLength(100);
    expect(new Set(asked(p)).size).toBe(100);
  });

  it("counts what the administrator can't open, without saying whose it is", async () => {
    const p = await plugin(1, { inventory: { hidden: 2 } });
    expect((await overview(p)).notes).toEqual(["2 customers whose inventory you can't open aren't counted here. A sync looks up their addresses too."]);
  });

  it("tells what nothing answers on as such", async () => {
    const p = await plugin(1, {}, (r) => ({ body: answer(quiet(ipOf(r))) }));
    await start(p);
    await sync(p);
    expect(p.seen.inventory[0]!.assets[0]).toMatchObject({ value: address(1), seen: false });
  });
});

describe("a file from Censys", () => {
  it("gives assets, and no findings", async () => {
    const p = await plugin(0);
    const r = await p.import("export", "hosts.json", JSON.stringify([host("203.0.113.1"), host("203.0.113.2")]));
    expect(r.issues).toEqual([]);
    expect(r.assets!.map((a) => a.value)).toEqual(["203.0.113.1", "203.0.113.2"]);
    expect(p.seen.requests).toEqual([]);
  });
  it("says what to bring when there is nothing in it", async () => {
    const p = await plugin(0);
    await expect(p.import("export", "x.json", "{}")).rejects.toThrow(/no Censys host in this file/);
  });
});

