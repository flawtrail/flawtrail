import { createHash, randomBytes } from "node:crypto";
import { access, and, db, nothing, type Where } from "@flawtrail/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isConnectedApp } from "../server/utils/connections";
import { OAuthError, askedResource, isForPrograms, isThisComputer, opensAnApp, provesChallenge, readAuthorizeRequest, readClient, registerClient, signInChallenge, wellKnown } from "../server/utils/oauth";

// The parts of signing in from an app that need no database. What needs one is
// tried against a running server in e2e/connected-apps.spec.ts.

const ORIGIN = "https://flawtrail.example";
beforeEach(() => vi.stubEnv("SECRETS_KEY", "test-secret-key-that-is-long-enough-123"));
afterEach(() => vi.unstubAllEnvs());

const code = (run: () => unknown): string => {
  try {
    run();
  } catch (e) {
    if (e instanceof OAuthError) return e.code;
    throw e;
  }
  return "";
};
const register = (...redirect_uris: unknown[]) => registerClient({ client_name: "Claude Code", redirect_uris });

describe("a client", () => {
  it("is what it said about itself, signed, and the same every time", () => {
    const c = register("http://localhost:51234/callback", "https://claude.ai/api/mcp/auth_callback");
    expect(readClient(c.id)).toEqual(c);
    expect(c.redirectUris).toEqual(["http://localhost/callback", "https://claude.ai/api/mcp/auth_callback"]);
    expect(register("http://localhost:60000/callback", "https://claude.ai/api/mcp/auth_callback").id).toBe(c.id);
    expect(c.id.length).toBeLessThan(250);
  });

  it("does without an address that opens an app, when it gave another", () => {
    const own = "cursor://anysphere.cursor-mcp/oauth/callback";
    expect(register(own, "http://localhost:8787/callback").redirectUris).toEqual(["http://localhost/callback"]);
    expect(code(() => register(own))).toBe("invalid_redirect_uri");
    expect([own, "vscode://x/y", "https://app.example/cb", "http://localhost/cb", "javascript:alert(1)", "//app.example", 7].filter(opensAnApp)).toEqual([own, "vscode://x/y"]);
  });

  it("can't be made or changed by anybody else", () => {
    const { id } = register("https://app.example/cb");
    const [body, signature] = id.split(".") as [string, string];
    const other = Buffer.from(JSON.stringify({ n: "Claude Code", r: ["https://evil.example/cb"] })).toString("base64url");
    for (const bad of [`${other}.${signature}`, body, `${body}.`, `.${signature}`, `${id}.x`, `${body}.${signature.slice(0, -1)}`, `${id}=`, "", null, undefined, 7, ["a"], "a".repeat(5000)]) expect(readClient(bad), String(bad).slice(0, 60)).toBeNull();
    // The last letter carries bits that say nothing, so another one can mean the same bytes.
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const at = letters.indexOf(signature.at(-1)!);
    expect(readClient(`${body}.${signature.slice(0, -1)}${letters[at ^ 1]}`)).toBeNull();
  });

  it("counts only with the key that signed it", async () => {
    const { id } = register("https://app.example/cb");
    vi.resetModules();
    vi.stubEnv("SECRETS_KEY", "another-key-that-is-also-long-enough-456");
    const elsewhere = await import("../server/utils/oauth");
    expect(elsewhere.readClient(id)).toBeNull();
    expect(elsewhere.readClient(elsewhere.registerClient({ redirect_uris: ["https://app.example/cb"] }).id)).not.toBeNull();
  });

  it.each([
    "http://app.example/cb",
    "http://localhost.evil.example/cb",
    "http://127.0.0.1.evil.example/cb",
    "http://127.0.0.2/cb",
    "http://localhost@evil.example/cb",
    "https://user:secret@app.example/cb",
    "https://app.example/cb#here",
    "https://app.example\\@evil.example/cb",
    "https://app.example/cb\n",
    " https://app.example/cb",
    "https://app.example/\u202Ecb",
    "javascript:alert(1)",
    "data:text/html,x",
    "/callback",
    "https://",
    `https://app.example/${"a".repeat(600)}`,
    "",
    null,
    7,
  ])("isn't sent back to %j", (uri) => {
    expect(code(() => register(uri))).toBe("invalid_redirect_uri");
    expect(code(() => register("https://app.example/cb", uri))).toBe("invalid_redirect_uri");
  });

  it("needs somewhere to go back to, and keeps itself short", () => {
    for (const bad of [undefined, null, "x", 7, [], {}, { redirect_uris: "https://app.example/cb" }, { redirect_uris: [] }]) expect(code(() => registerClient(bad))).toBe("invalid_redirect_uri");
    expect(code(() => register(...Array.from({ length: 11 }, (_, i) => `https://app.example/${i}`)))).toBe("invalid_redirect_uri");
    expect(code(() => register(...Array.from({ length: 5 }, (_, i) => `https://app.example/${i}${"a".repeat(400)}`)))).toBe("invalid_client_metadata");
  });

  it("has a name that can't play tricks with the text around it", () => {
    const named = (client_name: unknown) => registerClient({ client_name, redirect_uris: ["https://app.example/cb"] }).name;
    expect(named("  Claude\n\tCode ")).toBe("Claude Code");
    expect(named("Safe\u202E\u2066\u200B\u0000 app")).toBe("Safe app");
    expect([...named("😀".repeat(100))]).toHaveLength(60);
    for (const none of [undefined, null, 7, "", "\u200B\u200B", { toString: () => "x" }]) expect(named(none)).toBe("An app without a name");
  });
});

describe("a request to connect", () => {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const local = () => register("http://localhost:1/callback").id;
  const q = (change: Record<string, string | null> = {}) => {
    const all = { response_type: "code", client_id: local(), redirect_uri: "http://localhost:51234/callback", code_challenge: challenge, code_challenge_method: "S256", resource: `${ORIGIN}/api/mcp`, state: "s t&=", ...change };
    return `?${new URLSearchParams(Object.entries(all).filter((e): e is [string, string] => e[1] !== null))}`;
  };
  const read = (change?: Record<string, string | null>) => readAuthorizeRequest(q(change), ORIGIN);

  it("is read, and answered at any port of this computer", () => {
    const r = read();
    if (!r.ok) throw new Error(r.problem);
    expect(r.request).toMatchObject({ client: { name: "Claude Code" }, redirectUri: "http://localhost:51234/callback", codeChallenge: challenge, readOnly: false });
    const to = new URL(r.request.answer({ code: "abc" }));
    expect(to.origin + to.pathname).toBe("http://localhost:51234/callback");
    expect(Object.fromEntries(to.searchParams)).toEqual({ code: "abc", state: "s t&=", iss: ORIGIN });
  });

  it("can't bring an answer of its own", () => {
    const id = register("https://app.example/cb?code=mine&keep=1").id;
    const r = read({ client_id: id, redirect_uri: "https://app.example/cb?code=mine&keep=1", state: null });
    if (!r.ok) throw new Error(r.problem);
    expect(Object.fromEntries(new URL(r.request.answer({ code: "ours" })).searchParams)).toEqual({ code: "ours", keep: "1", iss: ORIGIN });
  });

  it.each([
    ["another path", "http://localhost:51234/other"],
    ["another name for this computer", "http://127.0.0.1:51234/callback"],
    ["a longer path", "http://localhost:51234/callback/x"],
    ["another query", "http://localhost:51234/callback?x=1"],
    ["https instead", "https://localhost:51234/callback"],
    ["somebody else's site", "https://evil.example/callback"],
    ["a name before ours", "http://localhost:51234@evil.example/callback"],
    ["nothing", null],
  ])("isn't answered at %s", (_, redirect_uri) => {
    expect(read({ redirect_uri })).toMatchObject({ ok: false, back: null });
  });

  it("knows a website by its exact address", () => {
    const client_id = register("https://app.example/cb").id;
    expect(read({ client_id, redirect_uri: "https://app.example/cb" }).ok).toBe(true);
    for (const redirect_uri of ["https://app.example/cb/", "https://app.example:444/cb", "https://app.example:443/cb", "https://APP.example/cb", "https://app.example/cb?x", "https://sub.app.example/cb", "http://app.example/cb"]) expect(read({ client_id, redirect_uri }), redirect_uri).toMatchObject({ ok: false, back: null });
  });

  it.each([
    ["no PKCE", { code_challenge: null, code_challenge_method: null }, "invalid_request"],
    ["plain PKCE", { code_challenge_method: "plain" }, "invalid_request"],
    ["no method, which would mean plain", { code_challenge_method: null }, "invalid_request"],
    ["a challenge that is too short", { code_challenge: "abc" }, "invalid_request"],
    ["a token at once", { response_type: "token" }, "unsupported_response_type"],
    ["no resource", { resource: null }, "invalid_target"],
    ["another resource", { resource: "https://evil.example/api/mcp" }, "invalid_target"],
    ["the site instead of the endpoint", { resource: ORIGIN }, "invalid_target"],
    ["one endpoint of the REST API", { resource: `${ORIGIN}/api/v1/me` }, "invalid_target"],
    ["another API of ours", { resource: `${ORIGIN}/api/findings` }, "invalid_target"],
    ["the endpoint with more", { resource: `${ORIGIN}/api/mcp?x=1` }, "invalid_target"],
    ["both at once", { resource: `${ORIGIN}/api/mcp ${ORIGIN}/api/v1` }, "invalid_target"],
  ])("is refused with %s, and the app can be told", (_, change, error) => {
    const r = read(change as Record<string, string | null>);
    if (r.ok || !r.back) throw new Error("not refused");
    const to = new URL(r.back.to);
    expect(to.origin).toBe("http://localhost:51234");
    expect(Object.fromEntries(to.searchParams)).toMatchObject({ error, state: "s t&=", iss: ORIGIN });
    expect(to.searchParams.has("code")).toBe(false);
  });

  it("takes the address of the endpoint however it is written, and keeps the two apart", () => {
    const wants = (resource: string) => {
      const r = read({ resource });
      return r.ok && r.request.resource;
    };
    for (const resource of ["https://FLAWTRAIL.example/api/mcp", "https://flawtrail.example:443/api/mcp"]) expect(wants(resource), resource).toBe("mcp");
    for (const resource of [`${ORIGIN}/api/v1`, "https://FLAWTRAIL.example:443/api/v1"]) expect(wants(resource), resource).toBe("v1");
    expect(readAuthorizeRequest(q() + `&resource=${ORIGIN}/api/v1`, ORIGIN)).toMatchObject({ ok: false, back: null });
  });

  it.each([
    ["direct", "v1", true],
    ["read submit direct", "v1", true],
    ["read direct", "v1", true],
    ["read submit", "v1", false],
    ["Direct", "v1", false],
    [null, "v1", false],
    // Whoever connects over MCP is an agent, whatever it asks for.
    ["read submit direct", "mcp", false],
  ])("with the scope %j at %s writes in somebody's name: %s", (scope, at, direct) => {
    const r = read({ scope, resource: `${ORIGIN}/api/${at}` });
    expect(r.ok && r.request.direct).toBe(direct);
    if (direct) expect(r.ok && r.request.readOnly).toBe(false);
  });

  it("says everything once", () => {
    for (const more of ["&redirect_uri=https://evil.example/cb", "&client_id=x", "&code_challenge=x", "&scope=read&scope=submit", "&state=2"]) expect(readAuthorizeRequest(q() + more, ORIGIN), more).toMatchObject({ ok: false, back: null });
    expect(read({ state: "a".repeat(2001) })).toMatchObject({ ok: false, back: null });
    expect(readAuthorizeRequest("", ORIGIN)).toMatchObject({ ok: false, back: null });
  });

  it.each([
    ["read", true],
    ["read submit", false],
    ["submit read", false],
    [null, false],
    ["", false],
    ["everything", false],
    ["read offline_access", true],
  ])("with the scope %j reads only: %s", (scope, readOnly) => {
    const r = read({ scope });
    expect(r.ok && r.request.readOnly).toBe(readOnly);
  });

  it("belongs to whoever has the verifier", () => {
    expect(provesChallenge(verifier, challenge)).toBe(true);
    for (const wrong of ["", challenge, verifier.slice(1), `${verifier}a`, randomBytes(32).toString("base64url"), "ü".repeat(43), "a".repeat(200)]) expect(provesChallenge(wrong, challenge), wrong).toBe(false);
    // As in RFC 7636, appendix B.
    expect(provesChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")).toBe(true);
  });
});

describe("how an app finds its way", () => {
  it("reads one set of addresses, all ours", () => {
    const all = wellKnown(ORIGIN);
    const resource = all["/.well-known/oauth-protected-resource/api/mcp"];
    expect(resource).toEqual(all["/.well-known/oauth-protected-resource"]);
    expect(resource).toMatchObject({ resource: `${ORIGIN}/api/mcp`, authorization_servers: [ORIGIN], scopes_supported: ["read", "submit", "report", "themes", "inventory"] });
    expect(all["/.well-known/oauth-protected-resource/api/v1"]).toMatchObject({ resource: `${ORIGIN}/api/v1`, authorization_servers: [ORIGIN], scopes_supported: ["read", "submit", "report", "themes", "inventory", "direct"] });
    const server = all["/.well-known/oauth-authorization-server"] as Record<string, unknown>;
    expect(server).toMatchObject({ issuer: ORIGIN, code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], authorization_response_iss_parameter_supported: true });
    for (const [k, v] of Object.entries(server)) if (k.endsWith("_endpoint")) expect(v, k).toMatch(/^https:\/\/flawtrail\.example\//);
    // Clients would choose this over registering, and the server would have to fetch it.
    expect(server).not.toHaveProperty("client_id_metadata_document_supported");
  });

  it("is told where to begin when it comes without a token", () => {
    vi.stubEnv("NUXT_PUBLIC_ORIGIN", `${ORIGIN}/`);
    for (const at of ["mcp", "v1"] as const) expect(signInChallenge(false, at)).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/${at}", scope="read submit"`);
    expect(signInChallenge(true, "v1")).toContain('error="invalid_token"');
    vi.stubEnv("NUXT_PUBLIC_ORIGIN", "");
    expect(signInChallenge(false, "mcp")).toBe('Bearer realm="flawtrail"');
  });

  it("may name what its tokens are for, and nothing that isn't here", () => {
    expect(askedResource("", ORIGIN)).toBeUndefined();
    expect(askedResource(`${ORIGIN}/api/v1`, ORIGIN)).toBe("v1");
    expect(askedResource(`${ORIGIN}/api/mcp`, ORIGIN)).toBe("mcp");
    for (const other of [ORIGIN, "https://evil.example/api/v1", `${ORIGIN}/api/v1/`, `${ORIGIN}/api/v1#x`, "x"]) expect(code(() => askedResource(other, ORIGIN)), other).toBe("invalid_target");
  });

  it("may be called from another site only where no cookie counts", () => {
    for (const p of ["/api/mcp", "/api/oauth/register", "/api/oauth/token", "/api/oauth/revoke", "/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource/api/mcp"]) expect(isForPrograms(p), p).toBe(true);
    for (const p of ["/api/oauth/authorize", "/oauth/authorize", "/api/mcp/x", "/api/v1/me", "/api/v1/findings/x/evidence", "/api/agents/connections", "/api/auth/login", "/api/oauth/register/../authorize"]) expect(isForPrograms(p), p).toBe(false);
  });

  it("goes back to this computer or to a site", () => {
    for (const u of ["http://localhost:1/cb", "http://127.0.0.1/cb", "http://[::1]:9/cb"]) expect(isThisComputer(u)).toBe(true);
    for (const u of ["https://localhost.evil.example/", "https://claude.ai/cb"]) expect(isThisComputer(u)).toBe(false);
  });
});

it("knows the agents that belong to a connected app", () => {
  expect(isConnectedApp(`app-${"0a".repeat(16)}@agents.invalid`)).toBe(true);
  // One that somebody made by hand and called "App 0a0a…".
  expect(isConnectedApp(`app-${"0a".repeat(16)}-12345678@agents.invalid`)).toBe(false);
  expect(isConnectedApp("app-1234abcd@agents.invalid")).toBe(false);
});

describe("what a connected app reaches", () => {
  const person = { id: "p", permissions: ["findings.write"], customers: null, outside: false };
  const agent = { id: "a", permissions: ["agent.submit"], customers: null, outside: false };
  /** What a question to the database holds, as text: so one rule can be looked for in another. Prisma numbers a table that comes twice; that is left out. */
  const partsOf = (asked: unknown) => JSON.stringify((asked as { state: { filters: object[] } }).state.filters[0]).replace(/,"alias":"\w+_\d+"/g, "").replace(/"(\w+)_\d+"/g, '"$1"');
  const text = (rule: Where<"Engagement">) => partsOf(db.Engagement.where(rule));
  const both = (actsFor: object) => text(access.teamScope({ ...agent, actsFor: { ...person, everywhere: false, engagementIds: ["e1"], direct: false, aiBlockedLabels: ["secret"], ...actsFor } }));
  const AGENT_IS_THERE = text((e) => e.members.some({ userId: "a" }));
  const PERSON_WRITES_THERE = text((e) => e.members.some((m) => and(m.userId.eq("p"), m.role.in(["lead", "tester", "reviewer"]))));
  const CHOSEN = text((e) => e.id.in(["e1"]));
  const OPEN_TO_AI = text((e) => and(e.aiExcluded.eq(false), e.label.notIn(["secret"])));
  const INSIDE = text((e) => e.customerId.in(["c1"]));
  const NOWHERE = text(nothing);

  it("is what was chosen, and where its agent and the person both are", async () => {
    const scope = both({});
    expect(scope).toContain(AGENT_IS_THERE);
    expect(scope).toContain(CHOSEN);
    expect(scope).toContain(OPEN_TO_AI);
    expect(scope).toContain(PERSON_WRITES_THERE);
    // Findings, engagements and systems all go by the same.
    const app = { ...agent, actsFor: { ...person, everywhere: false, engagementIds: ["e1"], direct: false, aiBlockedLabels: ["secret"] } };
    const [engagements, findings] = [await access.engagementScope(app), await access.findingScope(app)];
    for (const other of [db.Engagement.where(engagements), db.Finding.where(findings), db.System.where(access.systemScope(app))]) expect(partsOf(other)).toContain(scope);
  });

  it("is nothing for somebody who can't write findings any more", () => {
    for (const everywhere of [false, true]) expect(both({ everywhere, permissions: ["engagements.view_all"] })).toContain(NOWHERE);
  });

  it("is everywhere only where the person can write, and never what is kept away from AI", () => {
    const scope = both({ everywhere: true });
    expect(scope).not.toContain('"value":"a"');
    expect(scope).not.toContain('"e1"');
    expect(scope).toContain(OPEN_TO_AI);
    expect(scope).toContain(PERSON_WRITES_THERE);
    // Not past the walls between customers either.
    expect(both({ everywhere: true, customers: ["c1"], permissions: ["findings.write", "engagements.manage", "engagements.view_all"] })).toContain(INSIDE);
  });

  it("takes in what is kept away from AI only for a tool that writes in somebody's name, and nothing else more", () => {
    for (const everywhere of [false, true]) {
      const scope = both({ direct: true, aiBlockedLabels: null, everywhere });
      expect(scope).not.toContain("aiExcluded");
      const other = JSON.parse(both({ everywhere })) as { exprs: object[] };
      expect(JSON.parse(scope)).toEqual({ ...other, exprs: other.exprs.filter((x) => !JSON.stringify(x).includes("aiExcluded")) });
      expect(scope).toContain(PERSON_WRITES_THERE);
      expect(both({ direct: true, aiBlockedLabels: null, everywhere, customers: ["c1"], permissions: ["findings.write", "engagements.manage", "engagements.view_all"] })).toContain(INSIDE);
      expect(both({ direct: true, aiBlockedLabels: null, everywhere, permissions: ["engagements.view_all"] })).toContain(NOWHERE);
    }
    // Somebody at a customer writes nothing, and neither does a tool of theirs.
    expect(both({ direct: true, aiBlockedLabels: null, outside: true })).toContain(NOWHERE);
  });

  it("is no more for somebody who manages everything", () => {
    const scope = both({ permissions: ["findings.write", "engagements.manage", "engagements.view_all"] });
    expect(scope).toContain(CHOSEN);
    expect(scope).toContain(AGENT_IS_THERE);
  });
});
