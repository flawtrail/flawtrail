import { createHash, randomBytes } from "node:crypto";
import type { H3Event } from "h3";
import { DEMO_PERMISSIONS, TOKEN_RIGHTS, hasPermission, type Permission, type TokenRight } from "@flawtrail/core";
import { access as rules, demoOn, always, type CollectionRowOf } from "@flawtrail/db";
import type { ConnectionRules } from "./connections";
import type { Resource } from "./oauth";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  title: string;
  /** human | agent */
  kind: "human" | "agent";
  /** Set for consultants: the consultancy they work for. */
  vendorId: string | null;
  roleKey: string;
  roleName: string;
  permissions: readonly string[];
  /** The only customers they are let in to; null: not limited. */
  customers: readonly string[] | null;
  /** They work at a customer, not here. */
  outside: boolean;
  /** Agent requests: the API token or the connection used (audit). */
  tokenId?: string;
  /** Agent requests: what the token or connection may do besides reading. agentRefusal in agent-rights.ts decides with it. */
  rights?: readonly TokenRight[];
  /** Agent requests: who made the key or connected the app, as they are now. For what ends when they may no longer do it themselves (agentRefusal). */
  givenBy?: SessionUser;
  /** Agent requests: whose asset inventory its key or connection was let in to. Ids of customers, "own", or "*" for all. */
  inventoryOf?: readonly string[];
  /** The same, when it may read there too. packages/db/src/access.ts goes by this. */
  inventory?: { of: readonly string[]; through: SessionUser };
  /** Agent requests: the only engagements this key opens. Missing: all that the agent is on. */
  onlyIn?: readonly string[];
  /**
   * Whose access it is held to, as that is now: whoever connected an app, owns the agent whose key opens all of theirs, or made
   * the API key for themselves. `via` says which. It never reaches more than they do: everything they can write in, or the
   * engagements they chose (Viewer in packages/db/src/access.ts). `app`: what the app calls itself, or the name of the key.
   * `direct`: it writes in their name (writerOf in connections.ts).
   */
  actsFor?: SessionUser & { via: "app" | "agent" | "own"; app: string; everywhere: boolean; engagementIds: string[]; direct: boolean; endsAt: Date | null; aiBlockedLabels: string[] | null };
}

/** The most an agent can ever do. */
export const AGENT_PERMISSIONS = ["agent.submit", "imports.run"] as const;

/** What `accountOf` needs of a user. */
export const ACCOUNT_COLUMNS = [...rules.VIEWER, "email", "name", "title", "kind", "vendorId", "isActive"] as const;
const inside = db.User.fragment((u) => u.include("worksFor", (w) => w.select("customerId")).include("role", (r) => always(r.select("key", "name", "permissions"))));
export const ACCOUNT = db.User.fragment((u) => u.with(inside).select(...ACCOUNT_COLUMNS));
type AccountRow = CollectionRowOf<ReturnType<typeof ACCOUNT>>;

/** A user as the rest of the server knows them. The only place that says what an account may do. */
export function accountOf(u: AccountRow): SessionUser {
  const agent = u.kind === "agent";
  const viewer = rules.viewerOf(u);
  // An agent acts within what agents may do, whatever its role was edited to: it
  // never has administrative rights. Nor has anybody in a demo.
  const most: readonly string[] | null = agent ? AGENT_PERMISSIONS : demoOn() ? DEMO_PERMISSIONS : null;
  return {
    ...viewer,
    // Only a key has a part of the inventory of its own.
    inventory: undefined,
    email: u.email,
    name: u.name,
    title: u.title,
    kind: agent ? "agent" : "human",
    vendorId: u.vendorId,
    roleKey: u.role.key,
    roleName: u.role.name,
    permissions: most ? viewer.permissions.filter((p) => most.includes(p)) : viewer.permissions,
  };
}

export async function requireUser(event: H3Event): Promise<SessionUser> {
  const u = await resolveSessionUser(event);
  if (!u) throw sayError(401, "signIn.needed");
  return u;
}

export function can(user: SessionUser | null | undefined, p: Permission): boolean {
  return !!user && hasPermission(user.permissions, p);
}

export async function requirePermission(event: H3Event, p: Permission): Promise<SessionUser> {
  const u = await requireUser(event);
  if (!can(u, p)) throw sayError(403, "role");
  return u;
}

// ---------------------------------------------------------------------------
// API keys (agents, and people for their scripts): "sk_" + 32 random bytes,
// base64url. Only the sha256 is stored; the secret is shown once when it is made.

export const TOKEN_PREFIX = "sk_";

export function newApiToken(): { secret: string; prefix: string; hash: string } {
  const secret = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { secret, prefix: secret.slice(0, 10), hash: createHash("sha256").update(secret).digest("hex") };
}

/** What a program brings: Authorization: Bearer …. */
export const bearerOf = (event: H3Event): string | undefined => /^Bearer\s+(\S+)$/i.exec(getHeader(event, "authorization") ?? "")?.[1];

/**
 * Who an API key belongs to, or an app that somebody let in to /api/v1 by
 * signing in (utils/connections.ts). Used only by /api/v1 and the MCP endpoint;
 * the rest of the API accepts only browser sessions. `need`: what the route
 * does. Every key may read.
 */
export async function requireApiToken(event: H3Event, need: "read" | TokenRight, ...or: TokenRight[]): Promise<SessionUser> {
  const token = bearerOf(event);
  const agent = token?.startsWith(TOKEN_PREFIX) ? await requireApiKey(event, token, "v1") : await requireConnection(event, token, "v1");
  if (need !== "read") assertAgentMay(agent, need, ...or);
  return agent;
}

/** The agent or the person whose key this is. */
export async function requireApiKey(event: H3Event, token: string, resource: Resource): Promise<SessionUser> {
  await throttle(event, "api-token", { limit: 600, windowMs: 60_000, lockMs: 60_000 });
  const hash = createHash("sha256").update(token).digest("hex");
  const [t, rules] = await Promise.all([db.ApiToken.where({ tokenHash: hash }).with(withOwner).first(), connectionRules()]);
  const agent = await callerWithGiver(t, rules);
  if (!t || !agent) throw sayError(401, t && !isOver(t) ? "token.stopped" : "token.unknown");
  // Over MCP it is an AI that writes, and what an AI writes waits in triage. So there it comes in as an agent.
  if (isOwnKey(agent) && resource === "mcp") throw sayError(403, "token.notMcp");
  const now = new Date();
  if (!t.lastUsedAt || now.getTime() - t.lastUsedAt.getTime() > 60_000) {
    db.ApiToken.where({ id: t.id }).updateAndCount({ lastUsedAt: now, lastUsedIp: keptIp(event) }).catch(() => {});
  }
  return agent;
}

/** What `callerOfKey` needs of a key. */
export const withOwner = db.ApiToken.fragment((t) => t.include("user", (u) => always(u.with(ACCOUNT).include("owner", (o) => o.with(ACCOUNT)))));
type ApiKey = CollectionRowOf<ReturnType<typeof withOwner>>;

/** An API key that somebody made for themselves. Its account is theirs, so what it does is their own. */
export const isOwnKey = (caller: SessionUser): boolean => caller.actsFor?.via === "own";

/** For good: it was revoked, or its time is up. */
export const isOver = (t: { revokedAt: Date | null; expiresAt: Date | null }): boolean => !!t.revokedAt || (!!t.expiresAt && t.expiresAt < new Date());

/**
 * Who comes in with a key, held to what it was made for. Null when it doesn't work: it is over, its agent or its person was
 * switched off, or whoever it follows may not write findings any more. All of that is looked up at every request.
 */
export function callerOfKey(t: ApiKey | null, rules: ConnectionRules): SessionUser | null {
  if (!t || isOver(t) || !t.user.isActive) return null;
  const account = accountOf(t.user);
  const caller = { ...account, tokenId: t.id, rights: TOKEN_RIGHTS.filter((r) => t.rights.includes(r)) };
  // Ticked by a person, so it opens those that are kept away from AI too. What just follows somebody doesn't.
  const reach = { app: t.name, everywhere: t.followsOwner, engagementIds: t.engagementIds, endsAt: t.expiresAt, aiBlockedLabels: t.followsOwner ? rules.aiBlockedLabels : null };
  if (account.kind === "human") {
    if (!mayHaveKeys(account, rules)) return null;
    // It does what an agent does and nothing else, whatever they may do in the app.
    const permissions = AGENT_PERMISSIONS.filter((p) => p !== "imports.run" || can(account, p));
    return inInventories(t.inventoryOf, { ...caller, kind: "agent", permissions, givenBy: account, actsFor: { ...account, ...reach, via: "own", direct: true } });
  }
  if (t.followsOwner) {
    const { owner } = t.user;
    if (!owner?.isActive || owner.kind !== "human") return null;
    return { ...caller, actsFor: { ...accountOf(owner), ...reach, via: "agent", direct: false } };
  }
  return { ...caller, ...(!t.everywhere && { onlyIn: t.engagementIds }) };
}

/** The same, with who made an agent's key when that counts. Without them it doesn't get what depends on them. */
export async function callerWithGiver(t: ApiKey | null, rules: ConnectionRules): Promise<SessionUser | null> {
  const caller = callerOfKey(t, rules);
  if (!t?.createdById || !caller?.rights?.some((r) => OF_THE_GIVER.includes(r)) || caller.givenBy || t.user.owner?.vendorId) return caller;
  const maker = await db.User.where({ id: t.createdById, isActive: true }).with(ACCOUNT).first();
  return maker ? inInventories(t.inventoryOf, { ...caller, givenBy: accountOf(maker) }) : caller;
}
const OF_THE_GIVER: readonly TokenRight[] = ["themes", "inventory", "inventory_read"];

/** Lets a caller in to the asset inventories that were chosen for it. To see anything there it needs the right to, and whoever gave it has to have that still. */
export const inInventories = (of: readonly string[], caller: SessionUser): SessionUser => ({
  ...caller,
  inventoryOf: of,
  ...(caller.givenBy && caller.rights?.includes("inventory_read") && mayGiveInventory(caller.givenBy, "inventory_read") && { inventory: { of, through: caller.givenBy } }),
});
