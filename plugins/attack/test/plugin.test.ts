import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { TestOptions } from "@flawtrail/plugin-kit/testing";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";
import { find, LIST, TACTICS } from "../src/list.ts";
import type { OnFinding, Overview } from "../src/server.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

const ADA = { id: "u1", name: "Ada Holm" };
const ENGAGEMENT = { id: "e1", code: "PT-26-014", title: "Customer portal" };
const finding = (n: number, more: object = {}) => ({ id: `f${n}`, ref: `PT-26-014-F0${n}`, title: `Finding ${n}`, engagement: ENGAGEMENT, canEdit: true, ...more });
const SQL = finding(1, { title: "SQL injection in the search", severity: "critical", cwe: "CWE-89" });
const start = (options: TestOptions = {}) => testPlugin(folder, { person: ADA, engagements: [ENGAGEMENT], findings: [SQL], ...options });
const ids = (list: { id: string }[]) => list.map((x) => x.id);

it("asks for what it reads, and for nothing outside Flawtrail", async () => {
  const { manifest } = await start();
  expect(manifest).toMatchObject({ permissions: ["read:engagements", "read:findings", "read:drafts"], hosts: [], report: [{ key: "techniques" }] });
  expect(manifest.tools.find((t) => t.id === "search_techniques")!.input.find((i) => i.key === "tactic")).toMatchObject({ options: TACTICS.map((t) => t.name) });
});

describe("on a finding", () => {
  it("suggests, and sets nothing before somebody says so", async () => {
    const plugin = await start();
    const before = (await plugin.call("show", {}, { findingId: "f1" })) as OnFinding;
    expect(before.chosen).toEqual([]);
    expect(before.suggestions[0]).toMatchObject({ id: "T1190", why: "CWE-89" });
    expect(await plugin.panel("techniques", { findingId: "f1" })).toBeNull();

    const after = (await plugin.call("change", { add: "T1190" }, { findingId: "f1" })) as OnFinding;
    expect(after.chosen).toEqual([
      { id: "T1190", name: "Exploit Public-Facing Application", url: "https://attack.mitre.org/techniques/T1190/", tactics: [{ id: "TA0001", name: "Initial Access", order: 2 }] },
    ]);
    expect(ids(after.suggestions)).not.toContain("T1190");
  });

  it("adds and removes one at a time, in the order of the matrix", async () => {
    const plugin = await start();
    for (const add of ["T1213", "t1059.007", "T1190", "T1190"]) await plugin.call("change", { add }, { findingId: "f1" });
    const { chosen } = (await plugin.call("show", {}, { findingId: "f1" })) as OnFinding;
    expect(ids(chosen)).toEqual(["T1190", "T1059.007", "T1213"]);
    expect(chosen[1]!.name).toBe("Command and Scripting Interpreter: JavaScript");
    expect(ids(((await plugin.call("change", { remove: "T1190" }, { findingId: "f1" })) as OnFinding).chosen)).toEqual(["T1059.007", "T1213"]);
  });

  it("knows only real techniques, and at most 20", async () => {
    const plugin = await start();
    await expect(plugin.call("change", { add: "T9999" }, { findingId: "f1" })).rejects.toThrow("T9999 isn't in the list of this plugin.");
    const [first, ...many] = ids(LIST.techniques.slice(0, 21));
    await plugin.tool("set_techniques", { finding: "f1", techniques: many });
    await expect(plugin.call("change", { add: first }, { findingId: "f1" })).rejects.toThrow("A finding can have 20 techniques.");
  });

  it("offers nothing to people who can't change it, and refuses them", async () => {
    const plugin = await start({ findings: [{ ...SQL, canEdit: false }] });
    expect(await plugin.call("show", {}, { findingId: "f1" })).toEqual({ chosen: [], suggestions: [], mayChoose: false });
    await expect(plugin.call("change", { add: "T1190" }, { findingId: "f1" })).rejects.toThrow("Only the engagement's testers can change this.");
  });
});

describe("whoever only sees released findings", () => {
  const start = (options: TestOptions = {}) => testPlugin(folder, { person: ADA, engagements: [ENGAGEMENT], findings: [SQL], ...options });

  it("gets a panel with what the team chose, and the team doesn't", async () => {
    const stored = [{ id: "T1190", name: "Exploit Public-Facing Application", url: "https://attack.mitre.org/techniques/T1190/", tactics: [{ id: "TA0001", name: "Initial Access", order: 2 }] }];
    for (const [state, shown] of [[null, true], ["ready", false]] as const) {
      const plugin = await start({ findings: [{ ...SQL, state }] });
      await plugin.call("change", { add: "T1190" }, { findingId: "f1" });
      const panel = await plugin.panel("techniques", { findingId: "f1" });
      if (!shown) expect(panel).toBeNull();
      else expect(panel).toMatchObject({ blocks: [{ type: "list", items: [{ text: "T1190 Exploit Public-Facing Application", detail: "Initial Access", href: stored[0]!.url }] }, { type: "text" }] });
    }
  });
});

describe("on an engagement", () => {
  const FINDINGS = [
    finding(1, { severity: "low" }),
    finding(2, { severity: "critical" }),
    finding(3, { severity: "medium" }),
    finding(4, { status: "false_positive" }),
    finding(5, { state: "triage", ref: null }),
    finding(6, { engagement: { id: "e2", code: "PT-26-015", title: "Another" } }),
  ];
  async function marked() {
    const plugin = await start({ findings: FINDINGS });
    for (const [findingId, techniques] of [["f1", ["T1110.003"]], ["f2", ["T1110.003", "T1078"]], ["f4", ["T1005"]], ["f5", ["T1005"]], ["f6", ["T1005"]]] as const)
      for (const add of techniques) await plugin.call("change", { add }, { findingId });
    return plugin;
  }

  it("shows the tactics and techniques of the findings that count", async () => {
    const o = (await (await marked()).call("overview", {}, { engagementId: "e1" })) as Overview;
    expect(o.columns.map((c) => [c.name, c.cells.map((x) => `${x.id} ${x.findings.length}`)])).toEqual([
      ["Initial Access", ["T1078 1"]],
      ["Persistence", ["T1078 1"]],
      ["Privilege Escalation", ["T1078 1"]],
      ["Stealth", ["T1078 1"]],
      ["Credential Access", ["T1110.003 2"]],
    ]);
    // The most severe first.
    expect(ids(o.columns[4]!.cells[0]!.findings)).toEqual(["f2", "f1"]);
    expect(o).toMatchObject({ techniques: 2, covered: 2, total: 3, mayChoose: true, without: [{ id: "f3" }] });
    expect(o.uncovered).toContain("Impact");
  });

  it("says nothing about findings without one to people who can't choose", async () => {
    const plugin = await start({ findings: FINDINGS.map((f) => ({ ...f, canEdit: false })) });
    expect(await plugin.call("overview", {}, { engagementId: "e1" })).toMatchObject({ techniques: 0, total: 3, without: [], mayChoose: false });
  });

  it("makes a layer for the ATT&CK Navigator, the same in both places", async () => {
    const plugin = await marked();
    const { name, text } = (await plugin.call("layer", {}, { engagementId: "e1" })) as { name: string; text: string };
    expect(name).toBe("PT-26-014 ATT&CK layer");
    expect(JSON.parse(text)).toMatchObject({
      name: "PT-26-014 Customer portal",
      domain: "enterprise-attack",
      // The Navigator knows ATT&CK by its major version.
      versions: { attack: LIST.version.split(".")[0], layer: "4.5" },
      description: "Techniques behind the findings of PT-26-014. The score is the number of findings.",
      techniques: [
        { techniqueID: "T1078", score: 1, comment: "PT-26-014-F02 Finding 2" },
        { techniqueID: "T1110", showSubtechniques: true },
        { techniqueID: "T1110.003", score: 2, comment: "PT-26-014-F02 Finding 2\nPT-26-014-F01 Finding 1" },
      ],
      gradient: { minValue: 1, maxValue: 2 },
    });
    const { files } = await plugin.export("navigator", "e1");
    expect(files).toEqual([{ path: "layer.json", text }]);
  });

  it("says why there is no layer", async () => {
    await expect((await start()).export("navigator", "e1")).rejects.toThrow("No finding here has a technique yet.");
  });
});

describe("a technique that ATT&CK no longer has", () => {
  // As ATT&CK 18 had it. MITRE withdrew the technique and gave the tactic another name.
  const evasion = { id: "TA0005", name: "Defense Evasion", order: 6 };
  const OLD = { id: "T1562.001", name: "Impair Defenses: Disable or Modify Tools", url: "https://attack.mitre.org/techniques/T1562/001/", tactics: [evasion] };
  async function kept(more: object = {}) {
    const plugin = await start({ findings: [{ ...SQL, ...more }] });
    plugin.seen.storage.set("f1||techniques", { key: "techniques", value: [OLD], finding: "f1", engagement: null, until: Infinity });
    return plugin;
  }

  it("stays on the finding as it was stored, until somebody takes it off", async () => {
    expect(find(OLD.id)).toBeUndefined();
    const plugin = await kept();
    expect(await plugin.call("show", {}, { findingId: "f1" })).toMatchObject({ chosen: [OLD] });
    expect(((await plugin.call("change", { add: "T1078" }, { findingId: "f1" })) as OnFinding).chosen.find((m) => m.id === OLD.id)).toEqual(OLD);
    expect(await plugin.tool("read_finding", { finding: "f1" })).toMatchObject({ techniques: [{ id: "T1078" }, { id: OLD.id, name: OLD.name, tactics: ["Defense Evasion"] }] });
    expect(await plugin.tool("set_techniques", { finding: "f1", techniques: [OLD.id] })).toMatchObject({ techniques: [{ id: OLD.id }] });
    expect(await plugin.call("change", { remove: OLD.id }, { findingId: "f1" })).toMatchObject({ chosen: [] });
    await expect(plugin.call("change", { add: OLD.id }, { findingId: "f1" })).rejects.toThrow("isn't in the list of this plugin");
  });

  it("is in the panel for whoever only sees released findings", async () => {
    expect(await (await kept({ state: null })).panel("techniques", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{ text: `${OLD.id} ${OLD.name}`, detail: "Defense Evasion", href: OLD.url }] }, {}] });
  });

  it("stands in the matrix under the name that its tactic has now, together with the others", async () => {
    const plugin = await kept();
    await plugin.call("change", { add: "T1078" }, { findingId: "f1" });
    const o = (await plugin.call("overview", {}, { engagementId: "e1" })) as Overview;
    expect(o.columns.find((c) => c.id === "TA0005")).toMatchObject({ name: "Stealth", cells: [{ id: "T1078" }, { id: OLD.id, name: OLD.name, url: OLD.url }] });
    expect(o.columns.length + o.uncovered.length).toBe(TACTICS.length);
  });

  it("is in the Navigator layer, which says that the Navigator leaves it out", async () => {
    const { text } = (await (await kept()).call("layer", {}, { engagementId: "e1" })) as { text: string };
    const { techniques, description } = JSON.parse(text);
    expect(techniques).toMatchObject([{ techniqueID: "T1562" }, { techniqueID: OLD.id, score: 1, comment: "PT-26-014-F01 SQL injection in the search" }]);
    expect(description).toContain(`Not shown, because ATT&CK ${LIST.version.split(".")[0]} no longer has them: ${OLD.id} ${OLD.name}.`);
  });
});

describe("for agents", () => {
  it("reads, searches and sets", async () => {
    const plugin = await start();
    expect(await plugin.tool("read_finding", { finding: "f1" })).toMatchObject({ techniques: [], suggestions: [{ id: "T1190", why: "CWE-89" }, {}] });
    expect(await plugin.tool("search_techniques", { words: "password spraying" })).toMatchObject({ techniques: [{ id: "T1110.003", name: "Brute Force: Password Spraying", tactics: ["Credential Access"] }] });
    // At most 25, and how many more there are.
    const many = (await plugin.tool("search_techniques", { tactic: "Stealth" })) as { techniques: object[]; more: number };
    expect(many.techniques).toHaveLength(25);
    expect(many.more).toBe(LIST.techniques.filter((t) => t.tactics.some((i) => TACTICS[i]!.name === "Stealth")).length - 25);
    await expect(plugin.tool("search_techniques", {})).rejects.toThrow("Give some words, a tactic or both.");
    expect(await plugin.tool("set_techniques", { finding: "f1", techniques: ["T1213", "T1190"] })).toEqual({
      techniques: [{ id: "T1190", name: "Exploit Public-Facing Application", tactics: ["Initial Access"] }, { id: "T1213", name: "Data from Information Repositories", tactics: ["Collection"] }],
    });
    // Leaving the list out isn't the same as an empty one.
    await expect(plugin.tool("set_techniques", { finding: "f1" })).rejects.toThrow("Give techniques.");
    expect(await plugin.tool("set_techniques", { finding: "f1", techniques: [] })).toEqual({ techniques: [] });
    expect(await plugin.tool("read_finding", { finding: "f1" })).toMatchObject({ techniques: [] });
  });

  it("can only read with the level read", async () => {
    const { manifest } = await start();
    expect(manifest.tools.map((t) => [t.id, t.level])).toEqual([["read_finding", "read"], ["search_techniques", "read"], ["set_techniques", "write"]]);
  });
});
