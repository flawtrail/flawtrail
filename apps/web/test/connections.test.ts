import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as access from "../server/utils/access";
import * as rights from "../server/utils/agent-rights";
import * as auth from "../server/utils/auth";
import * as connections from "../server/utils/connections";
import { OAuthError, readAuthorizeRequest, registerClient, type AuthorizeRequest } from "../server/utils/oauth";

// What a token opens, and what it never does: tokens of one address at the
// other, stolen ones, and more rights than somebody gave. The database is a few
// lists here; e2e/rest-connect.spec.ts tries the same against a running server.

const ORIGIN = "https://flawtrail.example";
vi.stubEnv("SECRETS_KEY", "test-secret-key-that-is-long-enough-123");
vi.stubEnv("NUXT_PUBLIC_ORIGIN", ORIGIN);
type Row = Record<string, unknown> & { id: string };
const db = { connections: [] as Row[], tokens: [] as Row[], apiTokens: [] as Row[], org: { connectApps: true, aiBlockedLabels: ["secret"] } };
const recorded: { action: string; metadata: Record<string, unknown> }[] = [];

const person = (change: object = {}) => ({ id: "p", kind: "human", name: "Aisha Rahman", email: "a@x.example", title: "", vendorId: null, isActive: true, customers: null, role: { key: "pentester", name: "Pentester", permissions: ["findings.write", "imports.run"] }, ...change });
const agent = (change: object = {}) => ({ id: "a", kind: "agent", name: "Burp, for Aisha Rahman", email: "app@agents.invalid", title: "", vendorId: null, isActive: true, customers: null, role: { key: "agent", name: "AI agent", permissions: ["agent.submit", "imports.run"] }, ...change });
const connectionOf = (t: Row) => db.connections.find((c) => c.id === t.connectionId)!;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

const prisma = {
  orgSettings: { findUnique: async () => db.org },
  engagement: { findMany: async ({ where }: { where: { AND: [{ id: { in: string[] } }, unknown] } }) => where.AND[0].id.in.map((id) => ({ id })), count: async () => 0 },
  role: { findUnique: async () => ({ id: "role" }) },
  user: { upsert: async () => ({ id: "a", name: "Burp, for Aisha Rahman", isActive: true }) },
  engagementMember: { findMany: async () => [], createMany: async () => ({ count: 1 }) },
  apiToken: { findUnique: async ({ where }: { where: { tokenHash?: string; id?: string } }) => db.apiTokens.find((t) => t.tokenHash === where.tokenHash || t.id === where.id) ?? null, update: async () => ({}) },
  agentConnection: {
    findUnique: async ({ where }: { where: { id: string } }) => db.connections.find((c) => c.id === where.id) ?? null,
    findMany: async () => db.connections,
    deleteMany: async () => ({ count: 0 }),
    update: async ({ where, data }: { where: { id: string }; data: object }) => Object.assign(db.connections.find((c) => c.id === where.id)!, data),
    updateMany: async ({ where, data }: { where: { id: string }; data: object }) => {
      const rows = db.connections.filter((c) => c.id === where.id && !c.endedAt);
      for (const r of rows) Object.assign(r, data);
      return { count: rows.length };
    },
    create: async ({ data: { tokens, ...data } }: { data: Row & { tokens: { create: object } } }) => {
      const row = { endedAt: null, startedAt: null, lastUsedAt: null, createdAt: new Date(), ...data, id: `c${db.connections.length + 1}`, user: person(), agent: agent() };
      db.connections.push(row);
      db.tokens.push({ usedAt: null, ...tokens.create, id: `t${db.tokens.length + 1}`, connectionId: row.id });
      return row;
    },
  },
  agentConnectionToken: {
    findUnique: async ({ where }: { where: { tokenHash: string } }) => {
      const t = db.tokens.find((x) => x.tokenHash === where.tokenHash);
      return t ? { ...t, connection: connectionOf(t) } : null;
    },
    updateMany: async ({ where, data }: { where: { id?: string; fromId?: string; kind?: string }; data: object }) => {
      const rows = db.tokens.filter((t) => (where.id ? t.id === where.id : t.fromId === where.fromId && t.kind === where.kind) && !t.usedAt);
      for (const r of rows) Object.assign(r, data);
      return { count: rows.length };
    },
    deleteMany: async ({ where }: { where: { connectionId?: string; fromId?: string; kind?: string } }) => {
      if (where.fromId) db.tokens = db.tokens.filter((t) => t.fromId !== where.fromId || t.kind !== where.kind);
      else if (!where.kind) db.tokens = db.tokens.filter((t) => t.connectionId !== where.connectionId);
      return { count: 0 };
    },
    createMany: async ({ data }: { data: object[] }) => void db.tokens.push(...data.map((d, i) => ({ usedAt: null, ...d, id: `t${db.tokens.length + i + 1}` }) as unknown as Row)),
  },
  $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
};

interface Event {
  headers: Record<string, string>;
  answered: Record<string, string>;
}
const nitro = {
  prisma,
  createError: (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o),
  getHeader: (e: Event, name: string) => e.headers[name],
  setResponseHeader: (e: Event, name: string, value: string) => void (e.answered[name] = value),
  throttle: async () => undefined,
  throttleKey: async () => undefined,
  keptIp: () => null,
  hashSecret: sha,
  recordActivity: async (_: unknown, a: { action: string; metadata: Record<string, unknown> }) => void recorded.push(a),
  can: (u: { permissions: string[] }, p: string) => u.permissions.includes(p),
};
for (const [name, value] of Object.entries({ ...access, ...auth, ...rights, ...connections, ...nitro })) vi.stubGlobal(name, value);

beforeEach(() => {
  Object.assign(db, { connections: [], tokens: [], apiTokens: [], org: { connectApps: true, aiBlockedLabels: ["secret"] } });
  recorded.length = 0;
});

const event = (token?: string) => ({ headers: token ? { authorization: `Bearer ${token}` } : {}, answered: {} }) as Event;
const as = (e: Event) => e as unknown as Parameters<typeof auth.requireApiToken>[0];
const me = () => auth.accountOf(person() as never);
const client = registerClient({ client_name: "Burp", redirect_uris: ["http://localhost/cb"] });
const verifier = randomBytes(32).toString("base64url");
const request = (at: "mcp" | "v1", scope: string): AuthorizeRequest => {
  const r = readAuthorizeRequest(`?${new URLSearchParams({ response_type: "code", client_id: client.id, redirect_uri: "http://localhost:1/cb", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource: `${ORIGIN}/api/${at}`, scope })}`, ORIGIN);
  if (!r.ok) throw new Error(r.problem);
  return r.request;
};
type Given = Partial<connections.Allowed>;
const allow = (at: "mcp" | "v1", scope: string, given: Given = {}) => connections.allowConnection(as(event()), me(), request(at, scope), { everywhere: false, engagementIds: ["e1"], scope: "write", direct: false, days: 90, ...given });
const redeem = async (at: "mcp" | "v1", scope: string, given?: Given) => connections.redeemCode(as(event()), client.id, at, await allow(at, scope, given), verifier, "http://localhost:1/cb");
const problem = async (run: Promise<unknown>) =>
  run.then(
    () => "",
    (e: unknown) => (e instanceof OAuthError ? e.code : ((e as { statusCode: number }).statusCode ?? String(e))),
  );
const v1 = (token: string, need: Parameters<typeof auth.requireApiToken>[1] = "read") => auth.requireApiToken(as(event(token)), need);
const mcp = (token: string) => connections.requireMcpCaller(as(event(token)));

describe("a token for one address", () => {
  it("opens that one, and not the other", async () => {
    const [rest, agents] = [await redeem("v1", "read submit"), await redeem("mcp", "read submit")];
    expect(await v1(rest.access_token, "findings")).toMatchObject({ id: "a", kind: "agent", rights: ["findings", "log", "imports"], actsFor: { id: "p", app: "Burp", engagementIds: ["e1"], direct: false } });
    expect(await mcp(agents.access_token)).toMatchObject({ id: "a", actsFor: { direct: false } });
    expect(await problem(mcp(rest.access_token))).toBe(401);
    expect(await problem(v1(agents.access_token))).toBe(401);
  });

  it("isn't traded for one to the other", async () => {
    const code = await allow("mcp", "read submit");
    expect(await problem(connections.redeemCode(as(event()), client.id, "v1", code, verifier, ""))).toBe("invalid_target");
    // Asking for the wrong one spends nothing, and gives nothing.
    const { access_token, refresh_token } = await connections.redeemCode(as(event()), client.id, "mcp", code, verifier, "");
    expect(await problem(connections.refreshTokens(as(event()), client.id, "v1", refresh_token))).toBe("invalid_target");
    // Without saying which, it stays what it was.
    const next = await connections.refreshTokens(as(event()), client.id, undefined, refresh_token);
    for (const t of [access_token, next.access_token]) expect(await problem(v1(t))).toBe(401);
  });

  it("says where to sign in, for the address that was asked", async () => {
    for (const token of [undefined, "mca_unknown", "mcr_x", "sk", "x"]) {
      const e = event(token);
      expect(await problem(auth.requireApiToken(as(e), "read"))).toBe(401);
      expect(e.answered["WWW-Authenticate"]).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/v1"`);
    }
    const e = event("mca_unknown");
    expect(await problem(connections.requireMcpCaller(as(e)))).toBe(401);
    expect(e.answered["WWW-Authenticate"]).toContain("/oauth-protected-resource/api/mcp");
  });

  it("is an access token, and none of the others", async () => {
    const code = await allow("v1", "read submit");
    expect(await problem(v1(code))).toBe(401);
    const { refresh_token } = await connections.redeemCode(as(event()), client.id, "v1", code, verifier, "");
    expect(await problem(v1(refresh_token))).toBe(401);
  });
});

describe("what somebody allowed", () => {
  it("is read only when they said so, whatever the app asked for", async () => {
    const t = await redeem("v1", "read submit direct", { scope: "read", direct: true });
    expect(t.scope).toBe("read");
    expect(await v1(t.access_token)).toMatchObject({ rights: [], actsFor: { direct: false } });
    for (const need of ["findings", "log", "imports", "engagements"] as const) expect(await problem(v1(t.access_token, need)), need).toBe(403);
  });

  it("is making engagements only with all of Flawtrail, and for somebody who plans them", async () => {
    const [some, all, reads] = [await redeem("v1", "read submit"), await redeem("v1", "read submit", { everywhere: true }), await redeem("v1", "read", { everywhere: true, scope: "read" })];
    const plans = person({ role: { key: "x", name: "x", permissions: ["findings.write", "engagements.manage"] } });
    expect(await problem(v1(all.access_token, "engagements"))).toBe(403);
    for (const c of db.connections) c.user = plans;
    expect(await v1(all.access_token, "engagements")).toMatchObject({ rights: ["findings", "log", "imports", "engagements"], actsFor: { everywhere: true } });
    for (const t of [some, reads]) expect(await problem(v1(t.access_token, "engagements"))).toBe(403);
  });

  it("is writing in their name only when the app asked for it and they chose it", async () => {
    const direct = async (at: "mcp" | "v1", scope: string, chose: boolean) => (await redeem(at, scope, { direct: chose })).scope;
    expect(await direct("v1", "direct", true)).toBe("read submit direct");
    expect(await direct("v1", "read submit direct", false)).toBe("read submit");
    expect(await direct("v1", "read submit", true)).toBe("read submit");
    expect(await direct("mcp", "read submit direct", true)).toBe("read submit");
    expect(recorded.filter((r) => r.action === "connected_app").map((r) => [r.metadata.for, r.metadata.access])).toEqual([
      ["/api/v1", "read, and write in their name"],
      ["/api/v1", "read and submit"],
      ["/api/v1", "read and submit"],
      ["/api/mcp", "read and submit"],
    ]);
  });

  it("is never widened when the tokens are renewed", async () => {
    const t = await redeem("v1", "read submit direct");
    const next = await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    expect(next.scope).toBe("read submit");
    expect((await v1(next.access_token)).actsFor!.direct).toBe(false);
  });

  it("isn't for whoever may not write findings", async () => {
    const lead = auth.accountOf(person({ role: { key: "x", name: "x", permissions: ["agents.manage"] } }) as never);
    expect(connections.mayWriteAs(lead, request("v1", "direct"))).toBe(false);
    expect(connections.mayWriteAs(me(), request("v1", "direct"))).toBe(true);
    expect(connections.mayWriteAs(me(), request("v1", "read submit"))).toBe(false);
  });

  it("shrinks with what they may do, at once", async () => {
    const t = await redeem("v1", "direct", { direct: true });
    const caller = await v1(t.access_token, "findings");
    expect(connections.writerOf(caller)).toMatchObject({ id: "p", name: "Aisha Rahman", kind: "human", tokenId: "c1" });
    const row = db.connections[0]!;
    // They still manage agents, but write no findings any more.
    row.user = person({ role: { key: "x", name: "x", permissions: ["agents.manage"] } });
    expect(connections.writerOf(await v1(t.access_token))).toBeNull();
    expect((await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token)).scope).toBe("read submit");
    row.user = person({ isActive: false });
    expect(await problem(v1(t.access_token))).toBe(401);
    row.user = person();
    row.agent = agent({ isActive: false });
    expect(await problem(v1(t.access_token))).toBe(401);
    row.agent = agent();
    db.org.connectApps = false;
    expect(await problem(v1(t.access_token))).toBe(401);
  });
});

/** As if it was spent that long ago. */
const spentAgo = (token: string, ms: number) => void (db.tokens.find((x) => x.tokenHash === sha(token))!.usedAt = new Date(Date.now() - ms));

describe("an answer that got lost", () => {
  it("can be had again, for a moment, and what was in it is dead", async () => {
    const t = await redeem("v1", "read submit");
    const lost = await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    const next = await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    expect((await v1(next.access_token)).id).toBe("a");
    expect(await problem(v1(lost.access_token))).toBe(401);
    // And it goes on from there.
    const after = await connections.refreshTokens(as(event()), client.id, "v1", next.refresh_token);
    expect((await v1(after.access_token)).id).toBe("a");
    expect(recorded.at(-1)?.action).not.toBe("app_token_reused");
  });

  it("ends everything when somebody has it after all", async () => {
    const t = await redeem("v1", "read submit");
    const first = await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    const second = await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    expect(await problem(connections.refreshTokens(as(event()), client.id, "v1", first.refresh_token))).toBe("invalid_grant");
    expect(await problem(v1(second.access_token))).toBe(401);
    expect(recorded.at(-1)).toMatchObject({ action: "app_token_reused" });
  });

  it("wasn't lost when the token in it was used", async () => {
    const t = await redeem("v1", "read submit");
    const next = await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    const after = await connections.refreshTokens(as(event()), client.id, "v1", next.refresh_token);
    expect(await problem(connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token))).toBe("invalid_grant");
    expect(await problem(v1(after.access_token))).toBe(401);
  });

  it("isn't given to somebody who may connect nothing any more", async () => {
    const t = await redeem("v1", "read submit");
    await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    db.org.connectApps = false;
    expect(await problem(connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token))).toBe("invalid_grant");
  });
});

describe("a stolen token", () => {
  it("that is used again ends everything", async () => {
    const t = await redeem("v1", "read submit");
    const next = await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    spentAgo(t.refresh_token, 31_000);
    expect(await problem(connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token))).toBe("invalid_grant");
    expect(await problem(v1(next.access_token))).toBe(401);
    expect(await problem(connections.refreshTokens(as(event()), client.id, "v1", next.refresh_token))).toBe("invalid_grant");
    expect(recorded.at(-1)).toMatchObject({ action: "app_token_reused" });
  });

  it("is no use to another app, or as something else", async () => {
    const t = await redeem("v1", "read submit");
    const other = registerClient({ client_name: "Burp", redirect_uris: ["http://localhost/other"] });
    expect(await problem(connections.refreshTokens(as(event()), other.id, "v1", t.refresh_token))).toBe("invalid_grant");
    expect(await problem(connections.redeemCode(as(event()), client.id, "v1", t.refresh_token, verifier, ""))).toBe("invalid_grant");
    expect(await problem(connections.refreshTokens(as(event()), client.id, "v1", t.access_token))).toBe("invalid_grant");
    // None of that hurt the one it belongs to.
    expect((await v1(t.access_token)).id).toBe("a");
  });

  it("isn't a code without the verifier", async () => {
    const code = await allow("v1", "read submit");
    for (const wrong of ["", "x".repeat(43), createHash("sha256").update(verifier).digest("base64url")]) expect(await problem(connections.redeemCode(as(event()), client.id, "v1", code, wrong, ""))).toBe("invalid_grant");
    expect(await problem(connections.redeemCode(as(event()), client.id, "v1", code, verifier, "http://localhost:2/cb"))).toBe("invalid_grant");
  });
});
