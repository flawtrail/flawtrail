import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { manifestSchema, type PluginManifestInput } from "../src/manifest.ts";
import { actionResult, reviewResult } from "../src/results.ts";
import { closeSandboxes, testPlugin, type TestOptions } from "../src/testing.ts";
import { readToolName, refusedAt, refusedInKind, toolInputSchema, toolName, toolSchema } from "../src/tools.ts";

const base: PluginManifestInput = { id: "radio", name: "Radio", version: "1.0.0", api: 1, description: "Talks to a radio.", publisher: "Someone", license: "MIT", permissions: ["read:findings", "read:drafts", "read:engagements", "write:comments"], hosts: ["radio.example"] };
const field = { key: "text", label: "Text", description: "What to say.", type: "text" as const };
const tools: NonNullable<PluginManifestInput["tools"]> = [
  { id: "listen", title: "Listen", description: "What is on the air.", level: "read", input: [{ key: "channel", label: "Channel", description: "Which one.", type: "number", min: 1, max: 9, whole: true, optional: true }] },
  { id: "write_down", title: "Write down", description: "Puts it with the finding.", level: "write", input: [{ key: "finding", label: "Finding", description: "Its id.", type: "finding" }, field] },
  { id: "call_out", title: "Call out", description: "Says it on the air.", level: "ask", input: [{ key: "finding", label: "Finding", description: "Its id.", type: "finding" }, field] },
];
const says = (extra: Record<string, unknown>) => manifestSchema.safeParse({ ...base, ...extra }).error?.issues.map((i) => i.message).join(" ") ?? "accepted";

const folders: string[] = [];
function folder(server: string, extra: Partial<PluginManifestInput> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "flawtrail-tools-"));
  folders.push(dir);
  for (const [path, text] of Object.entries({ "plugin.json": JSON.stringify({ ...base, tools, ...extra }), "README.md": "Radio", "src/server.ts": server })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
afterAll(async () => {
  await closeSandboxes();
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});

const SERVER = `import { definePlugin } from "@flawtrail/plugin-kit";
export default definePlugin({
  tools: {
    listen: async ({ channel = 1 }, flawtrail) => ({ channel, who: flawtrail.person, on: (await flawtrail.fetch("https://radio.example/" + channel)).text }),
    async write_down({ finding, text }, flawtrail) {
      await flawtrail.comments.add(finding, text, { thread: "air", key: text, from: "Tower" });
      return { written: true };
    },
    async call_out({ text }, flawtrail) {
      const r = await flawtrail.fetch("https://radio.example/say", { method: "POST", body: { text } });
      return { message: "Said, with " + r.status };
    },
  },
  reviews: { call_out: async () => ({ button: "Say it on the air", notes: [{ text: "Everybody hears it." }] }) },
});`;
const options: TestOptions = { person: { id: "a1", name: "Scout" }, findings: [{ id: "f1", title: "Open channel" }], fetch: () => ({ body: "static" }) };

describe("a tool in plugin.json", () => {
  it.each([
    [{ id: "list", tools }, /are Flawtrail's own/],
    [{ id: "submit-it", tools }, /are Flawtrail's own/],
    [{ tools: [{ ...tools[0], id: "Listen" }] }, /small letters, digits and _/],
    [{ tools: [{ ...tools[0], id: "a".repeat(40) }], id: "a-long-name-for-a-plugin" }, /longer than 48/],
    [{ tools: [tools[0], tools[0]] }, /used twice/],
    [{ tools: [{ ...tools[0], level: undefined }] }, /./],
    [{ tools: [{ ...tools[0], level: "admin" }] }, /./],
    [{ tools: [{ ...tools[0], input: [field, field] }] }, /same key/],
    [{ tools: [{ ...tools[0], input: [{ ...field, key: "a", type: "finding" }, { ...field, key: "b", type: "finding" }] }] }, /about one finding/],
    [{ tools: [{ ...tools[0], button: "Send" }] }, /only reads, so it has no button/],
    [{ tools: [{ ...tools[1], input: [{ ...field, filled: true }] }] }, /Nobody sees the form/],
    [{ tools: [{ ...tools[2], input: [{ ...field, filled: true, optional: true }] }] }, /may stay empty/],
    [{ tools: [{ ...tools[2], input: [{ ...tools[2]!.input![0]!, filled: true }] }] }, /says what the tool is about/],
    [{ tools: [{ ...tools[2], who: "remediate", input: [field] }] }, /give it a finding/],
    [{ views: [{ id: "air", title: "Air", place: "finding", count: "waits" }], calls: ["waits"] }, /screen in the menu/],
    [{ views: [{ id: "air", title: "Air", place: "sidebar", count: "waits" }] }, /isn't in calls/],
  ])("refuses %j", (extra, message) => {
    expect(says(extra)).toMatch(message);
  });

  it("can say who may answer, what the button says, and which number stands in the menu", () => {
    expect(says({ tools: [{ ...tools[2], who: "remediate", button: "Say it" }], views: [{ id: "air", title: "Air", place: "sidebar", count: "waits" }], calls: ["waits"] })).toBe("accepted");
    expect(toolSchema.parse(tools[2]).who).toBe("edit");
  });

  it("has a name that says whose it is, so no two plugins can have the same", () => {
    expect(toolName("cve-lookup", "find_by_cwe")).toBe("cve-lookup_find_by_cwe");
    expect(readToolName("cve-lookup_find_by_cwe")).toEqual({ plugin: "cve-lookup", tool: "find_by_cwe" });
    expect(readToolName("nothing")).toBeNull();
    expect(readToolName("_x")).toBeNull();
  });

  it("takes only what it says it takes", () => {
    const read = (input: unknown[], given: unknown) => toolInputSchema(toolSchema.parse({ ...tools[0], input })).safeParse(given).success;
    expect(read([field], { text: "hello" })).toBe(true);
    expect(read([field], {})).toBe(false);
    expect(read([field], { text: "  " })).toBe(false);
    expect(read([{ ...field, optional: true }], {})).toBe(true);
    expect(read([field], { text: "hello", other: 1 })).toBe(false);
    expect(read([{ ...field, max: 3 }], { text: "hello" })).toBe(false);
    expect(read([{ ...field, type: "choice", options: ["a", "b"] }], { text: "c" })).toBe(false);
    expect(read([{ ...field, type: "date" }], { text: "2027-02-30" })).toBe(false);
    expect(read([{ ...field, type: "list", max: 2 }], { text: ["a", "b", "c"] })).toBe(false);
    expect(read([{ ...field, type: "number", min: 1 }], { text: 0 })).toBe(false);
  });
});

describe("what a tool may do", () => {
  it("leaves decisions to somebody who presses a button", () => {
    for (const kind of ["panel", "widget", "check", "review"] as const) expect(refusedInKind(kind, "triage.accept")).toMatch(/somebody's decision/);
    // Looking something up can cost money, and opening a page is no reason for it.
    expect(refusedInKind("panel", "inventory.report")).toMatch(/press a button/);
    expect(refusedInKind("widget", "inbox.list")).toBeNull();
    expect(refusedInKind("call", "inbox.dismiss")).toBeNull();
    expect(refusedInKind("schedule", "triage.accept")).toBeNull();
  });

  it("goes by its level", () => {
    expect(refusedAt("read", "findings.get", ["f1"])).toBeNull();
    expect(refusedAt("read", "comments.add", ["f1", "x"])).toMatch(/only reads/);
    expect(refusedAt("write", "comments.add", ["f1", "x"])).toBeNull();
    for (const level of ["read", "write"] as const) {
      expect(refusedAt(level, "http.fetch", ["https://a.example"])).toBeNull();
      expect(refusedAt(level, "http.fetch", ["https://a.example", { method: "POST" }])).toMatch(/person says yes first/);
      expect(refusedAt(level, "http.fetch", ["https://a.example", { method: "delete" }])).toMatch(/person says yes first/);
    }
    expect(refusedAt("ask", "http.fetch", ["https://a.example", { method: "POST" }])).toBeNull();
    // What a plugin keeps for itself changes nothing. What reports show does.
    expect(refusedAt("read", "storage.set", ["cache", 1], ["marks"])).toBeNull();
    expect(refusedAt("read", "storage.get", ["marks"], ["marks"])).toBeNull();
    for (const method of ["storage.set", "storage.add", "storage.delete"] as const) {
      expect(refusedAt("read", method, ["marks", 1], ["marks"])).toMatch(/only reads/);
      expect(refusedAt("write", method, ["marks", 1], ["marks"])).toBeNull();
    }
    // Buttons, panels and the rest have no level.
    expect(refusedAt(undefined, "comments.add", ["f1", "x"])).toBeNull();
  });

  it("reads and writes at once, and waits for a person before anything is sent", async () => {
    const plugin = await testPlugin(folder(SERVER), options);
    expect(await plugin.tool("listen", { channel: 3 })).toEqual({ channel: 3, who: { id: "a1", name: "Scout", agent: true, canPlan: false, canTriage: false, managesPlugins: false }, on: "static" });
    expect(await plugin.tool("write_down", { finding: "f1", text: "Heard it" })).toEqual({ written: true });
    await plugin.tool("write_down", { finding: "f1", text: "Heard it" });
    expect(plugin.seen.comments).toEqual([{ findingId: "f1", text: "Heard it", visibility: "internal", thread: "air", key: "Heard it", from: "Tower" }]);

    await plugin.tool("call_out", { finding: "f1", text: "Mayday" });
    expect(plugin.seen.asked).toMatchObject([{ tool: "call_out", input: { text: "Mayday" }, state: "waiting", askedBy: "Scout", finding: "f1" }]);
    expect(plugin.seen.requests.filter((r) => r.method === "POST")).toEqual([]);
    expect(await plugin.review("call_out", { finding: "f1", text: "Mayday" })).toEqual({ button: "Say it on the air", notes: [{ tone: "info", text: "Everybody hears it." }] });
    expect(await plugin.approve("call_out", { finding: "f1", text: "Mayday, mayday" })).toEqual({ message: "Said, with 200" });
    expect(plugin.seen.requests.at(-1)).toMatchObject({ method: "POST", body: '{"text":"Mayday, mayday"}' });
  });

  it("opens the window from a button, with something filled in or with what was asked for", () => {
    const button = (review: unknown) => actionResult.safeParse({ review }).success;
    expect(button({ tool: "call_out", input: { text: "Mayday", loud: true, to: ["all"] } })).toBe(true);
    expect(button({ request: "request-1" })).toBe(true);
    expect(button({ input: {} })).toBe(false);
    expect(reviewResult.safeParse({ byHand: { copy: "text", open: "javascript:alert(1)" } }).success).toBe(false);
    expect(reviewResult.safeParse({ files: Array(21).fill("evidence-1") }).success).toBe(false);
  });

  it("is filled in by the plugin, and says no before anybody has to read it", async () => {
    const [ask] = tools.slice(2);
    const form = [ask!.input![0]!, { ...field, filled: true }, { ...field, key: "to", label: "To", optional: true }];
    const server = SERVER.replace(/reviews: .*/, `reviews: { call_out: ({ finding, text, to }) => { if (to === "nobody") throw new Error("Nobody listens there."); return { input: { finding: "f2", text: text ?? "Mayday", to }, notes: [{ text: "Everybody hears it." }] }; } },`);
    const plugin = await testPlugin(folder(server, { tools: [{ ...ask!, input: form as (typeof tools)[number]["input"] }] }), { ...options, findings: [{ id: "f1" }, { id: "f2" }] });
    expect(toolInputSchema(plugin.manifest.tools[0]!, true).safeParse({ finding: "f1" }).success).toBe(true);
    expect(toolInputSchema(plugin.manifest.tools[0]!).safeParse({ finding: "f1" }).success).toBe(false);
    expect(await plugin.tool("call_out", { finding: "f1" })).toMatchObject({ state: "waiting", input: { text: "Mayday" } });
    await expect(plugin.tool("call_out", { finding: "f1", to: "nobody" })).rejects.toThrow(/Nobody listens there/);
    expect(plugin.seen.asked).toHaveLength(1);
    await expect(plugin.approve("call_out", { finding: "f1" })).rejects.toThrow();
  });

  it("asks without a word of its own when it has none", async () => {
    const plugin = await testPlugin(folder(SERVER.replace(/reviews: .*/, "")), options);
    expect(await plugin.review("call_out", { finding: "f1", text: "x" })).toBeNull();
  });

  it("can't go beyond its level, whatever its code tries", async () => {
    const plugin = await testPlugin(
      folder(`import { definePlugin } from "@flawtrail/plugin-kit";
export default definePlugin({
  tools: {
    listen: (_input, flawtrail) => flawtrail.comments.add("f1", "I only read"),
    write_down: (_input, flawtrail) => flawtrail.fetch("https://radio.example/say", { method: "POST", body: {} }),
    call_out: () => ({}),
  },
  reviews: { call_out: async (_input, flawtrail) => (await flawtrail.comments.add("f1", "Just looking"), {}) },
});`),
      options,
    );
    await expect(plugin.tool("listen")).rejects.toThrow(/only reads/);
    await expect(plugin.tool("write_down", { finding: "f1", text: "x" })).rejects.toThrow(/person says yes first/);
    await expect(plugin.review("call_out", { finding: "f1", text: "x" })).rejects.toThrow(/only reads/);
    expect(plugin.seen.comments).toEqual([]);
    expect(plugin.seen.requests).toEqual([]);
  });

  it("isn't about a finding that can't be read", async () => {
    const plugin = await testPlugin(folder(SERVER, { permissions: ["read:findings", "write:comments"] }), { ...options, findings: [{ id: "f1", released: false }] });
    await expect(plugin.tool("write_down", { finding: "f1", text: "x" })).rejects.toThrow(/doesn't exist/);
    await expect(plugin.tool("write_down", { finding: "f9", text: "x" })).rejects.toThrow(/doesn't exist/);
  });
});
