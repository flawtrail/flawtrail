import { randomBytes } from "node:crypto";
import type { TokenRight } from "@flawtrail/core";
import type { H3Event } from "h3";
import type { Prisma } from "@flawtrail/db";
import { aiMayRead, engagementScope, teamScope, writeScope } from "./access";
import { ACCOUNT, TOKEN_PREFIX, accountOf, type SessionUser } from "./auth";
import { OAuthError, RESOURCES, isThisComputer, provesChallenge, signInChallenge, type AuthorizeRequest, type Resource } from "./oauth";

// Connected apps: an MCP client, or a tool that uses the REST API, that somebody
// let in by signing in and pressing Allow (utils/oauth.ts has the protocol). It
// acts as an agent of its own, made for that app and that person, so it can only
// propose. And it reaches at most what the person can still write in: `actsFor`
// in packages/db/src/access.ts. All of it is looked up at every request, so
// ending a connection, leaving an engagement or being deactivated counts at once.
//
// A tool that somebody works in themselves, such as Burp, can ask to write in
// their name. When they choose that, what it sends is theirs (writerOf): their
// draft, not something that waits in triage. An API key that somebody makes for
// themselves does the same (callerOfKey in auth.ts), by the same rules.

const CODE_MS = 60_000;
const ACCESS_MS = 60 * 60_000;
/** How long one that was allowed and never picked up stays. */
const UNFINISHED_MS = 10 * 60_000;
/** How long people still see that one was ended for them. */
const SHOW_ENDED_MS = 30 * 86_400_000;

// Not the prefix of agent tokens: neither kind can pass for the other.
const PREFIX = { code: "mcc_", access: "mca_", refresh: "mcr_" } as const;
type Kind = keyof typeof PREFIX;

function newToken(kind: Kind, expiresAt: Date | null) {
  const secret = PREFIX[kind] + randomBytes(32).toString("base64url");
  return { secret, row: { kind, tokenHash: hashSecret(secret), expiresAt } };
}

// Asked for when it is needed: auth.ts uses this file too, and may still be loading.
const withAccounts = () => ({ agent: { select: ACCOUNT }, user: { select: ACCOUNT } }) satisfies Prisma.AgentConnectionInclude;
type Connection = Prisma.AgentConnectionGetPayload<{ include: ReturnType<typeof withAccounts> }>;

/** An agent that was made for a connection. It gets no tokens of the other kind: those wouldn't end where the person's own access does. */
export const isConnectedApp = (email: string): boolean => /^app-[0-9a-f]{32}@agents\.invalid$/.test(email);

// ---------------------------------------------------------------------------
// Who may

export interface ConnectionRules {
  /** The setting under Settings > Agents and API keys: everybody who writes findings, or only those who manage agents. */
  everybody: boolean;
  /** Classifications that are kept away from AI. */
  aiBlockedLabels: string[];
}
export async function connectionRules(): Promise<ConnectionRules> {
  const org = await prisma.orgSettings.findUnique({ where: { id: "org" }, select: { connectApps: true, aiBlockedLabels: true } });
  return { everybody: !!org?.connectApps, aiBlockedLabels: org?.aiBlockedLabels ?? [] };
}

const may = (user: SessionUser, everybody: boolean) => can(user, "agents.manage") || (everybody && can(user, "findings.write"));

/** Connecting an app sends findings to whoever runs it, so not everybody decides that for themselves. */
export const mayConnect = async (user: SessionUser): Promise<boolean> => may(user, (await connectionRules()).everybody);

/** The same for an API key of one's own. It writes findings in their name, so they have to write findings themselves. */
export const mayHaveKeys = (user: SessionUser, { everybody }: ConnectionRules): boolean => !user.outside && can(user, "findings.write") && may(user, everybody);

/** Prisma filter: the engagements somebody can choose for an app. One that writes in their name also reaches those that are kept away from AI. */
export const connectScope = async (user: SessionUser, direct = false): Promise<Prisma.EngagementWhereInput> => ({ AND: [writeScope(user), direct ? {} : aiMayRead((await connectionRules()).aiBlockedLabels)] });

/** Whether it works right now. Being deactivated or losing the right stops it, and getting that back starts it again. Ending it is for good. */
const works = (c: Connection, { everybody }: ConnectionRules): boolean =>
  !c.endedAt && (!c.expiresAt || c.expiresAt > new Date()) && c.agent.isActive && c.user.isActive && c.user.kind === "human" && may(accountOf(c.user), everybody);

/** What it may do besides reading. Only one that was let in to everything makes engagements. */
const rightsOf = (c: Connection): TokenRight[] => (c.scope === "write" ? ["findings", ...(c.report ? ["report" as const] : []), "log", "imports", ...(c.everywhere ? ["engagements" as const] : [])] : []);

/** The agent it acts as, held to what the person can do. */
function callerOf(c: Connection, { aiBlockedLabels }: ConnectionRules): SessionUser {
  const person = accountOf(c.user);
  const agent = accountOf(c.agent);
  // Whoever may no longer write findings has no name to write them in.
  const direct = c.direct && c.resource === "v1" && c.scope === "write" && can(person, "findings.write");
  return {
    ...agent,
    permissions: agent.permissions.filter((p) => p !== "imports.run" || can(person, "imports.run")),
    tokenId: c.id,
    rights: rightsOf(c),
    actsFor: { ...person, via: "app", app: c.clientName, everywhere: c.everywhere, engagementIds: c.engagementIds, direct, endsAt: c.expiresAt, aiBlockedLabels: direct ? null : aiBlockedLabels },
  };
}

/** Whose name it writes in, when they chose "Write in my name": theirs, as they are now. What it does is recorded with the app beside it. Null: its own, as an agent. */
export const writerOf = (agent: SessionUser): SessionUser | null => (agent.actsFor?.direct ? { ...agent.actsFor, tokenId: agent.tokenId } : null);

/** Who calls the MCP endpoint: an agent with a key, or a connected app. */
export async function requireMcpCaller(event: H3Event): Promise<SessionUser> {
  const token = bearerOf(event);
  return token?.startsWith(TOKEN_PREFIX) ? requireApiKey(event, token, "mcp") : requireConnection(event, token, "mcp");
}

/** A connected app with a token for this address. One for the other address is as good as none. */
export async function requireConnection(event: H3Event, token: string | undefined, resource: Resource): Promise<SessionUser> {
  if (token) await throttle(event, "api-token", { limit: 600, windowMs: 60_000, lockMs: 60_000 });
  const found = token?.startsWith(PREFIX.access) ? await prisma.agentConnectionToken.findUnique({ where: { tokenHash: hashSecret(token) }, include: { connection: { include: withAccounts() } } }) : null;
  const now = new Date();
  const c = found?.kind === "access" && found.expiresAt && found.expiresAt > now ? found.connection : null;
  const rules = await connectionRules();
  if (!c || c.resource !== resource || !works(c, rules)) {
    // This is how an app learns where to sign in.
    setResponseHeader(event, "WWW-Authenticate", signInChallenge(!!token, resource));
    const wrong = c && c.resource !== resource && `This connection is for ${RESOURCES[c.resource as Resource].path}. Sign in again from the app for ${RESOURCES[resource].path}.`;
    throw createError({ statusCode: 401, statusMessage: wrong || (token ? "This connection ended or has to be renewed. Sign in again from the app." : "Sign in from the app, or send an API token as Authorization: Bearer sk_…") });
  }
  if (!c.lastUsedAt || now.getTime() - c.lastUsedAt.getTime() > 60_000) {
    prisma.agentConnection.update({ where: { id: c.id }, data: { lastUsedAt: now, lastUsedIp: keptIp(event) } }).catch(() => {});
  }
  return callerOf(c, rules);
}

/** Who made an earlier request, by the key or connection it came with, as they are now. Null when that has ended. */
export async function callerAgain(tokenId: string): Promise<SessionUser | null> {
  const [c, token, rules] = await Promise.all([prisma.agentConnection.findUnique({ where: { id: tokenId }, include: withAccounts() }), prisma.apiToken.findUnique({ where: { id: tokenId }, include: withOwner() }), connectionRules()]);
  if (c) return works(c, rules) ? callerOf(c, rules) : null;
  return callerOfKey(token, rules);
}

// ---------------------------------------------------------------------------
// Allowing one

export interface Allowed {
  /** All they can write in, also what comes later. Then nothing is chosen. */
  everywhere: boolean;
  engagementIds: string[];
  scope: "read" | "write";
  /** Write in my name. Holds only when the app asked for it. */
  direct: boolean;
  /** Edit the report: also what others wrote. */
  report: boolean;
  /** Null: until somebody ends it. */
  days: number | null;
}

/** Only an app that asks for it can write in somebody's name, and only of people who write findings themselves. */
export const mayWriteAs = (me: SessionUser, request: AuthorizeRequest): boolean => request.direct && can(me, "findings.write");

const accessOf = (c: { scope: string; direct: boolean; report: boolean }) => `${c.direct ? "read, and write in their name" : c.scope === "write" ? "read and submit" : "read only"}${c.report ? ", and edit the report" : ""}`;

/** Makes the connection and the code for it. Returns the code. */
export async function allowConnection(event: H3Event, me: SessionUser, request: AuthorizeRequest, allowed: Allowed): Promise<string> {
  const direct = mayWriteAs(me, request) && allowed.scope === "write" && allowed.direct;
  const report = allowed.scope === "write" && allowed.report;
  const ids = allowed.everywhere ? [] : [...new Set(allowed.engagementIds)];
  const engagements = await prisma.engagement.findMany({ where: { AND: [{ id: { in: ids } }, await connectScope(me, direct)] }, select: { id: true } });
  if (engagements.length !== ids.length) throw createError({ statusCode: 409, statusMessage: "An app can no longer reach one of these engagements. Reload the page and choose again." });

  const { client } = request;
  const clientHash = hashSecret(client.id);
  // The same app and person always get the same agent, also when they press Allow twice.
  const email = `app-${hashSecret(`${clientHash}:${me.id}`).slice(0, 32)}@agents.invalid`;
  const role = await prisma.role.findUnique({ where: { key: "agent" }, select: { id: true } });
  if (!role) throw createError({ statusCode: 409, statusMessage: "The agent role is missing. Ask an administrator to restore it under Roles." });

  const code = newToken("code", new Date(Date.now() + CODE_MS));
  const { agent, added, connection } = await prisma.$transaction(async (tx) => {
    const agent = await tx.user.upsert({
      where: { email },
      update: {},
      create: { email, kind: "agent", name: `${client.name}, for ${me.name}`.slice(0, 120), title: "Connected app", description: "Made when they connected this app. It reaches only what they let it in to.", passwordHash: null, roleId: role.id, ownerId: me.id },
      select: { id: true, name: true, isActive: true },
    });
    if (!agent.isActive) throw createError({ statusCode: 403, statusMessage: `An administrator switched "${agent.name}" off. Ask them to switch it on again.` });
    const on = await tx.engagementMember.findMany({ where: { userId: agent.id, engagementId: { in: ids } }, select: { engagementId: true } });
    const added = ids.filter((id) => !on.some((m) => m.engagementId === id));
    await tx.engagementMember.createMany({ data: added.map((engagementId) => ({ engagementId, userId: agent.id, role: "agent" })), skipDuplicates: true });
    await tx.agentConnection.deleteMany({ where: { userId: me.id, startedAt: null, createdAt: { lt: new Date(Date.now() - UNFINISHED_MS) } } });
    const connection = await tx.agentConnection.create({
      data: {
        agentId: agent.id,
        userId: me.id,
        clientName: client.name,
        clientHash,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        resource: request.resource,
        scope: allowed.scope,
        direct,
        report,
        everywhere: allowed.everywhere,
        engagementIds: ids,
        expiresAt: allowed.days ? new Date(Date.now() + allowed.days * 86_400_000) : null,
        tokens: { create: code.row },
      },
      select: { id: true, expiresAt: true },
    });
    return { agent, added, connection };
  });
  await recordActivity(event, {
    actor: me,
    action: "connected_app",
    entityType: "connection",
    entityId: connection.id,
    metadata: { name: client.name, agentId: agent.id, access: accessOf({ scope: allowed.scope, direct, report }), for: RESOURCES[request.resource].path, engagements: allowed.everywhere ? "all" : ids.length, ends: connection.expiresAt?.toISOString().slice(0, 10) ?? "when somebody ends it", goesBackTo: placeOf(request.redirectUri) },
  });
  for (const engagementId of added) await recordActivity(event, { actor: me, action: "updated_team", entityType: "engagement", entityId: engagementId, engagementId, metadata: { added: [agent.name] } });
  return code.secret;
}

const placeOf = (redirectUri: string) => (isThisComputer(redirectUri) ? "a program on their computer" : new URL(redirectUri).host);

// ---------------------------------------------------------------------------
// Tokens

export interface TokenAnswer {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

/** How long an app can ask again with a token it has spent, in case the answer never reached it. */
const LOST_MS = 30_000;
const NOT_GOOD = "That is unknown, spent or expired. Sign in again.";

/** What the tokens of a connection are good for, in the words an app knows. */
const scopeOf = (c: Connection, rules: ConnectionRules): string => ["read", ...(c.scope === "write" ? ["submit"] : []), ...(c.report ? ["report"] : []), ...(callerOf(c, rules).actsFor?.direct ? ["direct"] : [])].join(" ");

/**
 * Trades a code or a refresh token for new tokens. Each works once: whoever brings one again may have stolen it, so then everything ends.
 * Only a refresh token has a moment more, for an answer that got lost on the way. That gives other tokens and spends the first ones. If
 * somebody does have those, they bring a spent token next, and everything ends after all.
 * The new ones are always for the same address and the same rights as the person allowed, whatever is asked for now.
 */
async function trade(event: H3Event, kind: "code" | "refresh", secret: string, clientId: string, resource: Resource | undefined, fits: (c: Connection) => boolean = () => true): Promise<TokenAnswer> {
  const found = await prisma.agentConnectionToken.findUnique({ where: { tokenHash: hashSecret(secret) }, include: { connection: { include: withAccounts() } } });
  const c = found?.connection;
  if (!found || !c || found.kind !== kind || c.clientHash !== hashSecret(clientId) || !fits(c)) throw new OAuthError("invalid_grant", NOT_GOOD);
  if (resource && resource !== c.resource) throw new OAuthError("invalid_target", `This connection is for ${RESOURCES[c.resource as Resource].path} only. Sign in again for the other address.`);
  await throttleKey(`oauth-trade:${c.id}`, { limit: 60, windowMs: 10 * 60_000, lockMs: 60_000 });

  const now = new Date();
  const rules = await connectionRules();
  const lost = kind === "refresh" && !!found.usedAt && now.getTime() - found.usedAt.getTime() < LOST_MS;
  if ((!found.usedAt || lost) && ((found.expiresAt && found.expiresAt <= now) || !works(c, rules))) throw new OAuthError("invalid_grant", NOT_GOOD);
  const answer = found.usedAt && !lost
    ? null
    : await prisma.$transaction(async (tx) => {
        // Two at the same time: only one of them gets a row.
        const { count } = await tx.agentConnectionToken.updateMany({ where: lost ? { fromId: found.id, kind: "refresh", usedAt: null } : { id: found.id, usedAt: null }, data: { usedAt: now } });
        if (!count) return null;
        if (lost) await tx.agentConnectionToken.deleteMany({ where: { fromId: found.id, kind: "access" } });
        await tx.agentConnectionToken.deleteMany({ where: { connectionId: c.id, kind: "access", expiresAt: { lt: now } } });
        if (!c.startedAt) await tx.agentConnection.update({ where: { id: c.id }, data: { startedAt: now } });
        const until = Math.min(now.getTime() + ACCESS_MS, c.expiresAt?.getTime() ?? Infinity);
        const access = newToken("access", new Date(until));
        const refresh = newToken("refresh", null);
        await tx.agentConnectionToken.createMany({ data: [access.row, refresh.row].map((row) => ({ ...row, connectionId: c.id, fromId: kind === "refresh" ? found.id : null })) });
        return { access_token: access.secret, token_type: "Bearer" as const, expires_in: Math.floor((until - now.getTime()) / 1000), refresh_token: refresh.secret, scope: scopeOf(c, rules) };
      });
  if (answer) return answer;
  if (await endConnection(c.id, "reuse")) await recordActivity(event, { actor: accountOf(c.agent), action: "app_token_reused", entityType: "connection", entityId: c.id, metadata: { app: c.clientName, person: c.user.name, token: kind === "code" ? "sign-in code" : "refresh token" } });
  throw new OAuthError("invalid_grant", "That was used before, so this connection has ended. Sign in again.");
}

export const redeemCode = (event: H3Event, clientId: string, resource: Resource | undefined, code: string, verifier: string, redirectUri: string) =>
  trade(event, "code", code, clientId, resource, (c) => provesChallenge(verifier, c.codeChallenge) && (!redirectUri || redirectUri === c.redirectUri));

export const refreshTokens = (event: H3Event, clientId: string, resource: Resource | undefined, token: string) => trade(event, "refresh", token, clientId, resource);

// ---------------------------------------------------------------------------
// Ending one

/** For good, and at once. False when it had already ended. */
async function endConnection(id: string, by: "person" | "admin" | "app" | "reuse"): Promise<boolean> {
  const { count } = await prisma.agentConnection.updateMany({ where: { id, endedAt: null }, data: { endedAt: new Date(), endedBy: by } });
  await prisma.agentConnectionToken.deleteMany({ where: { connectionId: id } });
  return count > 0;
}

/** All that somebody let in, and their own API keys. When a password is changed or a device is lost, whoever had it may have connected an app or made a key too. */
export async function endConnectionsOf(userId: string, by: "person" | "admin"): Promise<{ apps: number; keys: number }> {
  const [all, keys] = await Promise.all([
    prisma.agentConnection.findMany({ where: { userId, endedAt: null }, select: { id: true, startedAt: true } }),
    prisma.apiToken.updateMany({ where: { userId, AND: stillOpen() }, data: { revokedAt: new Date() } }),
  ]);
  for (const c of all) await endConnection(c.id, by);
  return { apps: all.filter((c) => c.startedAt).length, keys: keys.count };
}

/** Prisma filter: keys that weren't revoked, and whose time isn't up. */
export const stillOpen = (): Prisma.ApiTokenWhereInput => ({ revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] });

/** The app signs out (RFC 7009). It never hears whether the token was known. */
export async function revokeToken(event: H3Event, clientId: string, token: string): Promise<void> {
  const found = await prisma.agentConnectionToken.findUnique({ where: { tokenHash: hashSecret(token) }, include: { connection: { include: withAccounts() } } });
  const c = found?.connection;
  if (!c || found.kind === "code" || c.clientHash !== hashSecret(clientId)) return;
  if (await endConnection(c.id, "app")) await recordActivity(event, { actor: accountOf(c.agent), action: "disconnected_app", entityType: "connection", entityId: c.id, metadata: { app: c.clientName, person: c.user.name } });
}

/** Somebody ends one: their own, or any of them for whoever manages agents. */
export async function disconnectApp(event: H3Event, me: SessionUser, id: string, by: "person" | "admin"): Promise<void> {
  const c = await prisma.agentConnection.findFirst({ where: { id, ...(by === "person" && { userId: me.id }) }, select: { clientName: true, user: { select: { name: true } } } });
  if (!c) notFound("That connection");
  if (await endConnection(id, by)) await recordActivity(event, { actor: me, action: "disconnected_app", entityType: "connection", entityId: id, metadata: { name: c.clientName, ...(by === "admin" && { person: c.user.name }) } });
}

// ---------------------------------------------------------------------------
// Showing them

/** Those that count, and those that were ended because somebody used an old token again: people should hear about that. */
export async function listConnections(where: Prisma.AgentConnectionWhereInput, reader: SessionUser) {
  const now = Date.now();
  const rows = await prisma.agentConnection.findMany({
    where: { AND: [where, { startedAt: { not: null } }, { OR: [{ endedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date(now) } }] }, { endedBy: "reuse", endedAt: { gt: new Date(now - SHOW_ENDED_MS) } }] }] },
    orderBy: { createdAt: "desc" },
    take: 500,
    include: withAccounts(),
  });
  const rules = await connectionRules();
  return Promise.all(
    rows.map(async (c) => {
      const caller = callerOf(c, rules);
      const reaches = teamScope(caller);
      const [engagements, all] = c.endedAt
        ? [[], 0]
        : await Promise.all([prisma.engagement.findMany({ where: { AND: [reaches, await engagementScope(reader)] }, orderBy: { code: "asc" }, select: { id: true, code: true, title: true } }), prisma.engagement.count({ where: reaches })]);
      return {
        id: c.id,
        name: c.clientName,
        /** Where it was connected from. Null: a program on their computer. */
        address: isThisComputer(c.redirectUri) ? null : new URL(c.redirectUri).host,
        agent: { id: c.agent.id, name: c.agent.name },
        person: { id: c.user.id, name: c.user.name },
        scope: c.scope === "write" ? ("write" as const) : ("read" as const),
        /** What it was connected to: /api/mcp or /api/v1. */
        path: RESOURCES[c.resource as Resource].path,
        /** It writes in the person's name, and does so now. */
        direct: !!caller.actsFor?.direct,
        report: c.report,
        createdAt: c.createdAt.toISOString(),
        lastUsedAt: c.lastUsedAt?.toISOString() ?? null,
        expiresAt: c.expiresAt?.toISOString() ?? null,
        endedAt: c.endedAt?.toISOString() ?? null,
        works: works(c, rules),
        /** All the person can write in. Otherwise what was chosen for it. */
        everywhere: c.everywhere,
        /** What it reaches now, which can be less than what was chosen. */
        engagements,
        /** Others it reaches, which the reader can't open. */
        beyond: all - engagements.length,
      };
    }),
  );
}
