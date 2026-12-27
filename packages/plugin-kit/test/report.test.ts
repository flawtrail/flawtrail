import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPlugin } from "../src/build.ts";
import { closeSandboxes, testPlugin, type TestOptions } from "../src/testing.ts";

// What a plugin stores for reports to show, and the components that show it.

const folder = mkdtempSync(join(import.meta.dirname, "tmp-report-"));
const manifest = {
  id: "radar", name: "Radar", version: "1.0.0", api: 1, description: "Marks findings.", publisher: "Someone", license: "MIT",
  permissions: ["read:findings", "read:engagements"],
  calls: ["ask"],
  report: [{ key: "marks", label: "Marks" }],
  tools: [{ id: "look", title: "Look", description: "Reads.", level: "read", input: [{ key: "finding", label: "Finding", description: "Its id.", type: "finding" }] }, { id: "mark", title: "Mark", description: "Writes.", level: "write", input: [{ key: "finding", label: "Finding", description: "Its id.", type: "finding" }] }],
  components: [{ name: "radar-marks", label: "Marks", args: [] }, { name: "radar-line", label: "Line", template: "<hr>", args: [] }],
};
const file = (path: string, text: string) => writeFileSync(join(folder, path), text);
beforeAll(() => {
  for (const dir of ["src", "components"]) mkdirSync(join(folder, dir));
  file("plugin.json", JSON.stringify(manifest));
  file("components/radar-marks.html", "<p>\r\n  {{ report.findings.length }}\r\n</p>\r\n");
  file("components/radar-marks.css", ".radar-marks { color: var(--d-muted); }\n");
  file("components/radar-line.html", "<p>Not this one: plugin.json has its own.</p>");
  file("src/server.ts", `import { definePlugin } from "@flawtrail/plugin-kit";
const mark = ({ finding }, flawtrail) => flawtrail.storage.set("marks", ["M1"], { finding });
export default definePlugin({
  calls: { async ask({ input: [method, ...args] }, flawtrail) { try { return (await flawtrail.storage[method](...args)) ?? null; } catch (e) { return e.code; } } },
  tools: { look: mark, mark: async (input, flawtrail) => { await mark(input, flawtrail); return { done: true }; } },
});`);
});
afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  await closeSandboxes();
});

const ada = { id: "u1", name: "Ada" };
async function radar(options: TestOptions = {}) {
  const p = await testPlugin(folder, { person: ada, engagements: [{ id: "e1" }, { id: "e2", status: "closed" }], findings: [{ id: "mine", canEdit: true }, { id: "seen" }, { id: "old", canEdit: true, engagement: { id: "e2", code: "PT-25-001", title: "Last year" } }], ...options });
  return { ...p, ask: (method: string, ...args: unknown[]) => p.call("ask", [method, ...args]) };
}

describe("a component's files", () => {
  it("become its template and CSS, unless plugin.json has them", async () => {
    const { components } = (await buildPlugin(folder)).manifest;
    expect(components).toEqual([
      { name: "radar-marks", label: "Marks", args: [], template: "<p>\n  {{ report.findings.length }}\n</p>\n", css: ".radar-marks { color: var(--d-muted); }\n" },
      { name: "radar-line", label: "Line", args: [], template: "<hr>" },
    ]);
  });
});

describe("what reports show", () => {
  it("is changed by whoever may write there", async () => {
    const p = await radar();
    expect(await p.ask("set", "marks", ["M1"], { finding: "mine" })).toBeNull();
    expect(await p.ask("get", "marks", { finding: "mine" })).toEqual(["M1"]);
    expect(await p.ask("set", "marks", ["M1"], { engagement: "e1" })).toBeNull();
    for (const [method, ...value] of [["set", ["M2"]], ["add", ["M2"]], ["delete"]] as [string, ...unknown[]][]) {
      expect(await p.ask(method, "marks", ...value, { finding: "seen" }), method).toBe("forbidden");
      expect(await p.ask(method, "marks", ...value, { finding: "old" }), method).toBe("conflict");
      expect(await p.ask(method, "marks", ...value, { engagement: "e2" }), method).toBe("conflict");
      expect(await p.ask(method, "marks", ...value), method).toBe("invalid");
    }
    expect(await p.ask("delete", "marks", { finding: "mine" })).toBeNull();
    expect(await p.ask("get", "marks", { finding: "mine" })).toBeNull();
    // What it keeps for itself is up to the plugin.
    expect(await p.ask("set", "cache", ["M2"], { finding: "seen" })).toBeNull();
  });

  it("has room for 16 kB", async () => {
    const p = await radar();
    expect(await p.ask("set", "marks", "x".repeat(16_000), { finding: "mine" })).toBeNull();
    expect(await p.ask("set", "marks", "x".repeat(16_400), { finding: "mine" })).toBe("limit");
    expect(await p.ask("set", "cache", "x".repeat(16_400), { finding: "mine" })).toBeNull();
  });

  it("takes a tool that writes", async () => {
    const p = await radar({ person: { ...ada, agent: true } });
    await expect(p.tool("look", { finding: "mine" })).rejects.toThrow(/only reads/);
    await expect(p.tool("mark", { finding: "seen" })).rejects.toThrow(/testers/);
    expect(await p.tool("mark", { finding: "mine" })).toEqual({ done: true });
  });
});
