import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

// The Model Context Protocol over standard input and output: one JSON-RPC message a line. Only
// tools, which is all this kit has. The app answers the same way (apps/web/server/utils/agent-tools.ts).

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const CODES = { parse: -32700, request: -32600, method: -32601, params: -32602 } as const;
/** Of one message. What an agent says to these tools is short. */
const LONGEST = 1024 * 1024;

export interface ToolResult {
  content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[];
  isError?: boolean;
}
export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: object;
  /** `told` says how far it is, to who wants to hear it. */
  run: (args: Record<string, unknown>, told: (message: string, done: number, of: number) => void) => Promise<ToolResult>;
}
export interface About {
  name: string;
  title: string;
  version: string;
  instructions: string;
}

type Id = string | number;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Answers until the other side has no more to say. */
export async function answerAll(about: About, tools: Tool[], input: Readable, output: Writable): Promise<void> {
  const send = (message: object) => void output.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const refuse = (id: Id | null, code: number, message: string) => send({ id, error: { code, message } });
  /** One after the other: they share a browser. */
  let line: Promise<unknown> = Promise.resolve();
  const waiting = new Set<Id>();

  const call = (id: Id, params: Record<string, unknown>) => {
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) return refuse(id, CODES.params, `Unknown tool: ${String(params.name).slice(0, 60)}`);
    const token = isObject(params._meta) ? params._meta.progressToken : undefined;
    waiting.add(id);
    line = line.then(async () => {
      if (!waiting.has(id)) return;
      const result = await tool.run(isObject(params.arguments) ? params.arguments : {}, (message, progress, total) => {
        if (waiting.has(id) && (typeof token === "string" || typeof token === "number")) send({ method: "notifications/progress", params: { progressToken: token, progress, total, message } });
      });
      if (waiting.delete(id)) send({ id, result });
    });
  };

  const hear = (m: unknown) => {
    if (!isObject(m) || m.jsonrpc !== "2.0") return refuse(null, CODES.request, "This isn't a JSON-RPC 2.0 message.");
    const id = typeof m.id === "string" || typeof m.id === "number" ? m.id : undefined;
    const params = isObject(m.params) ? m.params : {};
    if (id === undefined) {
      if (m.method === "notifications/cancelled") waiting.delete(params.requestId as Id);
      return;
    }
    switch (m.method) {
      case undefined:
        // An answer, and nothing was asked.
        return;
      case "initialize":
        return send({
          id,
          result: {
            protocolVersion: VERSIONS.find((v) => v === params.protocolVersion) ?? VERSIONS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: about.name, title: about.title, version: about.version },
            instructions: about.instructions,
          },
        });
      case "ping":
        return send({ id, result: {} });
      case "tools/list":
        return send({
          id,
          result: { tools: tools.map(({ run: _, ...tool }) => ({ ...tool, annotations: { title: tool.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } })) },
        });
      case "tools/call":
        return call(id, params);
      default:
        return refuse(id, CODES.method, `Method not found: ${String(m.method).slice(0, 60)}`);
    }
  };

  for await (const said of createInterface({ input, crlfDelay: Infinity })) {
    if (!said.trim()) continue;
    if (said.length > LONGEST) {
      refuse(null, CODES.request, "This message is too long.");
      continue;
    }
    let message: unknown;
    try {
      message = JSON.parse(said);
    } catch {
      refuse(null, CODES.parse, "This isn't JSON.");
      continue;
    }
    // Older clients can send several at once.
    for (const m of Array.isArray(message) ? message : [message]) hear(m);
  }
}
