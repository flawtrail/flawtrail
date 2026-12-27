import { createHash, randomBytes } from "node:crypto";
import type { H3Event } from "h3";
import { DEMO_PERMISSIONS, TOKEN_RIGHTS, hasPermission, type Permission, type TokenRight } from "@flawtrail/core";
import { access as rules, demoOn, type Prisma } from "@flawtrail/db";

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
  /** Agent requests: the only engagements this token opens. Missing: all that the agent is on. */
  onlyIn?: readonly string[];
  /** A connected app: what it calls itself, who connected it, and what they let it in to: everything, or the engagements they chose. It never reaches more than they do. `direct`: it writes in their name (writerOf in connections.ts). */
  actsFor?: SessionUser & { app: string; everywhere: boolean; engagementIds: string[]; direct: boolean; endsAt: Date | null; aiBlockedLabels: string[] };
}

/** The most an agent can ever do. */
export const AGENT_PERMISSIONS = ["agent.submit", "imports.run"] as const;

/** What `accountOf` needs of a user. */
export const ACCOUNT = { ...rules.VIEWER, email: true, name: true, title: true, kind: true, vendorId: true, isActive: true, role: { select: { key: true, name: true, permissions: true } } } satisfies Prisma.UserSelect;
type AccountRow = Prisma.UserGetPayload<{ select: typeof ACCOUNT }>;

/** A user as the rest of the server knows them. The only place that says what an account may do. */
export function accountOf(u: AccountRow): SessionUser {
  const agent = u.kind === "agent";
  const viewer = rules.viewerOf(u);
  // An agent acts within what agents may do, whatever its role was edited to: it
  // never has administrative rights. Nor has anybody in a demo.
  const most: readonly string[] | null = agent ? AGENT_PERMISSIONS : demoOn() ? DEMO_PERMISSIONS : null;
  return {
    ...viewer,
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
// API tokens (agents and scripts): "sk_" + 32 random bytes, base64url. Only
// the sha256 is stored; the secret is shown once when it is issued.

export const TOKEN_PREFIX = "sk_";

export function newApiToken(): { secret: string; prefix: string; hash: string } {
  const secret = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { secret, prefix: secret.slice(0, 10), hash: createHash("sha256").update(secret).digest("hex") };
}

/** What a program brings: Authorization: Bearer …. */
export const bearerOf = (event: H3Event): string | undefined => /^Bearer\s+(\S+)$/i.exec(getHeader(event, "authorization") ?? "")?.[1];

/**
 * The agent (or script) behind a bearer token, or an app that somebody let in to
 * /api/v1 by signing in (utils/connections.ts). Used only by /api/v1 and the MCP
 * endpoint; the rest of the API accepts only browser sessions. `need`: what the
 * route does. Every token may read.
 */
export async function requireApiToken(event: H3Event, need: "read" | TokenRight): Promise<SessionUser> {
  const token = bearerOf(event);
  const agent = token?.startsWith(TOKEN_PREFIX) ? await requireAgentToken(event, token) : await requireConnection(event, token, "v1");
  if (need !== "read") assertAgentMay(agent, need);
  return agent;
}

/** The agent whose token this is. */
export async function requireAgentToken(event: H3Event, token: string): Promise<SessionUser> {
  await throttle(event, "api-token", { limit: 600, windowMs: 60_000, lockMs: 60_000 });
  const hash = createHash("sha256").update(token).digest("hex");
  const t = await prisma.apiToken.findUnique({ where: { tokenHash: hash }, include: { user: { select: ACCOUNT } } });
  const agent = agentOfToken(t);
  if (!t || !agent) throw sayError(401, "token.unknown");
  const now = new Date();
  if (!t.lastUsedAt || now.getTime() - t.lastUsedAt.getTime() > 60_000) {
    prisma.apiToken.update({ where: { id: t.id }, data: { lastUsedAt: now, lastUsedIp: keptIp(event) } }).catch(() => {});
  }
  return agent;
}

/** The agent a token belongs to. Null when it doesn't work any more. */
export function agentOfToken(t: Prisma.ApiTokenGetPayload<{ include: { user: { select: typeof ACCOUNT } } }> | null): SessionUser | null {
  if (!t || t.revokedAt || (t.expiresAt && t.expiresAt < new Date()) || !t.user.isActive) return null;
  return { ...accountOf(t.user), tokenId: t.id, rights: TOKEN_RIGHTS.filter((r) => t.rights.includes(r)), ...(!t.everywhere && { onlyIn: t.engagementIds }) };
}
