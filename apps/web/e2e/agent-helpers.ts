import type { APIRequestContext, PlaywrightWorkerArgs } from "@playwright/test";
import { expect } from "@playwright/test";

// The seeded agent with an API key of its own, and the tools it uses over MCP.

export interface Agent {
  id: string;
  tokenId: string;
  api: APIRequestContext;
}
/** What a new key is asked for with: all that an agent does in these engagements, or only reading. "all": in every one its owner can write in. */
export const tokenFor = (name: string, where: "all" | string[], access: "read" | "write" = "write") => ({ name, rights: access === "write" ? ["findings", "log", "imports"] : [], all: where === "all", engagementIds: where === "all" ? [] : where, expiresInDays: 1 });

export interface Recon {
  id: string;
  /** Those it is on the team of. */
  on: string[];
}
export async function reconAgent(admin: APIRequestContext): Promise<Recon> {
  const { id, engagements } = ((await (await admin.get("/api/agents")).json()) as { id: string; name: string; engagements: { id: string }[] }[]).find((a) => a.name === "Recon agent")!;
  return { id, on: engagements.map((e) => e.id) };
}

/** `more`: engagements it is put on for this, besides those it is on. */
export async function agentWith(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string, admin: APIRequestContext, access: "read" | "write", more: string[] = []): Promise<Agent> {
  const { id, on } = await reconAgent(admin);
  const issued = await admin.post(`/api/agents/${id}/tokens`, { data: tokenFor(`e2e ${access}`, [...on, ...more], access) });
  expect(issued.status(), await issued.text()).toBe(201);
  const token = (await issued.json()) as { id: string; secret: string };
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
