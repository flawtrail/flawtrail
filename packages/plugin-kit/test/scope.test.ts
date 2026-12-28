import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { scopeDiff, targetKey, type Target } from "../src/scope.ts";
import { closeSandboxes, testPlugin } from "../src/testing.ts";

const t = (value: string, more: Partial<Target> = {}): Target => ({ kind: "url", value, notes: "", inScope: true, ...more });
const values = (targets: Target[]) => targets.map((x) => `${x.inScope ? "in" : "out"} ${x.value}`);

describe("the scope a plugin keeps", () => {
  it("knows a target however it is written", () => {
    expect(["https://App.Kelpie.example/", "app.kelpie.example", " http://app.kelpie.example "].map(targetKey)).toEqual(Array(3).fill("app.kelpie.example"));
    // Paths and names of apps can differ in nothing but their case.
    expect(targetKey("https://Kelpie.example/Shop/")).toBe("kelpie.example/Shop");
    expect(targetKey("*.kelpie.example")).not.toBe(targetKey("kelpie.example"));
  });

  it("adds, changes and removes only what the plugin brought", () => {
    const brought = [t("https://a.example"), t("https://b.example"), t("https://c.example")];
    const plan = scopeDiff([t("https://mine.example")], brought, [t("https://a.example"), t("https://b.example", { notes: "Up to $500" }), t("https://d.example")]);
    expect(plan.add).toEqual([{ target: t("https://d.example"), at: 2 }]);
    expect(plan.change).toEqual([{ row: brought[1], target: t("https://b.example", { notes: "Up to $500" }) }]);
    expect(plan.remove).toEqual([brought[2]]);
    expect(scopeDiff([], brought, brought)).toMatchObject({ add: [], change: [], remove: [] });
  });

  it("moves a target to the other side, and says so", () => {
    const row = t("https://a.example");
    const plan = scopeDiff([], [row], [t("https://a.example", { inScope: false })]);
    expect(plan).toMatchObject({ add: [], remove: [], change: [{ row, target: { inScope: false } }] });
    expect([values(plan.added), values(plan.removed)]).toEqual([["out https://a.example"], []]);
  });

  it("leaves a target to people on their side, and shows it on the other", () => {
    const people = [t("app.example"), t("shop.example", { inScope: false })];
    const plan = scopeDiff(people, [], [t("https://app.example/"), t("https://shop.example"), t("https://SHOP.example")]);
    expect(values(plan.add.map((a) => a.target))).toEqual(["in https://shop.example"]);
    // One that somebody writes later is theirs. Nothing about the scope has changed by that.
    expect(scopeDiff([t("app.example")], [t("https://app.example")], [t("https://app.example")])).toMatchObject({ add: [], remove: [{ value: "https://app.example" }], removed: [] });
  });
});

// The example in docs/PLUGIN-DEVELOPMENT.md, word for word, because people start from it.
const folder = mkdtempSync(join(import.meta.dirname, "tmp-scope-"));
afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  await closeSandboxes();
});

it("the example in the docs keeps a scope up to date from a list of assets", async () => {
  const docs = readFileSync(join(import.meta.dirname, "../../../docs/PLUGIN-DEVELOPMENT.md"), "utf8");
  const code = /```ts\r?\n((?:(?!```)[\s\S])*syncScope[\s\S]*?)```/.exec(docs)![1]!;
  writeFileSync(join(folder, "plugin.json"), JSON.stringify({ id: "assets", name: "Assets", version: "1.0.0", api: 1, description: "Keeps scopes.", publisher: "Someone", license: "MIT", permissions: ["read:engagements", "write:scope"], hosts: ["{site}"], settings: [{ key: "site", label: "Site", type: "url", required: true }], schedules: [{ id: "scope", label: "Fetch the scope", every: "1h" }] }));
  mkdirSync(join(folder, "src"));
  writeFileSync(join(folder, "src/server.ts"), code);
  const theirs = { kind: "url", value: "https://shop.example.com", notes: "Not at night", inScope: true };
  let assets: { host: string; owner: string; tested: boolean }[] = [{ host: "shop.example.com", owner: "Ada", tested: true }, { host: "api.example.com", owner: "Grace", tested: true }, { host: "mail.example.com", owner: "Ada", tested: false }];
  const p = await testPlugin(folder, { settings: { site: "https://assets.example" }, engagements: [{ id: "e1", code: "PT-27-001", scope: [theirs] }, { id: "e2", code: "PT-27-002", status: "closed" }], fetch: () => ({ body: assets }) });
  await p.schedule("scope");
  expect(p.scopeOf("e1")).toEqual([{ kind: "host", value: "api.example.com", notes: "Owner: Grace", inScope: true }, { kind: "host", value: "mail.example.com", notes: "Owner: Ada", inScope: false }]);
  expect(p.engagements.get("e1")!.scope[0]).toEqual(theirs);
  expect(p.scopeOf("e2")).toEqual([]);
  assets = [{ host: "api.example.com", owner: "Grace", tested: false }];
  await p.schedule("scope");
  expect(values(p.scopeOf("e1"))).toEqual(["out api.example.com"]);
  // A list that is empty by mistake would take everything away.
  assets = [];
  await expect(p.schedule("scope")).rejects.toThrow(/no assets/i);
  expect(values(p.scopeOf("e1"))).toEqual(["out api.example.com"]);
});
