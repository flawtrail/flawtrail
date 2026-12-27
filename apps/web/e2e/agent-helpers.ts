import type { APIRequestContext, PlaywrightWorkerArgs } from "@playwright/test";
import { expect } from "@playwright/test";

// The seeded agent with a token of its own, and the tools it uses over MCP.

export interface Agent {
  id: string;
  tokenId: string;
  api: APIRequestContext;
}
/** What a new token is asked for with: all that an agent does in the engagements it is on, or only reading. */
export const tokenFor = (name: string, access: "read" | "write" = "write") => ({ name, rights: access === "write" ? ["findings", "log", "imports"] : [], everywhere: true, expiresInDays: 1 });

export async function agentWith(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string, admin: APIRequestContext, access: "read" | "write"): Promise<Agent> {
  const { id } = ((await (await admin.get("/api/agents")).json()) as { id: string; name: string }[]).find((a) => a.name === "Recon agent")!;
  const token = (await (await admin.post(`/api/agents/${id}/tokens`, { data: tokenFor(`e2e ${access}`, access) })).json()) as { id: string; secret: string };
  const api = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${token.secret}` } });
  return { id, tokenId: token.id, api };
}

export async function rpc<T>(api: APIRequestContext, method: string, params: object = {}): Promise<T> {
  const r = await api.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method, params } });
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()).result;
}
/** What a tool answered, or what it says went wrong. */
export async function use(api: APIRequestContext, name: string, args: object = {}): Promise<{ text: string; value?: Record<string, unknown>; error?: string }> {
  const r = await rpc<{ isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> }>(api, "tools/call", { name, arguments: args });
  const text = r.content.map((c) => c.text).join("\n");
  return r.isError ? { text, error: text } : { text, value: r.structuredContent };
}
