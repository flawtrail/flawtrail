import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { expect } from "./fixtures";

// An MCP client as they come: it knows one address, finds out the rest, sends
// the person to a page and waits for the answer at an address of its own. A tool
// that uses the REST API does the same with the address of that.

export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
}

export class McpClient {
  clientId = "";
  verifier = "";
  state = "";
  tokens: Tokens | null = null;
  private meta!: { issuer: string; authorization_endpoint: string; token_endpoint: string; registration_endpoint: string; revocation_endpoint: string };

  private constructor(
    private readonly http: APIRequestContext,
    readonly mcp: string,
    readonly redirectUri: string,
    private readonly server: Server | null,
    private readonly answers: URL[],
  ) {}

  /** `redirectUri`: an app on a website. Otherwise a program on this computer, listening on a free port. */
  static async start(http: APIRequestContext, mcp: string, name = "Claude Code", redirectUri?: string): Promise<McpClient> {
    const answers: URL[] = [];
    const server = redirectUri ? null : createServer((req, res) => {
      const url = new URL(req.url!, "http://localhost");
      if (url.pathname === "/callback") answers.push(url);
      res.setHeader("content-type", "text/html");
      res.end("<!doctype html><title>Done</title><link rel=icon href=data:,>You can close this page.");
    });
    if (server) await new Promise<void>((done) => server.listen(0, "localhost", done));
    const c = new McpClient(http, mcp, redirectUri ?? `http://localhost:${(server!.address() as AddressInfo).port}/callback`, server, answers);
    await c.discover(name);
    return c;
  }
  stop() {
    this.server?.close();
  }

  private async discover(name: string) {
    const refused = this.mcp.endsWith("/api/v1") ? await this.http.get(`${this.mcp}/me`) : await this.http.post(this.mcp, { data: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } });
    expect(refused.status()).toBe(401);
    const where = /resource_metadata="([^"]+)"/.exec(refused.headers()["www-authenticate"] ?? "")?.[1];
    expect(where).toBeTruthy();
    const resource = (await (await this.http.get(where!)).json()) as { resource: string; authorization_servers: string[] };
    expect(resource.resource).toBe(this.mcp);
    this.meta = await (await this.http.get(`${resource.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
    expect(this.meta.issuer).toBe(resource.authorization_servers[0]);
    const registered = await this.http.post(this.meta.registration_endpoint, { data: { client_name: name, redirect_uris: [this.redirectUri], token_endpoint_auth_method: "none" } });
    expect(registered.status(), await registered.text()).toBe(201);
    this.clientId = ((await registered.json()) as { client_id: string }).client_id;
  }

  /** The address to open in the browser. */
  authorizeUrl(change: Record<string, string | null> = {}): string {
    this.verifier = randomBytes(32).toString("base64url");
    this.state = randomBytes(12).toString("base64url");
    const url = new URL(this.meta.authorization_endpoint);
    const q = { response_type: "code", client_id: this.clientId, redirect_uri: this.redirectUri, code_challenge: createHash("sha256").update(this.verifier).digest("base64url"), code_challenge_method: "S256", state: this.state, scope: "read submit", resource: this.mcp, ...change };
    for (const [k, v] of Object.entries(q)) if (v !== null) url.searchParams.set(k, v);
    return url.href;
  }

  /** What the browser brought back, once it did. */
  async answer(): Promise<URLSearchParams> {
    await expect.poll(() => this.answers.length, { message: "the browser came back to the app" }).toBeGreaterThan(0);
    return this.check(this.answers.shift()!.href);
  }
  check(to: string): URLSearchParams {
    const q = new URL(to).searchParams;
    expect(q.get("state")).toBe(this.state);
    expect(q.get("iss")).toBe(this.meta.issuer);
    return q;
  }

  token(form: Record<string, string>): Promise<APIResponse> {
    return this.http.post(this.meta.token_endpoint, { form });
  }
  redeem(code: string, change: Record<string, string> = {}): Promise<APIResponse> {
    return this.token({ grant_type: "authorization_code", client_id: this.clientId, code, code_verifier: this.verifier, redirect_uri: this.redirectUri, resource: this.mcp, ...change });
  }
  refresh(refreshToken = this.tokens!.refresh_token, change: Record<string, string> = {}): Promise<APIResponse> {
    return this.token({ grant_type: "refresh_token", client_id: this.clientId, refresh_token: refreshToken, resource: this.mcp, ...change });
  }
  revoke(token: string): Promise<APIResponse> {
    return this.http.post(this.meta.revocation_endpoint, { form: { token, client_id: this.clientId } });
  }
  async keep(res: APIResponse): Promise<Tokens> {
    expect(res.status(), await res.text()).toBe(200);
    expect(res.headers()["cache-control"]).toBe("no-store");
    return (this.tokens = (await res.json()) as Tokens);
  }

  request(body: object, token = this.tokens!.access_token): Promise<APIResponse> {
    return this.http.post(this.mcp, { data: { jsonrpc: "2.0", id: 1, ...body }, headers: { authorization: `Bearer ${token}` } });
  }
  /** Calls the REST API, at a path under the address it connected to. */
  call(method: "GET" | "POST" | "PATCH", path: string, data?: object, token = this.tokens!.access_token): Promise<APIResponse> {
    return this.http.fetch(`${new URL(this.mcp).origin}/api/v1${path}`, { method, data, headers: { authorization: `Bearer ${token}` } });
  }
  /** Uses a tool and gives what it answered. Its own errors come back as `error`. */
  async tool<T = Record<string, unknown>>(name: string, args: object = {}): Promise<T & { error?: string }> {
    const res = await this.request({ method: "tools/call", params: { name, arguments: args } });
    expect(res.status(), await res.text()).toBe(200);
    const { result } = (await res.json()) as { result: { isError?: boolean; content: { text: string }[] } };
    return result.isError ? ({ error: result.content[0]!.text } as T & { error: string }) : (JSON.parse(result.content[0]!.text) as T);
  }
  /** The tools it is offered. */
  async toolNames(): Promise<string[]> {
    const { result } = (await (await this.request({ method: "tools/list" })).json()) as { result: { tools: { name: string }[] } };
    return result.tools.map((t) => t.name);
  }
  /** Whether its token still opens the door. */
  async status(): Promise<number> {
    return (await this.request({ method: "tools/list" })).status();
  }
}
