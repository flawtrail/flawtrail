import { CORE_TOOL_WORDS, toolFieldSchema, toolSchema } from "@flawtrail/plugin-kit";
import { describe, expect, it, vi } from "vitest";
import {
  AgentInputError,
  JSONRPC,
  MCP_INPUTS,
  MCP_PROTOCOL_VERSIONS,
  MCP_TOOLS,
  agentFindingSchema,
  cleanCwe,
  decodeAgentImage,
  handleMcpPayload,
  httpUrls,
  importedNarrative,
  isMcpTool,
  mcpToolText,
  mergeAffectedLists,
  parseMcpBody,
  toolNeeds,
  unknownTool,
  type McpContext,
} from "../server/utils/agent-tools";
import { agentNarrative } from "../server/utils/agent-text";
import type { ActivePlugin } from "../server/utils/plugins/active";
import { describeTool, readToolInput } from "../server/utils/plugins/tools";

// The agent protocol without the database: MCP JSON-RPC dispatch, the input
// schemas agents see, and the conversions applied to what they send.

const ctx = (over: Partial<McpContext> = {}): McpContext => ({ listTools: async () => MCP_TOOLS, callTool: vi.fn(async (name) => (isMcpTool(name) ? mcpToolText({ ok: true }) : Promise.reject(unknownTool(name)))), ...over });
const call = (method: string, params?: unknown, id: number | string = 1) => ({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });

describe("MCP dispatch", () => {
  it("negotiates the protocol version", async () => {
    const r = (await handleMcpPayload(call("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } }), ctx())) as { result: Record<string, unknown> };
    expect(r.result.protocolVersion).toBe("2025-03-26");
    expect(r.result.capabilities).toEqual({ tools: { listChanged: false } });
    expect((r.result.serverInfo as { name: string }).name).toBe("flawtrail");
    expect(String(r.result.instructions)).toMatch(/scope/);

    const latest = (await handleMcpPayload(call("initialize", { protocolVersion: "1999-01-01" }), ctx())) as { result: { protocolVersion: string } };
    expect(latest.result.protocolVersion).toBe(MCP_PROTOCOL_VERSIONS[0]);
  });

  it("lists every tool with an object input schema", async () => {
    const r = (await handleMcpPayload(call("tools/list"), ctx())) as { result: { tools: typeof MCP_TOOLS } };
    expect(r.result.tools.map((t) => t.name).sort()).toEqual(["add_asset_relationship", "add_asset_screenshot", "add_comment", "add_evidence", "add_lead", "add_report_section", "cancel_request", "check_theme", "create_engagement", "get_api_schema_diff", "get_api_schema_history", "get_asset", "get_asset_graph", "get_asset_observations", "get_engagement", "get_finding", "get_report", "get_route_history", "get_route_schema_diff", "get_upload_address", "import_inventory_scan", "import_scan", "list_asset_relationships", "list_changes", "list_engagements", "list_findings", "list_inventories", "list_inventory_observations", "list_leads", "list_my_reports", "list_my_requests", "list_themes", "log_activity", "log_note", "preview_theme", "read_evidence", "read_theme", "remove_asset_relationship", "remove_evidence", "report_api_schema", "report_assets", "report_to_inbox", "search_assets", "submit_finding", "update_evidence", "update_finding", "update_inbox_report", "update_lead", "write_report_section", "write_theme"]);
    for (const t of r.result.tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.description.length).toBeGreaterThan(40);
    }
    const submit = r.result.tools.find((t) => t.name === "submit_finding")!;
    expect(submit.inputSchema.required).toEqual(expect.arrayContaining(["engagementId", "title"]));
    expect(Object.keys(submit.inputSchema.properties as object)).toEqual(expect.arrayContaining(["evidence", "fingerprint", "cvssVector", "steps"]));
    expect(submit.annotations.readOnlyHint).toBe(false);
    expect(r.result.tools.filter((t) => ["get_engagement", "list_themes", "read_theme", "preview_theme"].includes(t.name)).map((t) => t.annotations.readOnlyHint)).toEqual([true, true, true, true]);
  });

  it("starts every tool with a word that plugins can't start theirs with", () => {
    expect(MCP_TOOLS.filter((t) => !CORE_TOOL_WORDS.has(t.name.split("_")[0]!)).map((t) => t.name)).toEqual([]);
  });

  it("knows what a token needs for each tool", () => {
    const needing = (...needs: string[]) => MCP_TOOLS.map((t) => t.name).filter((name) => (toolNeeds(name) ?? []).join() === needs.join()).sort();
    expect(needing("findings")).toEqual(["add_comment", "add_evidence", "cancel_request", "remove_evidence", "report_to_inbox", "submit_finding", "update_evidence", "update_inbox_report"]);
    expect(needing("findings", "themes")).toEqual(["get_upload_address"]);
    expect(needing("findings", "report")).toEqual(["update_finding"]);
    expect(needing("themes")).toEqual(["check_theme", "list_themes", "preview_theme", "read_theme", "write_theme"]);
    expect(needing("report")).toEqual(["add_report_section", "get_report", "write_report_section"]);
    expect(needing("log")).toEqual(["add_lead", "log_activity", "log_note", "update_lead"]);
    expect(needing("imports")).toEqual(["import_scan"]);
    expect(needing("engagements")).toEqual(["create_engagement"]);
    expect(needing()).toEqual(["get_engagement", "get_finding", "list_changes", "list_engagements", "list_findings", "list_leads", "list_my_reports", "list_my_requests", "read_evidence"]);
  });

  it("passes tool calls through with their arguments", async () => {
    const c = ctx();
    const r = (await handleMcpPayload(call("tools/call", { name: "get_engagement", arguments: { engagementId: "e1" } }), c)) as { result: { content: { text: string }[] } };
    expect(c.callTool).toHaveBeenCalledWith("get_engagement", { engagementId: "e1" });
    expect(JSON.parse(r.result.content[0]!.text)).toEqual({ ok: true });
  });

  it("answers protocol errors with JSON-RPC codes", async () => {
    const unknownTool = (await handleMcpPayload(call("tools/call", { name: "rm_rf" }), ctx())) as { error: { code: number } };
    expect(unknownTool.error.code).toBe(JSONRPC.INVALID_PARAMS);
    const unknownMethod = (await handleMcpPayload(call("resources/list"), ctx())) as { error: { code: number } };
    expect(unknownMethod.error.code).toBe(JSONRPC.METHOD_NOT_FOUND);
    const bad = (await handleMcpPayload({ id: 3, method: "ping" }, ctx())) as { error: { code: number } };
    expect(bad.error.code).toBe(JSONRPC.INVALID_REQUEST);
    const parse = parseMcpBody("{nope");
    expect(parse.ok).toBe(false);
    expect(!parse.ok && (parse.response as { error: { code: number } }).error.code).toBe(JSONRPC.PARSE);
  });

  it("doesn't answer notifications and client responses", async () => {
    expect(await handleMcpPayload({ jsonrpc: "2.0", method: "notifications/initialized" }, ctx())).toBeNull();
    expect(await handleMcpPayload({ jsonrpc: "2.0", id: 9, result: {} }, ctx())).toBeNull();
  });

  it("handles batches", async () => {
    const out = (await handleMcpPayload([{ jsonrpc: "2.0", method: "notifications/initialized" }, call("ping", undefined, "a"), call("ping", undefined, "b")], ctx())) as { id: string }[];
    expect(out.map((r) => r.id)).toEqual(["a", "b"]);
    expect(await handleMcpPayload([{ jsonrpc: "2.0", method: "notifications/initialized" }], ctx())).toBeNull();
    expect(((await handleMcpPayload([], ctx())) as { error: { code: number } }).error.code).toBe(JSONRPC.INVALID_REQUEST);
  });

  it("turns an unexpected failure into an internal error", async () => {
    const r = (await handleMcpPayload(call("tools/call", { name: "list_engagements", arguments: {} }), ctx({ callTool: async () => Promise.reject(new Error("db down")) }))) as { error: { code: number; message: string } };
    expect(r.error.code).toBe(JSONRPC.INTERNAL);
    expect(r.error.message).not.toMatch(/db down/);
  });
});

describe("tools of plugins that ask first", () => {
  const field = { key: "text", label: "Text", description: "What to say.", type: "text" };
  const tool = (level: string) => toolSchema.parse({ id: "call_out", title: "Call out", description: "Says it on the air.", level, input: [field] });
  const described = (level: string) => describeTool({ name: "radio_call_out", tool: tool(level), plugin: { package: { manifest: { name: "Radio" } } } as ActivePlugin });

  it("take keep_earlier from Flawtrail, and the others refuse it", () => {
    expect(Object.keys(described("ask").inputSchema.properties as object)).toEqual(["text", "keep_earlier"]);
    expect(described("ask").inputSchema).toMatchObject({ required: ["text"], additionalProperties: false });
    expect(described("ask").description).toContain("cancel_request takes it back while it waits.");
    expect(readToolInput(tool("ask"), { text: "Hi", keep_earlier: true })).toEqual({ text: "Hi", keep_earlier: true });
    for (const level of ["read", "write"]) {
      expect(Object.keys(described(level).inputSchema.properties as object)).toEqual(["text"]);
      expect(() => readToolInput(tool(level), { text: "Hi", keep_earlier: true })).toThrow(AgentInputError);
    }
  });

  it("can't have a field of their own that is called the same", () => {
    expect(toolFieldSchema.safeParse(field).success).toBe(true);
    expect(toolFieldSchema.safeParse({ ...field, key: "keep_earlier" }).success).toBe(false);
  });
});

describe("agent input", () => {
  it("takes a reason for a cancelled request, or none", () => {
    expect(MCP_INPUTS.cancel_request.parse({ requestId: "r1" })).toEqual({ requestId: "r1", reason: "" });
    expect(MCP_INPUTS.cancel_request.safeParse({ requestId: "r1", reason: "x".repeat(301) }).success).toBe(false);
    expect(MCP_INPUTS.cancel_request.safeParse({ reason: "Handed in by hand" }).success).toBe(false);
  });

  it("fills in defaults and caps evidence", () => {
    const f = agentFindingSchema.parse({ title: "  IDOR on orders  " });
    expect(f).toMatchObject({ title: "IDOR on orders", affected: [], references: [], evidence: [] });
    const ev = { kind: "text", body: "x" };
    expect(agentFindingSchema.safeParse({ title: "x", evidence: Array(11).fill(ev) }).success).toBe(false);
    expect(agentFindingSchema.safeParse({ title: "" }).success).toBe(false);
    expect(MCP_INPUTS.submit_finding.safeParse({ title: "x" }).success).toBe(false);
  });

  it("turns plain text into a document", () => {
    const d = agentNarrative("First paragraph\nsame paragraph\n\n- one\n- two", "steps")!;
    expect(d.type).toBe("doc");
    expect(d.content!.map((n) => n.type)).toEqual(["paragraph", "bulletList"]);
    expect(agentNarrative("   ", "steps")).toBeNull();
    expect(agentNarrative(null, "steps")).toBeNull();
  });

  it("checks documents against the editor schema", () => {
    const ok = agentNarrative({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] }, "impact");
    expect(ok?.content?.[0]?.type).toBe("paragraph");
    expect(() => agentNarrative({ type: "doc", content: [{ type: "marquee" }] }, "impact")).toThrow(AgentInputError);
  });

  it("rebuilds scanner documents the editor can't take", () => {
    const d = importedNarrative({ type: "doc", content: [{ type: "marquee", content: [{ type: "text", text: "Still readable" }] }] });
    expect(JSON.stringify(d)).toContain("Still readable");
    expect(importedNarrative(null)).toBeNull();
  });

  it("merges affected assets without duplicates", () => {
    expect(mergeAffectedLists(["https://a/x"], [" https://a/x ", "https://a/y", "https://a/y"])).toEqual({ list: ["https://a/x", "https://a/y"], added: 1 });
    expect(mergeAffectedLists(["a"], ["b", "c", "d"], 2)).toEqual({ list: ["a", "b"], added: 1 });
    expect(mergeAffectedLists([], ["", "  "])).toEqual({ list: [], added: 0 });
  });

  it("normalises CWE ids and references", () => {
    expect(cleanCwe("CWE-639")).toBe("639");
    expect(cleanCwe(79)).toBe("79");
    expect(cleanCwe("cwe639")).toBe("639");
    expect(cleanCwe("XSS")).toBe("");
    expect(httpUrls(["https://owasp.org/x", "javascript:alert(1)", "not a url", "https://owasp.org/x", "ftp://x"])).toEqual(["https://owasp.org/x"]);
  });

  it("decodes screenshots and refuses junk", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    expect(decodeAgentImage(`data:image/png;base64,${png.toString("base64")}`)).toEqual(png);
    expect(decodeAgentImage(png.toString("base64"))).toEqual(png);
    expect(() => decodeAgentImage("not base64!")).toThrow(AgentInputError);
    expect(() => decodeAgentImage(Buffer.alloc(9 * 1024 * 1024).toString("base64"))).toThrow(/larger/);
  });
});
