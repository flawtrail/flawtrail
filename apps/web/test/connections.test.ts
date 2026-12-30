import { createHash, randomBytes } from "node:crypto";
import { addAll, all, type Change, closeDb, db, there } from "@flawtrail/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDatabase } from "../../worker/test/database";
import * as access from "../server/utils/access";
import * as rights from "../server/utils/agent-rights";
import * as auth from "../server/utils/auth";
import * as connections from "../server/utils/connections";
import { OAuthError, readAuthorizeRequest, registerClient, type AuthorizeRequest } from "../server/utils/oauth";

// What a token opens, and what it never does: tokens of one address at the
// other, stolen ones, and more rights than somebody gave. Against a real PostgreSQL
// in a database of its own; skipped without DATABASE_URL. e2e/rest-connect.spec.ts
// tries the same against a running server.

await testDatabase("_connections_test");
const describeWithDb = describe.skipIf(!process.env.TEST_DATABASE_URL);

const ORIGIN = "https://flawtrail.example";
vi.stubEnv("SECRETS_KEY", "test-secret-key-that-is-long-enough-123");
vi.stubEnv("NUXT_PUBLIC_ORIGIN", ORIGIN);
const recorded: { action: string; metadata: Record<string, unknown> }[] = [];

/** Aisha, or the agent of her app: what is different about one of them from now on. */
const change = (id: "p" | "a", to: Change<"User">) => db.User.where({ id }).updateAndCount(to);
const sheMay = (...permissions: string[]) => db.Role.where({ id: "tester" }).updateAndCount({ permissions });
const account = async (id: "p" | "a") => auth.accountOf(there(await db.User.where({ id }).with(auth.ACCOUNT).first()));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

interface Event {
  headers: Record<string, string>;
  answered: Record<string, string>;
}
const nitro = {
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

const client = registerClient({ client_name: "Burp", redirect_uris: ["http://localhost/cb"] });
beforeEach(async () => {
  recorded.length = 0;
  for (const table of ["AgentConnection", "InventorySource", "Engagement", "Customer", "User", "Role", "OrgSettings"] as const) await db[table].where(all()).deleteAndCount();
  await db.OrgSettings.create({ id: "org", connectApps: true, aiBlockedLabels: ["secret"] });
  await addAll(db, "Role", [
    { id: "tester", key: "pentester", name: "Pentester", permissions: ["findings.write", "imports.run"] },
    { id: "agent", key: "agent", name: "AI agent", permissions: ["agent.submit", "imports.run"] },
  ]);
  await db.User.create({ id: "p", name: "Aisha Rahman", email: "a@x.example", roleId: "tester" });
  // The one that this app gets for her, so that its id is known here.
  await db.User.create({ id: "a", kind: "agent", name: "Burp, for Aisha Rahman", email: `app-${sha(`${sha(client.id)}:p`).slice(0, 32)}@agents.invalid`, roleId: "agent", ownerId: "p" });
  await db.Engagement.create({ id: "e1", code: "PT-1", title: "Shop", type: "web_app", createdById: "p", members: (m) => m.create({ userId: "p", role: "tester" }) });
});
afterAll(() => closeDb());

const event = (token?: string) => ({ headers: token ? { authorization: `Bearer ${token}` } : {}, answered: {} }) as Event;
const as = (e: Event) => e as unknown as Parameters<typeof auth.requireApiToken>[0];
const verifier = randomBytes(32).toString("base64url");
const request = (at: "mcp" | "v1", scope: string): AuthorizeRequest => {
  const r = readAuthorizeRequest(`?${new URLSearchParams({ response_type: "code", client_id: client.id, redirect_uri: "http://localhost:1/cb", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource: `${ORIGIN}/api/${at}`, scope })}`, ORIGIN);
  if (!r.ok) throw new Error(r.problem);
  return r.request;
};
type Given = Partial<connections.Allowed>;
const allow = async (at: "mcp" | "v1", scope: string, given: Given = {}) => connections.allowConnection(as(event()), await account("p"), request(at, scope), { everywhere: false, engagementIds: ["e1"], scope: "write", direct: false, report: false, themes: false, inventory: "", inventoryOf: [], days: 90, ...given });
const redeem = async (at: "mcp" | "v1", scope: string, given?: Given) => connections.redeemCode(as(event()), client.id, at, await allow(at, scope, given), verifier, "http://localhost:1/cb");
const problem = async (run: Promise<unknown>) =>
  run.then(
    () => "",
    (e: unknown) => (e instanceof OAuthError ? e.code : ((e as { statusCode: number }).statusCode ?? String(e))),
  );
const v1 = (token: string, need: Parameters<typeof auth.requireApiToken>[1] = "read") => auth.requireApiToken(as(event(token)), need);
const mcp = (token: string) => connections.requireMcpCaller(as(event(token)));

describeWithDb("a token for one address", () => {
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

describeWithDb("what somebody allowed", () => {
  it("is read only when they said so, whatever the app asked for", async () => {
    const t = await redeem("v1", "read submit direct", { scope: "read", direct: true });
    expect(t.scope).toBe("read");
    expect(await v1(t.access_token)).toMatchObject({ rights: [], actsFor: { direct: false } });
    for (const need of ["findings", "log", "imports", "engagements"] as const) expect(await problem(v1(t.access_token, need)), need).toBe(403);
  });

  it("is making engagements only with all of Flawtrail, and for somebody who plans them", async () => {
    const [some, all, reads] = [await redeem("v1", "read submit"), await redeem("v1", "read submit", { everywhere: true }), await redeem("v1", "read", { everywhere: true, scope: "read" })];
    expect(await problem(v1(all.access_token, "engagements"))).toBe(403);
    await sheMay("findings.write", "engagements.manage");
    expect(await v1(all.access_token, "engagements")).toMatchObject({ rights: ["findings", "log", "imports", "engagements"], actsFor: { everywhere: true } });
    for (const t of [some, reads]) expect(await problem(v1(t.access_token, "engagements"))).toBe(403);
  });

  it("is making report themes only when they ticked it, and for as long as they manage themes", async () => {
    const plain = await redeem("v1", "read submit themes");
    expect(plain.scope).toBe("read submit");
    expect(await problem(v1(plain.access_token, "themes"))).toBe(403);
    // Nobody gives away what they don't have.
    expect(await problem(allow("v1", "read submit themes", { themes: true }))).toBe(403);
    await sheMay("findings.write", "themes.manage");
    const [t, reads] = [await redeem("v1", "read submit themes", { themes: true, engagementIds: [] }), await redeem("v1", "read", { themes: true, scope: "read" })];
    expect([t.scope, reads.scope]).toEqual(["read submit themes", "read"]);
    expect(await v1(t.access_token, "themes")).toMatchObject({ rights: expect.arrayContaining(["themes"]) });
    expect(await problem(v1(reads.access_token, "themes"))).toBe(403);
    expect(recorded.filter((r) => r.action === "connected_app").map((r) => r.metadata.access)).toEqual(["read and submit", expect.stringContaining("report themes"), "read only"]);
    await sheMay("findings.write");
    expect(await problem(v1(t.access_token, "themes"))).toBe(403);
    expect(await v1(t.access_token)).toMatchObject({ id: "a" });
    await sheMay("findings.write", "themes.manage");
    await change("p", { someCustomers: true });
    expect(await problem(v1(t.access_token, "themes"))).toBe(403);
    await change("p", { someCustomers: false });
    expect((await v1(t.access_token, "themes")).id).toBe("a");
  });

  it("is the asset inventory only when they chose it, for whom they chose, and for as long as they can open that", async () => {
    const plain = await redeem("v1", "read submit inventory", { everywhere: true });
    expect(plain.scope).toBe("read submit");
    for (const need of ["inventory", "inventory_read"] as const) expect(await problem(v1(plain.access_token, need)), need).toBe(403);
    expect((await v1(plain.access_token)).inventory).toBeUndefined();

    await db.Customer.create({ id: "aster", key: "ASTER", name: "Aster AS" });
    // Nobody gives away what they don't have, and it has to be said whose it is.
    const both: Given = { inventory: "both", inventoryOf: ["aster"], engagementIds: [] };
    expect(await problem(allow("v1", "read submit inventory", both))).toBe(403);
    await sheMay("findings.write", "inventory.view_all");
    expect(await problem(allow("v1", "read submit inventory", both))).toBe(403);
    await sheMay("findings.write", "inventory.view_all", "inventory.edit");
    expect(await problem(allow("v1", "read submit inventory", { ...both, inventoryOf: [] }))).toBe(400);
    const [t, reads] = [await redeem("v1", "read submit inventory", both), await redeem("v1", "read inventory", { ...both, scope: "read" })];
    expect([t.scope, reads.scope]).toEqual(["read submit inventory", "read inventory"]);
    expect(await v1(t.access_token, "inventory")).toMatchObject({ rights: expect.arrayContaining(["inventory", "inventory_read"]), inventoryOf: ["aster"], inventory: { of: ["aster"], through: { id: "p" } } });
    expect(await v1(reads.access_token, "inventory_read")).toMatchObject({ rights: ["inventory_read"] });
    expect(await problem(v1(reads.access_token, "inventory"))).toBe(403);
    expect(recorded.filter((r) => r.action === "connected_app").map((r) => r.metadata.access)).toEqual(["read and submit", "read and submit, and read and add to the asset inventory", "read only, and read the asset inventory"]);

    await sheMay("findings.write", "inventory.view_all");
    expect(await problem(v1(t.access_token, "inventory"))).toBe(403);
    expect((await v1(t.access_token, "inventory_read")).id).toBe("a");
    await sheMay("findings.write");
    expect(await problem(v1(t.access_token, "inventory_read"))).toBe(403);
    expect(await v1(t.access_token)).toMatchObject({ id: "a" });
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
    const me = await account("p");
    expect(connections.mayWriteAs(me, request("v1", "direct"))).toBe(true);
    expect(connections.mayWriteAs(me, request("v1", "read submit"))).toBe(false);
    await sheMay("agents.manage");
    expect(connections.mayWriteAs(await account("p"), request("v1", "direct"))).toBe(false);
  });

  it("shrinks with what they may do, at once", async () => {
    const t = await redeem("v1", "direct", { direct: true });
    const caller = await v1(t.access_token, "findings");
    const { id: tokenId } = there(await db.AgentConnection.first());
    expect(connections.writerOf(caller)).toMatchObject({ id: "p", name: "Aisha Rahman", kind: "human", tokenId });
    // They still manage agents, but write no findings any more.
    await sheMay("agents.manage");
    expect(connections.writerOf(await v1(t.access_token))).toBeNull();
    expect((await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token)).scope).toBe("read submit");
    await change("p", { isActive: false });
    expect(await problem(v1(t.access_token))).toBe(401);
    await sheMay("findings.write", "imports.run");
    await change("p", { isActive: true });
    await change("a", { isActive: false });
    expect(await problem(v1(t.access_token))).toBe(401);
    await change("a", { isActive: true });
    await db.OrgSettings.where({ id: "org" }).updateAndCount({ connectApps: false });
    expect(await problem(v1(t.access_token))).toBe(401);
  });
});

/** As if it was spent that long ago. */
const spentAgo = (token: string, ms: number) => db.AgentConnectionToken.where({ tokenHash: sha(token) }).updateAndCount({ usedAt: new Date(Date.now() - ms) });

describeWithDb("an answer that got lost", () => {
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
    await db.OrgSettings.where({ id: "org" }).updateAndCount({ connectApps: false });
    expect(await problem(connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token))).toBe("invalid_grant");
  });
});

describeWithDb("a stolen token", () => {
  it("that is used again ends everything", async () => {
    const t = await redeem("v1", "read submit");
    const next = await connections.refreshTokens(as(event()), client.id, "v1", t.refresh_token);
    await spentAgo(t.refresh_token, 31_000);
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
