import { randomBytes } from "node:crypto";
import type { TokenRight } from "@flawtrail/core";
import type { H3Event } from "h3";
import { addAll, allOf, always, and, type CollectionRowOf, count, each, everything, or, there, type Where } from "@flawtrail/db";
import { aiMayRead, engagementScope, teamScope, writeScope } from "./access";
import { agentMay } from "./agent-rights";
import { ACCOUNT, TOKEN_PREFIX, accountOf, type SessionUser } from "./auth";
import { checkInventories, inventoriesFor, letSourceIn, whoseInventories } from "./key-inventories";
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

const withAccounts = db.AgentConnection.fragment((c) => c.include("agent", (a) => always(a.with(ACCOUNT))).include("user", (u) => always(u.with(ACCOUNT))));
type Connection = CollectionRowOf<ReturnType<typeof withAccounts>>;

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
  const org = await db.OrgSettings.where({ id: "org" }).select("connectApps", "aiBlockedLabels").first();
  return { everybody: !!org?.connectApps, aiBlockedLabels: org?.aiBlockedLabels ?? [] };
}

const may = (user: SessionUser, everybody: boolean) => can(user, "agents.manage") || (everybody && can(user, "findings.write"));

/** Connecting an app sends findings to whoever runs it, so not everybody decides that for themselves. */
export const mayConnect = async (user: SessionUser): Promise<boolean> => may(user, (await connectionRules()).everybody);

/** The same for an API key of one's own. It writes findings in their name, so they have to write findings themselves. */
export const mayHaveKeys = (user: SessionUser, { everybody }: ConnectionRules): boolean => !user.outside && can(user, "findings.write") && may(user, everybody);

/** Prisma filter: the engagements somebody can choose for an app. One that writes in their name also reaches those that are kept away from AI. */
export const connectScope = async (user: SessionUser, direct = false): Promise<Where<"Engagement">> => (direct ? writeScope(user) : allOf(writeScope(user), aiMayRead((await connectionRules()).aiBlockedLabels)));

/** Whether it works right now. Being deactivated or losing the right stops it, and getting that back starts it again. Ending it is for good. */
const works = (c: Connection, { everybody }: ConnectionRules): boolean =>
  !c.endedAt && (!c.expiresAt || c.expiresAt > new Date()) && c.agent.isActive && c.user.isActive && c.user.kind === "human" && may(accountOf(c.user), everybody);

/** What it may do besides reading. Only one that was let in to everything makes engagements. */
const rightsOf = (c: Connection): TokenRight[] => [...(c.scope === "write" ? (["findings", ...(c.report ? ["report" as const] : []), "log", "imports", ...(c.everywhere ? ["engagements" as const] : []), ...(c.themes ? ["themes" as const] : [])] as const) : []), ...inventoryRights(c)];
/** The same for the asset inventory. Adding to it is submitting. */
const inventoryRights = (c: { scope: string; inventory: string }): TokenRight[] => [...(c.scope === "write" && ["submit", "both"].includes(c.inventory) ? ["inventory" as const] : []), ...(["read", "both"].includes(c.inventory) ? ["inventory_read" as const] : [])];

/** The agent it acts as, held to what the person can do. */
function callerOf(c: Connection, { aiBlockedLabels }: ConnectionRules): SessionUser {
  const person = accountOf(c.user);
  const agent = accountOf(c.agent);
  // Whoever may no longer write findings has no name to write them in.
  const direct = c.direct && c.resource === "v1" && c.scope === "write" && can(person, "findings.write");
  return inInventories(c.inventoryOf, {
    ...agent,
    permissions: agent.permissions.filter((p) => p !== "imports.run" || can(person, "imports.run")),
    tokenId: c.id,
    rights: rightsOf(c),
    givenBy: person,
    actsFor: { ...person, via: "app", app: c.clientName, everywhere: c.everywhere, engagementIds: c.engagementIds, direct, endsAt: c.expiresAt, aiBlockedLabels: direct ? null : aiBlockedLabels },
  });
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
  const found = token?.startsWith(PREFIX.access) ? await db.AgentConnectionToken.where({ tokenHash: hashSecret(token) }).include("connection", (a) => always(a.with(withAccounts))).first() : null;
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
    db.AgentConnection.where({ id: c.id }).updateAndCount({ lastUsedAt: now, lastUsedIp: keptIp(event) }).catch(() => {});
  }
  return callerOf(c, rules);
}

/** Who made an earlier request, by the key or connection it came with, as they are now. Null when that has ended. */
export async function callerAgain(tokenId: string): Promise<SessionUser | null> {
  const [c, token, rules] = await Promise.all([db.AgentConnection.where({ id: tokenId }).with(withAccounts).first(), db.ApiToken.where({ id: tokenId }).with(withOwner).first(), connectionRules()]);
  if (c) return works(c, rules) ? callerOf(c, rules) : null;
  return callerWithGiver(token, rules);
}

// ---------------------------------------------------------------------------
// Allowing one

export const INVENTORY_ACCESS = ["", "read", "submit", "both"] as const;
export type InventoryAccess = (typeof INVENTORY_ACCESS)[number];

export interface Allowed {
  /** All they can write in, also what comes later. Then nothing is chosen. */
  everywhere: boolean;
  engagementIds: string[];
  scope: "read" | "write";
  /** Write in my name. Holds only when the app asked for it. */
  direct: boolean;
  /** Edit the report: also what others wrote. */
  report: boolean;
  /** Make and edit report themes, whatever engagements are chosen. Holds only when they may do that themselves. */
  themes: boolean;
  /** The asset inventory: read it, add to it, or both. Holds only as far as they may do that themselves. */
  inventory: InventoryAccess;
  /** Whose: ids of customers, "own", or "*" for all that they can open. */
  inventoryOf: string[];
  /** Null: until somebody ends it. */
  days: number | null;
}

/** Only an app that asks for it can write in somebody's name, and only of people who write findings themselves. */
export const mayWriteAs = (me: SessionUser, request: AuthorizeRequest): boolean => request.direct && can(me, "findings.write");

const accessOf = (c: { scope: string; direct: boolean; report: boolean; themes: boolean; inventory: string }) => `${c.direct ? "read, and write in their name" : c.scope === "write" ? "read and submit" : "read only"}${c.report ? ", and edit the report" : ""}${c.themes ? ", and make and edit report themes" : ""}${c.inventory ? `, and ${{ read: "read", submit: "add to", both: "read and add to" }[c.inventory]} the asset inventory` : ""}`;

/** Makes the connection and the code for it. Returns the code. */
export async function allowConnection(event: H3Event, me: SessionUser, request: AuthorizeRequest, allowed: Allowed): Promise<string> {
  const direct = mayWriteAs(me, request) && allowed.scope === "write" && allowed.direct;
  const report = allowed.scope === "write" && allowed.report;
  const themes = allowed.scope === "write" && allowed.themes;
  if (themes && !mayGiveThemes(me)) throw sayError(403, "agent.youMayNotDesign");
  const inventory = allowed.scope === "write" ? allowed.inventory : allowed.inventory === "both" || allowed.inventory === "read" ? "read" : "";
  const opens = inventoryRights({ scope: allowed.scope, inventory });
  const inventoryOf = whoseInventories(opens, allowed.inventoryOf);
  const ids = allowed.everywhere ? [] : [...new Set(allowed.engagementIds)];
  const engagements = await db.Engagement.where((e) => e.id.in(ids)).where(await connectScope(me, direct)).select("id").all();
  if (engagements.length !== ids.length) throw createError({ statusCode: 409, statusMessage: "An app can no longer reach one of these engagements. Reload the page and choose again." });

  const { client } = request;
  const clientHash = hashSecret(client.id);
  // The same app and person always get the same agent, also when they press Allow twice.
  const email = `app-${hashSecret(`${clientHash}:${me.id}`).slice(0, 32)}@agents.invalid`;
  await checkInventories(me, opens, inventoryOf, (await db.User.where({ email }).select("id").first())?.id ?? null);
  const role = await db.Role.where({ key: "agent" }).select("id").first();
  if (!role) throw createError({ statusCode: 409, statusMessage: "The agent role is missing. Ask an administrator to restore it under Roles." });

  const code = newToken("code", new Date(Date.now() + CODE_MS));
  const { agent, added, connection } = await db.transaction(async (tx) => {
    const agent = await tx.User.select("id", "name", "isActive").upsert({ create: { email, kind: "agent", name: `${client.name}, for ${me.name}`.slice(0, 120), title: "Connected app", description: "Made when they connected this app. It reaches only what they let it in to.", passwordHash: null, roleId: role.id, ownerId: me.id }, update: {}, conflictOn: ["email"] });
    if (!agent.isActive) throw createError({ statusCode: 403, statusMessage: `An administrator switched "${agent.name}" off. Ask them to switch it on again.` });
    const on = await tx.EngagementMember.where((e) => and(e.userId.eq(agent.id), e.engagementId.in(ids))).select("engagementId").all();
    const added = ids.filter((id) => !on.some((m) => m.engagementId === id));
    await addAll(tx, "EngagementMember", added.map((engagementId) => ({ engagementId, userId: agent.id, role: "agent" })), { skip: true });
    await letSourceIn(tx, agent, opens, inventoryOf);
    await tx.AgentConnection.where((a) => and(a.userId.eq(me.id), a.startedAt.isNull(), a.createdAt.lt(new Date(Date.now() - UNFINISHED_MS)))).deleteAndCount();
    const connection = await tx.AgentConnection.select("id", "expiresAt").create({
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
      themes,
      inventory,
      inventoryOf,
      everywhere: allowed.everywhere,
      engagementIds: ids,
      expiresAt: allowed.days ? new Date(Date.now() + allowed.days * 86_400_000) : null,
      tokens: each([code.row]),
    });
    return { agent, added, connection };
  });
  await recordActivity(event, {
    actor: me,
    action: "connected_app",
    entityType: "connection",
    entityId: connection.id,
    metadata: { name: client.name, agentId: agent.id, access: accessOf({ scope: allowed.scope, direct, report, themes, inventory }), for: RESOURCES[request.resource].path, engagements: allowed.everywhere ? "all" : ids.length, ...(inventory && { inventories: inventoryOf.includes("*") ? "all" : inventoryOf.length }), ends: connection.expiresAt?.toISOString().slice(0, 10) ?? "when somebody ends it", goesBackTo: placeOf(request.redirectUri) },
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
const scopeOf = (c: Connection, rules: ConnectionRules): string => ["read", ...(c.scope === "write" ? ["submit"] : []), ...(c.report ? ["report"] : []), ...(c.themes ? ["themes"] : []), ...(c.inventory ? ["inventory"] : []), ...(callerOf(c, rules).actsFor?.direct ? ["direct"] : [])].join(" ");

/**
 * Trades a code or a refresh token for new tokens. Each works once: whoever brings one again may have stolen it, so then everything ends.
 * Only a refresh token has a moment more, for an answer that got lost on the way. That gives other tokens and spends the first ones. If
 * somebody does have those, they bring a spent token next, and everything ends after all.
 * The new ones are always for the same address and the same rights as the person allowed, whatever is asked for now.
 */
async function trade(event: H3Event, kind: "code" | "refresh", secret: string, clientId: string, resource: Resource | undefined, fits: (c: Connection) => boolean = () => true): Promise<TokenAnswer> {
  const found = await db.AgentConnectionToken.where({ tokenHash: hashSecret(secret) }).include("connection", (a) => always(a.with(withAccounts))).first();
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
    : await db.transaction(async (tx) => {
        // Two at the same time: only one of them gets a row.
        const count = await tx.AgentConnectionToken.where(lost ? (a) => and(a.fromId.eq(found.id), a.kind.eq("refresh"), a.usedAt.isNull()) : (a) => and(a.id.eq(found.id), a.usedAt.isNull())).updateAndCount({ usedAt: now });
        if (!count) return null;
        if (lost) await tx.AgentConnectionToken.where({ fromId: found.id, kind: "access" }).deleteAndCount();
        await tx.AgentConnectionToken.where((a) => and(a.connectionId.eq(c.id), a.kind.eq("access"), a.expiresAt.lt(now))).deleteAndCount();
        if (!c.startedAt) there(await tx.AgentConnection.where({ id: c.id }).updateFirst({ startedAt: now }));
        const until = Math.min(now.getTime() + ACCESS_MS, c.expiresAt?.getTime() ?? Infinity);
        const access = newToken("access", new Date(until));
        const refresh = newToken("refresh", null);
        await addAll(tx, "AgentConnectionToken", [access.row, refresh.row].map((row) => ({ ...row, connectionId: c.id, fromId: kind === "refresh" ? found.id : null })));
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
  const count = await db.AgentConnection.where({ id, endedAt: null }).updateAndCount({ endedAt: new Date(), endedBy: by });
  await db.AgentConnectionToken.where({ connectionId: id }).deleteAndCount();
  return count > 0;
}

/** All that somebody let in, and their own API keys. When a password is changed or a device is lost, whoever had it may have connected an app or made a key too. */
export async function endConnectionsOf(userId: string, by: "person" | "admin"): Promise<{ apps: number; keys: number }> {
  const [all, keys] = await Promise.all([
    db.AgentConnection.where({ userId, endedAt: null }).select("id", "startedAt").all(),
    db.ApiToken.where((a) => and(a.userId.eq(userId), stillOpen()(a))).updateAndCount({ revokedAt: new Date() }),
  ]);
  for (const c of all) await endConnection(c.id, by);
  return { apps: all.filter((c) => c.startedAt).length, keys };
}

/** Prisma filter: keys that weren't revoked, and whose time isn't up. */
export const stillOpen = (): Where<"ApiToken"> => (a) => and(a.revokedAt.isNull(), or(a.expiresAt.isNull(), a.expiresAt.gt(new Date())));

/** The app signs out (RFC 7009). It never hears whether the token was known. */
export async function revokeToken(event: H3Event, clientId: string, token: string): Promise<void> {
  const found = await db.AgentConnectionToken.where({ tokenHash: hashSecret(token) }).include("connection", (a) => always(a.with(withAccounts))).first();
  const c = found?.connection;
  if (!c || found.kind === "code" || c.clientHash !== hashSecret(clientId)) return;
  if (await endConnection(c.id, "app")) await recordActivity(event, { actor: accountOf(c.agent), action: "disconnected_app", entityType: "connection", entityId: c.id, metadata: { app: c.clientName, person: c.user.name } });
}

/** Somebody ends one: their own, or any of them for whoever manages agents. */
export async function disconnectApp(event: H3Event, me: SessionUser, id: string, by: "person" | "admin"): Promise<void> {
  const c = await db.AgentConnection.where((a) => and(a.id.eq(id), by === "person" ? a.userId.eq(me.id) : everything())).select("clientName").include("user", (u) => always(u.select("name"))).first();
  if (!c) notFound("That connection");
  if (await endConnection(id, by)) await recordActivity(event, { actor: me, action: "disconnected_app", entityType: "connection", entityId: id, metadata: { name: c.clientName, ...(by === "admin" && { person: c.user.name }) } });
}

// ---------------------------------------------------------------------------
// Showing them

/** Those that count, and those that were ended because somebody used an old token again: people should hear about that. */
export async function listConnections(where: Where<"AgentConnection">, reader: SessionUser) {
  const now = Date.now();
  const rows = await db.AgentConnection.where(where)
    .where((a) => a.startedAt.isNotNull())
    .where((a) => or(and(a.endedAt.isNull(), or(a.expiresAt.isNull(), a.expiresAt.gt(new Date(now)))), and(a.endedBy.eq("reuse"), a.endedAt.gt(new Date(now - SHOW_ENDED_MS)))))
    .orderBy((a) => a.createdAt.desc())
    .limit(500)
    .with(withAccounts)
    .all();
  const rules = await connectionRules();
  const inventories = await inventoriesFor(reader, rows.map((c) => ({ rights: rightsOf(c), inventoryOf: c.inventoryOf })));
  return Promise.all(
    rows.map(async (c) => {
      const caller = callerOf(c, rules);
      const reaches = teamScope(caller);
      const [engagements, all] = c.endedAt
        ? [[], 0]
        : await Promise.all([db.Engagement.where(reaches).where(await engagementScope(reader)).orderBy((e) => e.code.asc()).select("id", "code", "title").all(), count(db.Engagement.where(reaches))]);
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
        /** It makes and edits report themes, and does so now. */
        themes: agentMay(caller, "themes"),
        /** What it does in the asset inventory now, and whose. */
        inventory: agentMay(caller, "inventory") ? (agentMay(caller, "inventory_read") ? ("both" as const) : ("submit" as const)) : agentMay(caller, "inventory_read") ? ("read" as const) : ("" as const),
        inventories: inventories({ rights: rightsOf(c), inventoryOf: c.inventoryOf }),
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
