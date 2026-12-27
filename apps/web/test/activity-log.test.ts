import { describe, expect, it } from "vitest";
import { ACTIVITY_LOG, LOG_CALL_MAX, LOG_TEXT, activityAsked, build, docToMarkdown, inEveryEvent } from "@flawtrail/core";
import { MCP_INPUTS, MCP_TOOLS, agentLogPatchSchema, agentLogQuery, agentLogSchema, logFormSchema } from "../server/utils/agent-tools";

// What an entry of the activity log can be. Who sees and changes one, and what the
// database makes of the filters, is in e2e/activity-log.spec.ts.

const NOW = new Date().toISOString();
const entry = (change: object = {}) => ({ startedAt: "2026-12-04T14:05:00+01:00", tool: "nmap", ...change });
const why = (e: object) => agentLogSchema.safeParse({ entries: [e] }).error?.issues[0]?.message ?? "";

describe("an entry from an agent or a tool", () => {
  it("is taken with little, and tidied", () => {
    expect(agentLogSchema.parse({ entries: [entry({ tool: "  nmap\n", command: "\x1b[1mnmap\x1b[0m -sV \u0000x\r\n", target: "a.example\n b.example" })] }).entries[0]).toMatchObject({ tool: "nmap", command: "nmap -sV x", target: "a.example b.example" });
  });

  it.each([
    ["no tool", { tool: "" }, "Say what tool"],
    ["a tool of nothing", { tool: " \u0007 " }, "Say what tool"],
    ["a time without its offset", { startedAt: "2026-12-04T14:05:00" }, "with its offset"],
    ["a day only", { startedAt: "2026-12-04" }, "with its offset"],
    ["tomorrow", { startedAt: new Date(Date.now() + 86_400_000).toISOString() }, "in the future"],
    ["an end in the future", { startedAt: NOW, endedAt: new Date(Date.now() + 86_400_000).toISOString() }, "in the future"],
    ["long ago", { startedAt: "1970-01-01T00:00:00Z" }, "before the year 2000"],
    ["an end before its start", { endedAt: "2026-12-04T13:04:00Z" }, "ends before it starts"],
    ["too long a command", { command: "x".repeat(LOG_TEXT.command + 1) }, "4000"],
    ["too much output", { output: "x".repeat(LOG_TEXT.output + 1) }, "10000"],
    ["too many tags", { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, "20"],
  ])("isn't taken with %s", (_, change, says) => expect(why(entry(change))).toContain(says));

  it("comes with at most 200 others", () => {
    expect(agentLogSchema.safeParse({ entries: [] }).success).toBe(false);
    expect(agentLogSchema.safeParse({ entries: Array.from({ length: LOG_CALL_MAX }, () => entry()) }).success).toBe(true);
    expect(agentLogSchema.safeParse({ entries: Array.from({ length: LOG_CALL_MAX + 1 }, () => entry()) }).success).toBe(false);
  });

  it("can be finished, and nothing else about it changes", () => {
    expect(agentLogPatchSchema.parse({ endedAt: NOW, outcome: "Done", startedAt: "2020-01-01T00:00:00Z", target: "other.example", who: "Somebody" })).toEqual({ endedAt: NOW, outcome: "Done" });
    expect(agentLogPatchSchema.parse({ findingId: "f1" })).toEqual({ findingId: "f1" });
    expect(agentLogPatchSchema.safeParse({ tool: "x" }).error?.issues[0]?.message).toContain("Nothing to change");
  });

  it("is asked for a page at a time", () => {
    expect(agentLogQuery.parse({})).toEqual({ limit: 50 });
    expect(agentLogQuery.safeParse({ limit: "1000" }).success).toBe(false);
    expect(agentLogQuery.safeParse({ from: "yesterday" }).success).toBe(false);
  });

  it("tells an agent over MCP what to send", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "log_activity")!;
    expect(tool.annotations.readOnlyHint).toBe(false);
    const { entries } = (tool.inputSchema as { properties: { entries: { items: { required: string[]; properties: Record<string, { description: string; maxLength?: number }> } } } }).properties;
    expect(entries.items.required.sort()).toEqual(["startedAt", "tool"]);
    for (const [name, p] of Object.entries(entries.items.properties)) expect(p.description, name).toBeTruthy();
    expect(entries.items.properties.command!.maxLength).toBe(LOG_TEXT.command);
    expect(MCP_INPUTS.log_activity.safeParse({ entries: [entry()] }).success).toBe(false);
  });
});

describe("an entry from the form", () => {
  it("says something of what was done", () => {
    expect(logFormSchema.safeParse({ startedAt: NOW, target: "a.example" }).success).toBe(true);
    expect(logFormSchema.safeParse({ startedAt: NOW, description: "Called the customer" }).success).toBe(true);
    expect(logFormSchema.safeParse({ startedAt: NOW, source: "203.0.113.24", outcome: "x" }).error?.issues[0]?.message).toContain("Write what was done");
  });
});

describe("where the log shows up", () => {
  it("isn't in what goes to a webhook for every event", () => {
    expect(["logged_activity", "changed_log", "deleted_log", "added_note"].map((a) => inEveryEvent(a as "added_note"))).toEqual([false, false, true, true]);
  });

  it("goes in a report only when a section shows it, and only what that shows", () => {
    const { cmp, doc, p } = build;
    expect(activityAsked([null, doc(p("Text"))])).toBeNull();
    expect(activityAsked([doc(cmp(ACTIVITY_LOG, {}))])).toEqual({ commands: false, who: true, source: true, all: true, tags: [] });
    expect(activityAsked([doc(cmp(ACTIVITY_LOG, { showWho: false, showSource: false, tag: "recon" })), doc(cmp(ACTIVITY_LOG, { showWho: false, showSource: false, tag: "web", showCommands: true }))])).toEqual({ commands: true, who: false, source: false, all: false, tags: ["recon", "web"] });
    expect(activityAsked([doc(cmp(ACTIVITY_LOG, { tag: "recon" }), cmp(ACTIVITY_LOG, {}))])).toMatchObject({ all: true, tags: ["recon"] });
    // Plugins and agents read the report as Markdown, which has the text and not the log.
    expect(docToMarkdown(doc(cmp(ACTIVITY_LOG, {})))).not.toContain("nmap");
  });
});
