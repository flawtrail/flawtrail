import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type TestOptions } from "@flawtrail/plugin-kit/testing";
import type { Overview } from "../../shared/src/overview.ts";
import { ASTER, DAY, ORBIT } from "../../shared/test/provider.ts";
import { Instance, SITE, id, item, type Item } from "./instance.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

type Plugin = Awaited<ReturnType<typeof testPlugin>>;
const plugin = (snow: Instance, settings: Record<string, unknown> = {}, inventory: TestOptions["inventory"] = {}) =>
  testPlugin(folder, {
    settings: { site: `${SITE}/`, user: "flawtrail.cmdb", ...settings },
    secrets: { secret: "not-a-real-password" },
    person: { id: "ada", name: "Ada", managesPlugins: true },
    fetch: snow.answer,
    inventory: { customers: [ASTER], ...inventory },
  });
const servers = (...items: Item[]) => new Instance({ cmdb_ci_server: items });
const sync = (p: Plugin) => p.schedule("sync");
const overview = (p: Plugin) => p.call("overview") as Promise<Overview>;
/** Starts one and lets it run to its end. */
async function whole(p: Plugin) {
  await p.call("start");
  for (let turns = 0; p.seen.started.length && turns < 20; turns++) p.seen.started.pop(), await sync(p);
}
const assets = (p: Plugin) => p.seen.inventory.flatMap((r) => r.assets.map((a) => ({ customer: r.customer, ...a })));
const queries = (p: Plugin) => p.seen.requests.map((r) => new URL(r.url).searchParams.get("sysparm_query")!);
/** As if the last sync had been so many days earlier. */
function later(p: Plugin, days: number) {
  const s = [...p.seen.storage.values()].find((x) => x.key === "sync")!;
  s.value = Object.fromEntries(Object.entries(s.value as Record<string, unknown>).map(([k, v]) => [k, ["began", "ended", "rest", "good", "all"].includes(k) && typeof v === "number" ? v - days * DAY : v]));
}

describe("a configuration item", () => {
  it("becomes the address that it has, with who looks after it", async () => {
    const p = await plugin(servers(item(24)));
    await whole(p);
    const [asset] = assets(p);
    expect(asset).toMatchObject({
      customer: "aster", type: "ip", value: "10.42.16.24", externalId: id(24), seen: false, hostname: "srv-24.aster.internal", os: "Ubuntu 24.04", environment: "Production",
      owner: { person: "Ingrid Lund" }, team: { group: "Platform" },
    });
    expect(asset!.retired).toBeUndefined();
    // As people see it, but times as they are stored.
    expect(asset!.record).toMatchObject({ format: "servicenow.cmdb_ci/1", data: { support_group: "Platform", operational_status: "Operational", sys_class_name: "cmdb_ci_linux_server", sys_updated_on: "2026-06-01 08:00:00" } });
    expect(Object.keys(asset!.record!.data as object).filter((k) => k.includes(" "))).toEqual([]);
  });

  it("is a host by its name without an address, and what the settings say for its class", async () => {
    const snow = new Instance({ cmdb_ci_server: [item(1, { ip_address: "", fqdn: "", name: "build-1" })], cmdb_ci_appl: [item(2, { name: "Customer portal" })], u_checkout: [item(3, { ip_address: "", name: "Till 3, Oslo" })] });
    const p = await plugin(snow, { classes: "cmdb_ci_server\ncmdb_ci_appl\nu_checkout = device" });
    await whole(p);
    expect(assets(p).map((a) => [a.type, a.value, a.name])).toEqual([["host", "build-1", "build-1"], ["application", "Customer portal", "Customer portal"], ["device", "Till 3, Oslo", "Till 3, Oslo"]]);
  });

  it("asks for the fields that an administrator gave a place here, also through what a field points to", async () => {
    const p = await plugin(servers(item(1, { busines_criticality: ["1", "1 - most critical"], "owned_by.email": "ingrid@aster.example" })), {}, { fields: ["busines_criticality", "owned_by.email", "not a field!"] });
    await whole(p);
    const asked = new URL(p.seen.requests[0]!.url).searchParams.get("sysparm_fields")!.split(",");
    expect(asked).toEqual(expect.arrayContaining(["busines_criticality", "owned_by.email"]));
    expect(asked).not.toContain("not a field!");
    expect(assets(p)[0]!.record!.data).toMatchObject({ busines_criticality: "1 - most critical", "owned_by.email": "ingrid@aster.example" });
  });

  it("is retired when the settings say so, by what is stored or shown", async () => {
    const p = await plugin(servers(item(1, { operational_status: ["6", "Retired"] }), item(2, { install_status: ["7", "Nedlagt"] }), item(3, { life_cycle_stage: [id(700), "End of Life"] }), item(4)));
    await whole(p);
    expect(assets(p).map((a) => [a.value, !!a.retired])).toEqual([["10.42.16.1", true], ["10.42.16.2", true], ["10.42.16.3", true], ["10.42.16.4", false]]);
  });

  it("doesn't take an address away from another item that has it now", async () => {
    const p = await plugin(servers(item(1, { operational_status: ["6", "Retired"], ip_address: "10.42.16.9" }), item(2, { ip_address: "10.42.16.9" }), item(3, { operational_status: ["6", "Retired"] })));
    await whole(p);
    expect(assets(p).map((a) => [a.externalId, !!a.retired])).toEqual([[id(2), false], [id(3), true]]);
  });
});

describe("whose an item is", () => {
  const two = () => servers(item(1), item(2, { company: [id(801), "Orbit"] }), item(3, { company: [id(802), "Nobody we know"] }), item(4, { company: "" }));

  it("is the only customer's when just one was chosen", async () => {
    const p = await plugin(two());
    await whole(p);
    expect(assets(p).map((a) => a.customer)).toEqual(["aster", "aster", "aster", "aster"]);
  });

  it("has to be said when there are several, and nothing is guessed before", async () => {
    const p = await plugin(two(), {}, { customers: [ASTER, ORBIT] });
    await p.call("start");
    await expect(sync(p)).rejects.toThrow(/Say in the plugin's settings which company/);
    expect(p.seen.requests).toEqual([]);
    expect(await overview(p)).toMatchObject({ start: "", blocked: expect.stringContaining("Several customers were chosen") as string });
  });

  it("goes by the company, by its name or its sys_id, and leaves the others out", async () => {
    const p = await plugin(two(), { customers: `ASTER = Aster AS\n${id(801)} = Orbit AS` }, { customers: [ASTER, ORBIT] });
    await whole(p);
    expect(assets(p).map((a) => [a.customer, a.value])).toEqual([["aster", "10.42.16.1"], ["orbit", "10.42.16.2"]]);
    expect((await overview(p)).notes[0]).toBe("2 items left out: the company isn't in the plugin's settings, or isn't a customer that was chosen for this source. Such as Nobody we know, no company.");
  });

  it("isn't a customer that nobody approved, also when the settings name one", async () => {
    const p = await plugin(two(), { customers: "Aster = Aster AS\nOrbit = Orbit AS" });
    await whole(p);
    expect(assets(p).map((a) => a.customer)).toEqual(["aster"]);
  });
});

describe("a sync", () => {
  it("says how much it is, and reads nothing before somebody starts it", async () => {
    const p = await plugin(servers(...Array.from({ length: 600 }, (_, i) => item(i + 1, { ip_address: `10.42.${20 + Math.floor(i / 250)}.${(i % 250) + 1}` }))), {}, { everyMinutes: 1440 });
    const before = await overview(p);
    expect(before).toMatchObject({ status: "never", start: "Start the first sync", problem: "", blocked: "" });
    expect(before.next).toBe("A sync now reads 600 items in 1 class. It changes nothing in ServiceNow. By itself it reads what changed, and all of them once a week.");
    expect(before.table.rows).toEqual([["cmdb_ci_server", "Address or host", "600"]]);
    // It asked how many, and for one sys_id.
    expect(p.seen.requests).toHaveLength(1);
    await overview(p);
    expect(p.seen.requests).toHaveLength(1);
    await expect(sync(p)).rejects.toThrow(/start the first sync/);
    await sync(p);
    expect(p.seen.requests).toHaveLength(1);
    await whole(p);
    expect(new Set(assets(p).map((a) => a.externalId)).size).toBe(600);
    expect(await overview(p)).toMatchObject({ status: "done", results: "600 items read, 600 with something new" });
  });

  it("only reads", async () => {
    const p = await plugin(servers(item(1), item(2, { operational_status: ["6", "Retired"] })));
    await overview(p);
    await whole(p);
    expect(new Set(p.seen.requests.map((r) => r.method))).toEqual(new Set(["GET"]));
    expect(p.seen.requests.every((r) => r.secrets.join() === "secret" && r.body === null && r.url.startsWith(`${SITE}/api/now/table/cmdb_ci`))).toBe(true);
  });

  it("goes on after a page that is short because the account may not see some", async () => {
    const snow = servers(...Array.from({ length: 300 }, (_, i) => item(i + 1, { ip_address: "", fqdn: "" })));
    for (let n = 10; n < 240; n++) snow.hidden.add(id(n));
    const p = await plugin(snow);
    await whole(p);
    expect(assets(p)).toHaveLength(70);
  });

  it("reads what changed the next time, all of them again after a week, and all at once with other settings", async () => {
    const snow = servers(item(1), item(2));
    const p = await plugin(snow, {}, { everyMinutes: 1440 });
    await whole(p);
    later(p, 2);
    snow.tables.get("cmdb_ci_server")!.push(item(3, { sys_updated_on: new Date().toISOString().slice(0, 19).replace("T", " ") }));
    p.seen.inventory.length = 0;
    await sync(p);
    expect(queries(p).at(-2)).toMatch(/^sys_updated_on>=\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\^ORDERBYsys_id$/);
    expect(assets(p).map((a) => a.externalId)).toEqual([id(3)]);
    expect((await overview(p)).results).toBe("1 changed item read, 1 with something new");
    later(p, 6);
    p.seen.inventory.length = 0;
    await sync(p);
    expect(assets(p)).toHaveLength(3);
    later(p, 2);
    p.inventory.fields = ["busines_criticality"];
    p.seen.inventory.length = 0;
    await sync(p);
    expect(assets(p)).toHaveLength(3);
  });

  it("goes on where it was after trouble, and says what is wrong", async () => {
    const snow = new Instance({ cmdb_ci_server: [item(1)], cmdb_ci_netgear: [item(2)] });
    const p = await plugin(snow, { classes: "cmdb_ci_server\nu_missing\ncmdb_ci_netgear" });
    await p.call("start");
    await expect(sync(p)).rejects.toThrow(/ServiceNow has no class u_missing/);
    expect(assets(p)).toHaveLength(1);
    const asked = p.seen.requests.length;
    await sync(p);
    expect(p.seen.requests).toHaveLength(asked);
    snow.tables.set("u_missing", []);
    p.inventory.problem = "";
    await sync(p);
    expect(assets(p).map((a) => a.externalId)).toEqual([id(1), id(2)]);
    expect((await overview(p)).problem).toBe("");
  });

  it("stops when the pages don't follow each other, instead of going round for ever", async () => {
    const p = await testPlugin(folder, { settings: { site: SITE, user: "x" }, secrets: { secret: "x" }, inventory: { customers: [ASTER] }, fetch: () => ({ body: { result: [{ sys_id: { value: id(1), display_value: id(1) } }] } }) });
    await p.call("start");
    await expect(sync(p)).rejects.toThrow(/didn't answer with the next part/);
    expect(p.seen.requests).toHaveLength(2);
  });

  it("does nothing while the source is paused, and can be stopped", async () => {
    const p = await plugin(servers(item(1)), {}, { everyMinutes: 60 });
    await p.call("start");
    p.inventory.state = "paused";
    await sync(p);
    expect(await overview(p)).toMatchObject({ start: "", blocked: "This source is paused in the asset inventory, so nothing is asked." });
    expect(p.seen.requests).toEqual([]);
    p.inventory.state = "active";
    await p.call("stop");
    await sync(p);
    expect(p.seen.requests).toEqual([]);
  });
});

describe("what goes wrong", () => {
  it.each([
    [401, { error: { message: "User Not Authenticated", detail: "Required to provide Auth information" } }, /doesn't accept the user and password, or the API key.*User Not Authenticated/],
    [402, {}, /isn't included in what is paid for/],
    [403, { error: { message: "Insufficient rights to query records" } }, /may not read cmdb_ci_server.*Insufficient rights/],
    [429, {}, /getting too many requests. Try again in a minute/],
    [500, "", /answered with status 500/],
    [200, "<html>Your instance is hibernating</html>", /answers with a page instead of data/],
  ])("is said in words for status %i", async (status, body, words) => {
    const snow = servers(item(1));
    snow.broken = { status, body };
    const p = await plugin(snow);
    expect((await overview(p)).problem).toMatch(words);
    await p.call("start");
    await expect(sync(p)).rejects.toThrow(words);
    expect(await overview(p)).toMatchObject({ status: "waiting" });
  });

  it.each([
    [{ classes: "Linux Server" }, /isn't the name of a class/],
    [{ classes: "cmdb_ci_server = thing" }, /isn't something that a class can be/],
    [{ filter: "active=true^NQactive=false" }, /can't have \^NQ/],
    [{ user: "" }, /needs a user name/],
    [{ retired: "life cycle = 6" }, /isn't the name of a field/],
  ])("is said about the settings %o", async (settings, words) => {
    const p = await plugin(servers(item(1)), settings);
    expect((await overview(p)).problem).toMatch(words);
  });

  it("signs in with an API key too", async () => {
    const p = await plugin(servers(item(1)), { signIn: "key", user: "" });
    await whole(p);
    expect(assets(p)).toHaveLength(1);
  });
});
