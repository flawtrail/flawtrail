import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inboxInput } from "../src/results.ts";
import { closeSandboxes, testPlugin, type TestOptions } from "../src/testing.ts";

// Findings a plugin brings from another system: to the shared inbox or to
// triage, and how it finds out what became of them.

const folder = mkdtempSync(join(import.meta.dirname, "tmp-inbox-"));
const permissions = ["read:findings", "read:drafts", "write:inbox", "write:triage"];
const write = (allowed = permissions) =>
  writeFileSync(join(folder, "plugin.json"), JSON.stringify({ id: "bounty", name: "Bounty", version: "1.0.0", api: 1, description: "Brings reports.", publisher: "Someone", license: "MIT", permissions: allowed, hosts: ["api.example.com"], settings: [{ key: "token", label: "Token", type: "secret" }], calls: ["ask"] }));
beforeAll(() => {
  mkdirSync(join(folder, "src"));
  // It does whatever a test says: the call's name and what goes with it.
  writeFileSync(join(folder, "src/server.ts"), `import { definePlugin } from "@flawtrail/plugin-kit";
export default definePlugin({ calls: { async ask({ input: [name, ...args] }, flawtrail) {
  const [group, call] = name.split(".");
  try { return (call ? await flawtrail[group][call](...args) : (await flawtrail[group](...args)).status) ?? null; } catch (e) { return e.code; }
} } });`);
  write();
});
afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  await closeSandboxes();
});

const report = (rule: string, more: object = {}) => ({ rule, title: `Report ${rule}`, severity: "high" as const, ...more });
async function bounty(options: TestOptions = {}) {
  const p = await testPlugin(folder, options);
  return { ...p, ask: (name: string, ...args: unknown[]) => p.call("ask", [name, ...args]) };
}

describe("what a plugin asks for", () => {
  it("lists what it keeps for itself only when it says so, for a person too", async () => {
    const p = await bounty({ person: { id: "u1", name: "Aisha R.", agent: false }, findings: [{ id: "f1", title: "One" }, { id: "f2", title: "Two" }] });
    await p.ask("storage.set", "a:1", "mine");
    await p.ask("storage.set", "a:2", "theirs", { finding: "f1" });
    expect(await p.ask("storage.list", "a:")).toMatchObject([{ key: "a:2" }]);
    expect(await p.ask("storage.list", "a:", "shared")).toMatchObject([{ key: "a:1", finding: null }]);
    expect(await p.ask("findings.list", { ids: ["f2", "gone"] })).toMatchObject({ items: [{ id: "f2" }] });
  });
});

describe("the shared inbox", () => {
  it("dismisses one of its reports only for a person who triages", async () => {
    const triager = { id: "u1", name: "Aisha R.", agent: false, canTriage: true };
    for (const person of [undefined, { ...triager, canTriage: false }, { ...triager, agent: true }]) {
      const p = await bounty({ person });
      await p.ask("inbox.add", [report("one")]);
      expect(await p.ask("inbox.dismiss", { rule: "one" }, "Not one")).toBe("forbidden");
    }
    const p = await bounty({ person: triager });
    await p.ask("inbox.add", [report("one")]);
    expect(await p.ask("inbox.dismiss", { rule: "two" })).toBe("not_found");
    expect(await p.ask("inbox.dismiss", { rule: "one" }, "Not one")).toEqual({ dismissed: true });
    expect(await p.ask("inbox.dismiss", { rule: "one" })).toEqual({ dismissed: false });
    expect(p.seen.inbox).toMatchObject([{ state: "dismissed", reason: "Not one" }]);
  });
  it.each<[unknown[], string]>([
    [[], "none at all"],
    [Array.from({ length: 101 }, (_, i) => report(String(i))), "more than 100"],
    [[report("")], "no name"],
    [[{ title: "A", severity: "high" }], "no name at all"],
    [[report("a", { severity: "urgent" })], "a severity there isn't"],
    [[report("a", { hint: "x".repeat(501) })], "a long hint"],
    [[report("a", { description: "x".repeat(60_001) })], "a long text"],
  ])("refuses %#: %s", async (reports) => {
    expect(inboxInput.safeParse(reports).success).toBe(false);
    const p = await bounty();
    expect(await p.ask("inbox.add", reports)).toBe("invalid");
    expect(p.seen.inbox).toEqual([]);
  });

  it("finds one report by what the plugin called it", async () => {
    const p = await bounty();
    await p.ask("inbox.add", [report("1"), report("1", { group: "b" }), report("2")]);
    expect(await p.ask("inbox.list", { report: { rule: "1" } })).toMatchObject({ items: [{ rule: "1", group: "" }] });
    expect(await p.ask("inbox.list", { report: { rule: "1", group: "b" } })).toMatchObject({ items: [{ rule: "1", group: "b" }] });
    expect(await p.ask("inbox.list", { report: { rule: "3" } })).toMatchObject({ items: [] });
  });

  it("shows a person who doesn't triage only what became a finding of theirs", async () => {
    const p = await bounty({ person: { id: "u1", name: "Ada", canTriage: false }, findings: [{ id: "f1" }] });
    p.seen.inbox.push({ id: "r1", rule: "1", group: "", state: "waiting", finding: null } as never, { id: "r2", rule: "2", group: "", state: "accepted", finding: "f1" } as never);
    expect(await p.ask("inbox.list")).toMatchObject({ items: [{ rule: "2", finding: "f1" }] });
    expect(await p.ask("inbox.list", { report: { rule: "1" } })).toMatchObject({ items: [] });
  });

  it("takes each report once, also after somebody dismissed it", async () => {
    const p = await bounty();
    expect(await p.ask("inbox.add", [report("1"), report("2", { hint: "From the web shop." }), report("1"), report("1", { group: "b" })])).toEqual({ added: 3, known: 1, refused: [] });
    p.seen.inbox[0]!.state = "dismissed";
    expect(await p.ask("inbox.add", [report("1"), report("3")])).toEqual({ added: 1, known: 1, refused: [] });
    expect(await p.ask("inbox.list")).toMatchObject({ items: [{ rule: "1", group: "", state: "dismissed", finding: null }, { rule: "2" }, { rule: "1", group: "b" }, { rule: "3", state: "waiting" }], next: null });
  });

  it("takes all of them or none when it gets full", async () => {
    const p = await bounty();
    const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => report(String(from + i)));
    await p.ask("inbox.add", many(0, 100));
    await p.ask("inbox.add", many(100, 99));
    expect(await p.ask("inbox.add", many(199, 2))).toBe("limit");
    expect(await p.ask("inbox.add", many(199, 1))).toEqual({ added: 1, known: 0, refused: [] });
    // What it has already needs no room.
    expect(await p.ask("inbox.add", many(0, 50))).toEqual({ added: 0, known: 50, refused: [] });
  });

  it("says which finding a report became, if the plugin may read that", async () => {
    const accepted = async (allowed: string[], released: boolean) => {
      write(allowed);
      const p = await bounty({ findings: [{ id: "f1", released }, { id: "f2" }] });
      await p.ask("inbox.add", [report("1"), report("2")]);
      Object.assign(p.seen.inbox[0]!, { state: "accepted", finding: "f1" });
      const { items } = (await p.ask("inbox.list")) as { items: { finding: string | null }[] };
      const { items: behind } = (await p.ask("inbox.list", { finding: "f1" })) as { items: { rule: string }[] };
      return [items[0]!.finding, behind.map((r) => r.rule)];
    };
    expect(await accepted(permissions, false)).toEqual(["f1", ["1"]]);
    expect(await accepted(["read:findings", "write:inbox"], true)).toEqual(["f1", ["1"]]);
    expect(await accepted(["read:findings", "write:inbox"], false)).toEqual([null, []]);
    expect(await accepted(["write:inbox"], true)).toEqual([null, []]);
    write(["read:findings"]);
    expect(await (await bounty()).ask("inbox.list")).toBe("forbidden");
    write();
  });
});

it("triage says which finding each issue became", async () => {
  const p = await bounty({ engagements: [{ id: "e1" }] });
  expect(await p.ask("triage.add", "e1", [report("1"), report("2")])).toEqual({ created: 2, updated: 0, unchanged: 0, findings: ["triage-1", "triage-2"] });
  expect(await p.ask("triage.add", "e1", [report("2"), report("3")])).toMatchObject({ created: 1, unchanged: 1, findings: ["triage-2", "triage-3"] });
  expect(p.findings.get("triage-1")).toMatchObject({ title: "Report 1", released: false, state: "triage" });
  write(["write:triage"]);
  expect(await (await bounty({ engagements: [{ id: "e1" }] })).ask("triage.add", "e1", [report("1")])).toMatchObject({ created: 1, findings: [null] });
  write();
});

it("takes findings out of triage in the order they are given, for people and for itself", async () => {
  write([...permissions, "write:accept"]);
  const p = await bounty({ engagements: [{ id: "e1", code: "PT-26-001" }, { id: "e2", status: "closed" }] });
  await p.ask("triage.add", "e1", [report("1"), report("2"), report("3")]);
  expect(await p.ask("triage.accept", ["triage-2", "triage-1", "nobody"])).toEqual({ accepted: 2 });
  expect(["triage-1", "triage-2", "triage-3"].map((id) => [p.findings.get(id)!.state, p.findings.get(id)!.ref])).toEqual([["draft", "PT-26-001-F02"], ["draft", "PT-26-001-F01"], ["triage", null]]);
  expect(await p.ask("triage.accept", ["triage-2"])).toEqual({ accepted: 0 });
  const agent = await bounty({ person: { id: "a1", name: "Scout", agent: true }, engagements: [{ id: "e1" }] });
  await agent.ask("triage.add", "e1", [report("1")]);
  expect(await agent.ask("triage.accept", ["triage-1"])).toBe("forbidden");
  write();
  expect(await (await bounty()).ask("triage.accept", ["triage-1"])).toBe("forbidden");
});

it("makes an engagement only for somebody who can plan them", async () => {
  write([...permissions, "write:engagements"]);
  const make = async (person: TestOptions["person"]) => (await bounty({ person })).ask("engagements.create", { title: "Kelpie Pay", type: "bug_bounty", status: "active" });
  expect(await make({ id: "u1", name: "Ada", canPlan: true })).toEqual({ id: "engagement-1", code: "PT-26-001" });
  for (const person of [null, { id: "u1", name: "Ada" }, { id: "a1", name: "Scout", agent: true, canPlan: true }]) expect(await make(person)).toBe("forbidden");
  write();
});

it("a person can list what is stored with one finding or all of theirs, but not what belongs to none", async () => {
  const p = await bounty({ person: { id: "u1", name: "Ada" }, findings: [{ id: "f1" }, { id: "f2" }] });
  await p.ask("storage.set", "report:1", 1, { finding: "f1" });
  await p.ask("storage.set", "report:2", 2, { finding: "f1" });
  await p.ask("storage.set", "other", 3, { finding: "f1" });
  await p.ask("storage.set", "report:4", 4, { finding: "f2" });
  expect(await p.ask("storage.list", "report:", { finding: "f1" })).toMatchObject([{ value: 2 }, { value: 1 }]);
  await p.ask("storage.set", "report:for-everyone", 5);
  expect(await p.ask("storage.list", "report:")).toMatchObject([{ value: 4, finding: "f2" }, { value: 2 }, { value: 1 }]);
});

it("a secret can have text in front of it", async () => {
  const p = await bounty({ secrets: { token: "s3cret" }, fetch: () => ({ status: 204 }) });
  expect(await p.ask("fetch", "https://api.example.com/", { auth: { header: ["Authorization", "token", "Token flawtrail:"] } })).toBe(204);
  expect(p.seen.requests).toMatchObject([{ secrets: ["token"] }]);
});
