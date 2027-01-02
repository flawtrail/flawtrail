import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildPlugin } from "../src/build.ts";
import { manifestSchema } from "../src/manifest.ts";
import { closeSandboxes, testPlugin, type TestOptions } from "../src/testing.ts";

// What a plugin can do with the asset inventory, and a key that a system only
// takes in the address.

const base = { id: "registry", name: "Registry", version: "1.0.0", api: 1, description: "Looks addresses up.", publisher: "Someone", license: "MIT" };
const manifest = { ...base, permissions: ["read:inventory", "write:inventory"], hosts: ["registry.example"], settings: [{ key: "token", label: "Key", type: "secret" }], schedules: [{ id: "look", label: "Look up", every: "15m" }] };
const says = (extra: Record<string, unknown>) => manifestSchema.safeParse({ ...base, ...extra }).error?.issues.map((i) => i.message).join(" ") ?? "accepted";

const folders: string[] = [];
function folder(code: string, m: object = manifest) {
  const dir = mkdtempSync(join(import.meta.dirname, "tmp-inventory-"));
  folders.push(dir);
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "plugin.json"), JSON.stringify(m));
  writeFileSync(join(dir, "src/server.ts"), code);
  return dir;
}
afterAll(async () => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  await closeSandboxes();
});

const inventory: TestOptions["inventory"] = {
  everyMinutes: 60,
  customers: [{ id: "aster", name: "Aster AS" }, { id: "own", name: "Nordlys" }],
  targets: [
    { id: "a1", type: "ip", value: "192.0.2.10", customer: "aster" },
    { id: "a2", type: "ip", value: "192.0.2.11", customer: "own" },
    { id: "a3", type: "domain", value: "aster.example", customer: "aster" },
    { id: "a4", type: "ip", value: "198.51.100.4", customer: "orbit" },
  ],
};

describe("the example in the docs", () => {
  const docs = readFileSync(join(import.meta.dirname, "../../../docs/PLUGIN-DEVELOPMENT.md"), "utf8");
  const code = /```ts\r?\n((?:(?!```)[\s\S])*inventory\.targets[\s\S]*?)```/.exec(docs)![1]!;
  const start = (more: TestOptions = {}) => testPlugin(folder(code), { inventory, secrets: { token: "s3cret" }, fetch: ({ url }) => (url.endsWith(".11") ? { status: 404 } : { body: { asn: 64500, holder: "Example Hosting", country: "NO" } }), ...more });

  it("looks up what it was given, and nobody else's", async () => {
    const p = await start();
    await p.schedule("look");
    expect(p.seen.requests.map((r) => [r.url, r.secrets])).toEqual([["https://registry.example/v1/192.0.2.10", ["token"]], ["https://registry.example/v1/192.0.2.11", ["token"]]]);
    expect(p.seen.inventory).toMatchObject([{ customer: "aster", assets: [{ type: "ip", value: "192.0.2.10", seen: false, hosting: { asn: 64500, country: "NO" } }] }]);
    await p.schedule("look");
    expect(p.seen.requests).toHaveLength(2);
  });
  it("does nothing while it is paused, or until somebody wants it to", async () => {
    for (const state of [{ state: "paused" as const }, { everyMinutes: 0 }, { customers: [] }]) {
      const p = await start({ inventory: { ...inventory, ...state } });
      await p.schedule("look");
      expect(p.seen.requests).toEqual([]);
    }
  });
});

it("leaves inventoryLink out of existing plugin bundles that do not use it", async () => {
  const { text } = await buildPlugin(folder(`
    import { definePlugin } from "@flawtrail/plugin-kit";
    export default definePlugin({ schedules: { async look(_, f) { await f.inventory.source(); } } });
  `));
  expect(text).not.toMatch(/inventoryLink|INVENTORY_RELATIONS|authenticates_with/);
});

it("bundles and runs inventoryLink inside a sandboxed plugin", async () => {
  const p = await testPlugin(folder(`
    import { definePlugin, inventoryLink, INVENTORY_RELATIONS } from "@flawtrail/plugin-kit";
    export default definePlugin({
      schedules: {
        async look(_, f) {
          if (!INVENTORY_RELATIONS.includes("uses")) throw Error("missing link kind");
          await f.inventory.report({ customer: "aster", run: "release-1", assets: [
            inventoryLink({ type: "application", value: "Portal" }, "uses", { type: "application", value: "Payments" })
          ] });
        }
      }
    });
  `), { inventory });
  await p.schedule("look");
  expect(p.seen.inventory).toMatchObject([{ customer: "aster", assets: [{
    type: "application", value: "Portal", seen: false,
    relations: [{ kind: "uses", to: { type: "application", value: "Payments" } }],
  }] }]);
});

describe("the harness", () => {
  const ask = `export default { calls: { ask: ({ input }, f) => input.reduce((o, k) => (typeof k === "string" ? o[k] : (...a) => o(...k)), f)() }, panels: { p: (_, f) => f.inventory.report({ customer: "aster", run: "1", assets: [{ type: "ip", value: "192.0.2.10" }] }) } };`;
  const views = { calls: ["ask"], panels: [{ id: "p", title: "P", place: "finding" }], views: [{ id: "v", title: "V", place: "sidebar" }] };
  const report = { customer: "aster", run: "1", assets: [{ type: "ip", value: "192.0.2.10" }] };
  const plugin = async (m: object, options: TestOptions = {}) => {
    const dir = folder(ask, { ...manifest, ...views, schedules: [], ...m });
    mkdirSync(join(dir, "views"));
    writeFileSync(join(dir, "views/v.html"), "<p>hi</p>");
    return testPlugin(dir, { inventory, ...options });
  };

  it("keeps document access and inventory reporting independent in the sandbox", async () => {
    const documents = [
      { collection: "notes", engagement: "e1", id: "d1", title: "Diagram", revision: 2 },
      { collection: "notes", engagement: "e2", id: "d2", title: "Other engagement", revision: 1 },
    ];
    const collections = [{ id: "notes", owners: ["engagement"], fields: { summary: "string" } }];
    const list = ["documents", "list", ["notes", { engagement: "e1" }]];
    const send = ["inventory", "report", [report]];
    const reader = await plugin({ collections, permissions: ["read:documents", "read:engagements"] }, { documents });
    await expect(reader.call("ask", list)).resolves.toEqual([{ id: "d1", title: "Diagram", revision: 2 }]);
    await expect(reader.call("ask", send)).rejects.toThrow(/write:inventory/);
    expect(reader.seen.inventory).toHaveLength(0);

    const reporter = await plugin({}, { documents });
    await expect(reporter.call("ask", send)).resolves.toMatchObject({ enriched: 1 });
    await expect(reporter.call("ask", list)).rejects.toThrow(/read:documents/);
  });

  it("holds a plugin to what it may do", async () => {
    const p = await plugin({});
    expect(await p.call("ask", ["inventory", "targets", [{ types: ["domain"] }]])).toEqual({ items: [inventory.targets![2]], next: null });
    expect(await p.call("ask", ["inventory", "targets", [{ asset: "a4" }]])).toMatchObject({ items: [] });
    expect(await p.call("ask", ["inventory", "report", [report]])).toMatchObject({ again: false, enriched: 1 });
    expect(await p.call("ask", ["inventory", "report", [report]])).toMatchObject({ again: true, enriched: 0 });
    await expect(p.call("ask", ["inventory", "report", [{ ...report, customer: "orbit" }]])).rejects.toThrow(/hasn't given the plugin/);
    await expect(p.panel("p")).rejects.toThrow(/press a button/);
    p.inventory.state = "paused";
    await expect(p.call("ask", ["inventory", "report", [{ ...report, run: "2" }]])).rejects.toThrow(/paused/);
    const reader = await plugin({ permissions: ["read:inventory"] });
    await expect(reader.call("ask", ["inventory", "report", [report]])).rejects.toThrow(/write:inventory/);
  });
  it("puts a secret in the address only where it belongs", async () => {
    const p = await plugin({ hosts: ["registry.example", "other.example"], settings: [{ key: "token", label: "Key", type: "secret", hosts: ["registry.example"] }] }, { secrets: { token: "s3cret" }, fetch: () => ({ body: {} }) });
    const to = (url: string) => p.call("ask", ["fetch", [url, { auth: { query: ["key", "token"] } }]]);
    await to("https://registry.example/v1?full=1");
    // The plugin's side of it. What Flawtrail adds is never told, also not to a test.
    expect(p.seen.requests).toMatchObject([{ url: "https://registry.example/v1?full=1", secrets: ["token"] }]);
    await expect(to("https://other.example/v1")).rejects.toThrow(/may not be sent to other.example/);
    await expect(to("https://registry.example/v1?key=mine")).rejects.toThrow(/has "key" in it already/);
  });
});

describe("the manifest", () => {
  const importer = { id: "a", label: "A", accepts: "A", extensions: [".json"], gives: "assets" };
  it.each<[Record<string, unknown>, RegExp]>([
    [{ actions: [{ id: "a", label: "A", places: ["asset"] }] }, /needs the permission read:inventory/],
    [{ actions: [{ id: "a", label: "A", places: ["palette"], assets: ["ip"] }] }, /Only a button on the page of an asset/],
    [{ importers: [importer] }, /needs the permission write:inventory/],
    [{ permissions: ["write:inventory"], importers: [{ ...importer, formats: "format" }] }, /formats of people's own/],
  ])("refuses %j", (extra, message) => {
    expect(says(extra)).toMatch(message);
  });
  it("takes them where they belong", () => {
    expect(says({ permissions: ["read:inventory", "write:inventory"], importers: [importer], actions: [{ id: "a", label: "A", places: ["asset"], assets: ["ip"] }], hosts: ["a.example"], settings: [{ key: "token", label: "Token", type: "secret" }] })).toBe("accepted");
  });
});
