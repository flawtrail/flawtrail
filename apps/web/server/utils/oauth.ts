import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import type { H3Event } from "h3";
import { publicOrigin, secretKey } from "@flawtrail/db";

// Signing in from an app instead of pasting a token: the parts of OAuth that
// need no database. An app finds the addresses by itself (RFC 9728 and
// RFC 8414), registers (RFC 7591), sends the person to /oauth/authorize, and
// trades the code it gets back for tokens (utils/connections.ts). Only what the
// MCP authorization specification asks for is here: public clients, the
// authorization code with PKCE, and tokens for one address: /api/mcp for AI
// agents, or /api/v1 for tools that use the REST API.

export const MCP_PATH = "/api/mcp";
/** What a token can be for (RFC 8707). One for the first opens nothing at the second. */
export const RESOURCES = {
  mcp: { path: MCP_PATH, scopes: ["read", "submit", "report", "themes", "inventory"] },
  // "direct" is Write in my name: for a tool that a person works in, so an MCP client isn't offered it.
  v1: { path: "/api/v1", scopes: ["read", "submit", "report", "themes", "inventory", "direct"] },
} as const;
export type Resource = keyof typeof RESOURCES;
const EACH = Object.keys(RESOURCES) as Resource[];

/** Which of the two an address means, however it is written. Null: neither. */
export function resourceAt(address: string, origin: string): Resource | null {
  const href = URL.parse(address)?.href;
  return EACH.find((r) => href === origin + RESOURCES[r].path) ?? null;
}
const bothAddresses = (origin: string) => EACH.map((r) => origin + RESOURCES[r].path).join(" or ");

/** Every address comes from NUXT_PUBLIC_ORIGIN, never from a request. Without it apps can only connect with a token. */
export function requireOrigin(): string {
  const origin = publicOrigin();
  if (!origin) throw createError({ statusCode: 404, statusMessage: "Signing in from an app, and files from agents, need NUXT_PUBLIC_ORIGIN to be set on the server." });
  return origin;
}

const RESOURCE_METADATA = "/.well-known/oauth-protected-resource";

/** What /.well-known/ answers, by path. */
export function wellKnown(origin: string): Record<string, object> {
  const about = (r: Resource) => ({
    resource: origin + RESOURCES[r].path,
    authorization_servers: [origin],
    scopes_supported: RESOURCES[r].scopes,
    bearer_methods_supported: ["header"],
    resource_name: "Flawtrail",
  });
  return {
    [RESOURCE_METADATA]: about("mcp"),
    ...Object.fromEntries(EACH.map((r) => [RESOURCE_METADATA + RESOURCES[r].path, about(r)])),
    "/.well-known/oauth-authorization-server": {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      revocation_endpoint: `${origin}/api/oauth/revoke`,
      scopes_supported: RESOURCES.v1.scopes,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      authorization_response_iss_parameter_supported: true,
    },
  };
}

/** The answer to somebody without a good token: where to get one. */
export function signInChallenge(tokenGiven: boolean, resource: Resource): string {
  const origin = publicOrigin();
  if (!origin) return 'Bearer realm="flawtrail"';
  return `Bearer ${tokenGiven ? 'error="invalid_token", ' : ""}resource_metadata="${origin}${RESOURCE_METADATA}${RESOURCES[resource].path}", scope="read submit"`;
}

/** Routes that take no cookie. Clients that run in a browser call them from their own site. */
export const isForPrograms = (path: string): boolean => path === MCP_PATH || path === "/api/oauth/register" || path === "/api/oauth/token" || path === "/api/oauth/revoke" || path.startsWith("/.well-known/oauth-");

/** What went wrong, in the words the specification has for it. */
export class OAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Clients. Anybody can register one, so nothing is stored for it: the client_id
// is what the app said about itself, signed. The same app gets the same one.

export interface Client {
  id: string;
  /** What it calls itself. Nobody checked it. */
  name: string;
  redirectUris: string[];
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_ID = 1500;

/** On the computer the browser runs on: a program there, not a website. */
export const isThisComputer = (uri: string): boolean => LOOPBACK.has(new URL(uri).hostname);

/** An address a code may be sent to, or null: https, or a program on the person's own computer. */
function redirectAddress(uri: unknown): URL | null {
  // Browsers leave out line breaks and take "\" for "/". Nobody needs either here.
  if (typeof uri !== "string" || uri.length > 500 || /[\s\\#\p{C}]/u.test(uri)) return null;
  const url = URL.parse(uri);
  if (!url || url.username || url.password) return null;
  return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname)) ? url : null;
}

/** As it is registered and compared. A program on this computer takes any free port each time (RFC 8252). */
function comparable(uri: unknown): string | null {
  const url = redirectAddress(uri);
  if (!url) return null;
  if (url.protocol === "https:") return uri as string;
  url.port = "";
  return url.href;
}

/** An address that opens an app on the computer, such as cursor://. Any app there can say it is its own, so no code is sent to one. */
export const opensAnApp = (uri: unknown): boolean => typeof uri === "string" && /^(?!https?:)[a-z][a-z\d+.-]*:\/\//i.test(uri);

/** A name that can't hide or turn around the text beside it. */
function readableName(name: unknown): string {
  const plain = typeof name === "string" ? name.replace(/\s+/g, " ").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "") : "";
  return [...plain].slice(0, 60).join("").trim() || "An app without a name";
}

const sign = (body: string) => createHmac("sha256", Buffer.from(hkdfSync("sha256", secretKey(), "", "oauth clients", 32))).update(body).digest();

export function registerClient(metadata: unknown): Client {
  const { client_name, redirect_uris } = (metadata && typeof metadata === "object" ? metadata : {}) as Record<string, unknown>;
  // Some give one of those beside the others. It is left out, and the answer says so.
  const uris = Array.isArray(redirect_uris) ? redirect_uris.slice(0, 11).filter((u) => !opensAnApp(u)).map(comparable) : [];
  if (!uris.length || uris.length > 10 || uris.includes(null)) throw new OAuthError("invalid_redirect_uri", "Give one to ten redirect_uris that start with https://, or with http://localhost, http://127.0.0.1 or http://[::1].");
  const redirectUris = [...new Set(uris as string[])];
  const name = readableName(client_name);
  const body = Buffer.from(JSON.stringify({ n: name, r: redirectUris })).toString("base64url");
  const id = `${body}.${sign(body).toString("base64url")}`;
  if (id.length > MAX_ID) throw new OAuthError("invalid_client_metadata", "The name and the redirect_uris are too long.");
  return { id, name, redirectUris };
}

/** The client behind a client_id, or null when we never gave it out. */
export function readClient(id: unknown): Client | null {
  if (typeof id !== "string" || id.length > MAX_ID) return null;
  const [body, signature, more] = id.split(".");
  if (!body || !signature || more !== undefined) return null;
  const expected = sign(body);
  const given = Buffer.from(signature, "base64url");
  // Compared as text too: base64url has more than one way to write the same bytes.
  if (given.length !== expected.length || !timingSafeEqual(given, expected) || expected.toString("base64url") !== signature) return null;
  const { n, r } = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { n: string; r: string[] };
  return { id, name: n, redirectUris: r };
}

const mayReturnTo = (client: Client, uri: string): boolean => {
  const asked = comparable(uri);
  return !!asked && client.redirectUris.includes(asked);
};

// ---------------------------------------------------------------------------
// The request the browser brings to /oauth/authorize

export interface AuthorizeRequest {
  client: Client;
  redirectUri: string;
  codeChallenge: string;
  /** What it wants tokens for. */
  resource: Resource;
  /** It asked for no more than reading. */
  readOnly: boolean;
  /** It asked to write in the person's name. They still have to choose that. */
  direct: boolean;
  /** Where the browser goes with the answer. */
  answer(params: Record<string, string>): string;
}
export type ReadRequest =
  | { ok: true; request: AuthorizeRequest }
  /** `back`: how to tell the app. Null when nobody knows whether it really was this one. */
  | { ok: false; problem: string; back: { to: string; address: string } | null };

const ASKED = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "resource", "scope", "state"] as const;

/** Reads and checks it all. The page and the button both do this, so what was shown is what is allowed. */
export function readAuthorizeRequest(search: string, origin: string): ReadRequest {
  const all = new URLSearchParams(search);
  const twice = ASKED.some((k) => all.getAll(k).length > 1);
  const q = Object.fromEntries(ASKED.map((k) => [k, all.get(k) ?? ""])) as Record<(typeof ASKED)[number], string>;

  const client = twice ? null : readClient(q.client_id);
  if (!client) return { ok: false, back: null, problem: "The app that sent you here isn't registered with this Flawtrail. Remove the connection in the app and add it again." };
  if (!mayReturnTo(client, q.redirect_uri)) return { ok: false, back: null, problem: "The app asked to be sent back to an address it hasn't registered. Don't continue." };

  const answer = (params: Record<string, string>) => {
    const url = new URL(q.redirect_uri);
    // Which server answers (RFC 9207), so that an app that talks to several can't mix them up.
    for (const [k, v] of Object.entries({ ...params, ...(q.state && { state: q.state }), iss: origin })) url.searchParams.set(k, v);
    return url.href;
  };
  const problem = (code: string, text: string): ReadRequest => ({ ok: false, problem: text, back: { to: answer({ error: code, error_description: text }), address: q.redirect_uri } });

  if (q.state.length > 2000) return { ok: false, back: null, problem: "The app sent too much data. Update it and try again." };
  if (q.response_type !== "code") return problem("unsupported_response_type", "The app asked for a kind of sign-in that Flawtrail doesn't support. Update it and try again.");
  if (q.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(q.code_challenge)) return problem("invalid_request", "The app didn't protect its request with PKCE (S256). Update it and try again.");
  // Without it, somebody else's server could send people here and be handed a token for this one.
  const resource = resourceAt(q.resource, origin);
  if (!resource) return problem("invalid_target", `The app didn't say that it wants to use ${bothAddresses(origin)}. Check the address you gave it.`);

  const scopes = q.scope.split(" ");
  const direct = resource === "v1" && scopes.includes("direct");
  return { ok: true, request: { client, redirectUri: q.redirect_uri, codeChallenge: q.code_challenge, resource, readOnly: scopes.includes("read") && !scopes.includes("submit") && !direct, direct, answer } };
}

/** The address a request for tokens names, if it does. */
export function askedResource(address: string, origin: string): Resource | undefined {
  if (!address) return undefined;
  const resource = resourceAt(address, origin);
  if (!resource) throw new OAuthError("invalid_target", `Tokens from this Flawtrail are only for ${bothAddresses(origin)}.`);
  return resource;
}

/** PKCE: whoever brings the code is who asked for it. */
export function provesChallenge(verifier: string, codeChallenge: string): boolean {
  if (!/^[\w.~-]{43,128}$/.test(verifier)) return false;
  const made = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const asked = Buffer.from(codeChallenge);
  return made.length === asked.length && timingSafeEqual(made, asked);
}

// ---------------------------------------------------------------------------
// The routes programs call

/** Never cached, and what goes wrong is said the way OAuth says it. */
export async function answerProgram<T>(event: H3Event, run: () => Promise<T>): Promise<T | { error: string; error_description: string }> {
  setResponseHeader(event, "Cache-Control", "no-store");
  try {
    return await run();
  } catch (e) {
    if (!(e instanceof OAuthError)) throw e;
    setResponseStatus(event, e.status);
    return { error: e.code, error_description: e.message };
  }
}

/** The fields of a request for tokens, and which client says it is asking. */
export async function readProgramForm(event: H3Event): Promise<{ client: Client; field: (name: string) => string }> {
  if (!(getHeader(event, "content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) throw new OAuthError("invalid_request", "Send the fields as application/x-www-form-urlencoded.");
  const form = new URLSearchParams((await readRawBody(event, "utf8")) ?? "");
  if (new Set(form.keys()).size !== [...form.keys()].length) throw new OAuthError("invalid_request", "A field was sent twice.");
  // Clients that hear this register again, for example after SECRETS_KEY changed.
  const client = readClient(form.get("client_id"));
  if (!client) throw new OAuthError("invalid_client", "That client_id isn't known here. Register again.", 401);
  return { client, field: (name) => form.get(name) ?? "" };
}
