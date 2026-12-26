import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { closeSandboxes, testPlugin } from "../src/testing.ts";

// The HR system in docs/PLUGIN-DEVELOPMENT.md, word for word: people start
// from it, so it has to work, and has to leave sick leave behind.

const folder = mkdtempSync(join(import.meta.dirname, "tmp-away-"));
afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  await closeSandboxes();
});

it("the example in the docs brings holidays, and no sick leave, from an HR system", async () => {
  const docs = readFileSync(join(import.meta.dirname, "../../../docs/PLUGIN-DEVELOPMENT.md"), "utf8");
  const code = /```ts\r?\n((?:(?!```)[\s\S])*syncAway[\s\S]*?)```/.exec(docs)![1]!;
  writeFileSync(join(folder, "plugin.json"), JSON.stringify({ id: "hr", name: "HR system", version: "1.0.0", api: 1, description: "Brings time away.", publisher: "Someone", license: "MIT", permissions: ["write:away"], hosts: ["{site}"], settings: [{ key: "site", label: "Site", type: "url", required: true }, { key: "token", label: "Token", type: "secret", required: true }], schedules: [{ id: "away", label: "Bring time away", every: "1h" }] }));
  mkdirSync(join(folder, "src"));
  writeFileSync(join(folder, "src/server.ts"), code);
  const staff = Array.from({ length: 450 }, (_, i) => ({ email: `p${i}@example.com`, leave: [{ type: "vacation", from: "2027-07-05", to: "2027-07-23" }, { type: "sick", from: "2027-03-01", to: "2027-03-09" }] }));
  staff[0]!.leave = [{ type: "sick", from: "2027-03-01", to: "2027-03-09" }];
  const p = await testPlugin(folder, { settings: { site: "https://hr.example" }, secrets: { token: "s3cret" }, fetch: () => ({ body: staff }) });
  await p.schedule("away");
  expect(p.seen.requests).toMatchObject([{ url: "https://hr.example/api/employees", secrets: ["token"] }]);
  expect(p.seen.away.get("p449@example.com")).toEqual([{ kind: "holiday", startDate: "2027-07-05", endDate: "2027-07-23" }]);
  expect(p.seen.away.size).toBe(449);
  expect(JSON.stringify([...p.seen.away])).not.toMatch(/sick|2027-03/);
});
