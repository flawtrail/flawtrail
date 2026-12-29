import { createHash, randomBytes } from "node:crypto";
import type { H3Event } from "h3";
import { demoOn, always, and, type CollectionRowOf, everything, there } from "@flawtrail/db";
import { ACCOUNT, ACCOUNT_COLUMNS, accountOf, type SessionUser } from "./auth";

// Server-side sessions. The sealed nuxt-auth-utils cookie carries a random
// secret (in `secure`, never sent to the browser); its sha256 keys a
// UserSession row, which is the source of truth: every request resolves it,
// so sessions can be revoked, idle and absolute timeouts are enforced here,
// and the user's role and permissions are always read fresh.

const TOUCH_MS = 60_000;

/** How a session began, when the password was followed by a code. By itself the password is "password". */
export const WITH_CODE = "password+code";

/** Long enough to find the phone, or an app to install. */
const UNFINISHED_MS = { code: 10 * 60_000, setup: 30 * 60_000 };

/** Somebody who gave the right password but isn't signed in yet. */
export interface UnfinishedSignIn {
  id: string;
  email: string;
  method: string;
  /** Next: a code from their second step, a password of their own, or setting up a second step. */
  waitsFor: "code" | "password" | "setup";
}
type Ctx = { __skUser?: Promise<SessionUser | null>; __skSession?: { id: string; method: string; lastSeenAt: Date; expiresAt: Date } | null; __skUnfinished?: UnfinishedSignIn; __skLanguage?: string | null };

export function hashSecret(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

function limits(event?: H3Event) {
  const cfg = useRuntimeConfig(event);
  return { maxAgeSec: Number(cfg.session?.maxAge) || 43_200, idleMs: (Number(cfg.sessionIdleTimeout) || 14_400) * 1000 };
}

/** Give this browser a session of its own, with a new secret. With `waitsFor` it isn't signed in yet: see unfinishedSignIn. */
export async function startUserSession(event: H3Event, userId: string, method: string, waitsFor: "" | "code" | "setup" = ""): Promise<void> {
  const { maxAgeSec } = limits(event);
  const secret = randomBytes(32).toString("base64url");
  const now = new Date();
  const user = there(await db.User.where({ id: userId }).select("id", "email", "name").updateFirst(waitsFor ? {} : { lastLoginAt: now }));
  await db.UserSession.create({
    tokenHash: hashSecret(secret),
    userId,
    method,
    waitsFor,
    authenticatedAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + (waitsFor ? UNFINISHED_MS[waitsFor] : maxAgeSec * 1000)),
    ip: keptIp(event),
    userAgent: demoOn() ? null : userAgent(event),
  });
  db.UserSession.where((u) => and(u.userId.eq(userId), u.expiresAt.lt(now))).deleteAndCount().catch(() => {});
  await replaceUserSession(event, { user: { id: user.id, ...(!waitsFor && { email: user.email, name: user.name }) }, loggedInAt: now.getTime(), secure: { sid: secret } });
  (event.context as Ctx).__skUser = undefined;
  (event.context as Ctx).__skUnfinished = undefined;
}

/**
 * What is left before a session counts as signed in, in the order it is asked
 * for: the code comes before anything that changes the account.
 */
export function leftToDo(session: { method: string; waitsFor: string }, user: { passwordOnce: boolean; totpSince: Date | null }): "" | UnfinishedSignIn["waitsFor"] {
  // Whatever was true when the session began: a password alone is half a
  // sign-in for someone with a second step.
  if (session.waitsFor === "code" || (user.totpSince && session.method === "password")) return "code";
  // A one-time password proves who they are, and nothing more.
  if (user.passwordOnce && session.method.startsWith("password")) return "password";
  return session.waitsFor ? "setup" : "";
}

function secretOf(session: Record<string, unknown>): string | null {
  const sid = (session.secure as { sid?: unknown } | undefined)?.sid;
  return typeof sid === "string" && sid ? sid : null;
}

const SESSION = db.UserSession.fragment((s) =>
  s.select("id", "method", "waitsFor", "expiresAt", "lastSeenAt").include("user", (u) => always(u.with(ACCOUNT).select(...ACCOUNT_COLUMNS, "passwordOnce", "totpSince", "locale"))),
);
type SessionRow = CollectionRowOf<ReturnType<typeof SESSION>>;

// Whoever came into a demo without a password is out when it no longer is one.
const counts = (row: SessionRow, idleMs: number, now: number) => (row.method !== "demo" || demoOn()) && row.user.isActive && row.user.kind === "human" && row.expiresAt.getTime() > now && now - row.lastSeenAt.getTime() <= idleMs;

/** Notes that they did something, once a minute at most, and gives back when that last was. */
function touch(row: SessionRow, now: number): Date {
  if (now - row.lastSeenAt.getTime() <= TOUCH_MS) return row.lastSeenAt;
  const lastSeenAt = new Date(now);
  db.UserSession.where({ id: row.id }).updateAndCount({ lastSeenAt }).catch(() => {});
  return lastSeenAt;
}

/** A page that asks on its own how long the session lasts. That isn't somebody doing something. */
const onlyAsks = (event: H3Event) => event.method === "GET" && event.path.split("?")[0] === "/api/auth/session";

/** For a connection that stays open and can't bring its cookie again: who that is, as long as the session counts. `active`: they did something since the last time. */
export async function userOfSession(sessionId: string, active = false): Promise<SessionUser | null> {
  const row = await db.UserSession.where({ id: sessionId }).with(SESSION).first();
  const now = Date.now();
  if (!row || !counts(row, limits().idleMs, now) || leftToDo(row, row.user)) return null;
  if (active) touch(row, now);
  return accountOf(row.user);
}

async function resolve(event: H3Event): Promise<SessionUser | null> {
  const session = await getUserSession(event).catch(() => null);
  if (!session?.user) return null;
  const secret = secretOf(session as Record<string, unknown>);
  const row = secret ? await db.UserSession.where({ tokenHash: hashSecret(secret) }).with(SESSION).first() : null;
  const now = Date.now();
  if (!row || row.user.id !== (session.user as { id?: string }).id || !counts(row, limits(event).idleMs, now)) {
    if (row) await db.UserSession.where({ id: row.id }).deleteAndCount().catch(() => {});
    await clearUserSession(event).catch(() => {});
    (event.context as Ctx).__skSession = null;
    return null;
  }
  (event.context as Ctx).__skSession = { id: row.id, method: row.method, lastSeenAt: onlyAsks(event) ? row.lastSeenAt : touch(row, now), expiresAt: row.expiresAt };
  const u = row.user;
  (event.context as Ctx).__skLanguage = u.locale;
  const waitsFor = leftToDo(row, u);
  if (waitsFor) {
    // To the rest of the server they aren't signed in.
    (event.context as Ctx).__skUnfinished = { id: u.id, email: u.email, method: row.method, waitsFor };
    return null;
  }
  return accountOf(u);
}

/** The signed-in user for this request (memoised), or null. */
export function resolveSessionUser(event: H3Event): Promise<SessionUser | null> {
  const c = event.context as Ctx;
  c.__skUser ??= resolve(event);
  return c.__skUser;
}

/** Who is halfway through signing in, and what they have to do next, or null. Only the routes that finish a sign-in ask. */
export async function unfinishedSignIn(event: H3Event): Promise<UnfinishedSignIn | null> {
  await resolveSessionUser(event);
  return (event.context as Ctx).__skUnfinished ?? null;
}

/** The language somebody chose for themselves, also when they are only halfway through signing in. Undefined: nobody is here. */
export async function chosenLanguage(event: H3Event): Promise<string | null | undefined> {
  await resolveSessionUser(event);
  return (event.context as Ctx).__skLanguage;
}

export function currentSessionId(event: H3Event): string | null {
  return (event.context as Ctx).__skSession?.id ?? null;
}

/** How this session began: password | password+code | passkey | sso:<provider> */
export function currentSignInMethod(event: H3Event): string | null {
  return (event.context as Ctx).__skSession?.method ?? null;
}

/** How long this session still lasts, in milliseconds: when nothing is done, and at most. */
export function sessionLeft(event: H3Event): { idle: number; all: number } | null {
  const session = (event.context as Ctx).__skSession;
  const now = Date.now();
  return session ? { idle: limits(event).idleMs - (now - session.lastSeenAt.getTime()), all: session.expiresAt.getTime() - now } : null;
}

/** Notes at once that they are there, also when that was less than a minute ago. */
export async function staySignedIn(event: H3Event): Promise<void> {
  const session = (event.context as Ctx).__skSession;
  if (!session) return;
  session.lastSeenAt = new Date();
  await db.UserSession.where({ id: session.id }).updateAndCount({ lastSeenAt: session.lastSeenAt });
}

export async function endUserSession(event: H3Event): Promise<void> {
  const session = await getUserSession(event).catch(() => null);
  const secret = session ? secretOf(session as Record<string, unknown>) : null;
  const row = secret ? await db.UserSession.where({ tokenHash: hashSecret(secret) }).select("id", "userId").first() : null;
  if (row) {
    await db.UserSession.where({ id: row.id }).deleteAndCount();
    // Other tabs of this browser may have a text open.
    await collabRooms.recheck(row.userId);
  }
  await clearUserSession(event);
}

export async function revokeUserSessions(userId: string, exceptId?: string | null): Promise<number> {
  const ended = await db.UserSession.where((s) => and(s.userId.eq(userId), exceptId ? s.id.neq(exceptId) : everything())).deleteAndCount();
  collabRooms.disconnect(userId);
  return ended;
}
