import type { H3Event } from "h3";
import { verifyPassword } from "@flawtrail/db";
import type { SessionUser } from "./auth";

// An open session isn't enough to add a new way to sign in: whoever took it
// over could keep their access. These checks ask for proof of identity again.

const RECENT_MS = 10 * 60_000;

/** Check a signed-in person's own password. Wrong guesses are limited per person, wherever they come from. */
export async function confirmPassword(userId: string, passwordHash: string, password: string): Promise<void> {
  const key = `password:${userId}`;
  await throttleKey(key, { limit: 6, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  if (!(await verifyPassword(passwordHash, password))) throw sayError(400, "confirm.wrongPassword");
  await resetThrottle(key);
}

async function signedInRecently(event: H3Event): Promise<boolean> {
  const session = await prisma.userSession.findUnique({ where: { id: currentSessionId(event) ?? "" }, select: { authenticatedAt: true } });
  return !!session && Date.now() - session.authenticatedAt.getTime() <= RECENT_MS;
}

/** For people without a password: they must have signed in within the last ten minutes. */
export async function requireRecentSignIn(event: H3Event): Promise<void> {
  if (!(await signedInRecently(event))) {
    throw sayError(403, "confirm.signInFirst");
  }
}

/** Whether they confirm with their password. It doesn't count where password sign-in is turned off: they may not know it any more. */
export async function confirmsWithPassword(user: { passwordHash: string | null }): Promise<boolean> {
  return !!user.passwordHash && (await orgSettings()).passwordLogin;
}

export async function confirmIdentity(event: H3Event, me: SessionUser, password: string): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { passwordHash: true } });
  if (user.passwordHash && (await confirmsWithPassword(user))) await confirmPassword(me.id, user.passwordHash, password);
  else await requireRecentSignIn(event);
}

/** What somebody does before they let an app in: nothing right after signing in, their password later, and without one they sign in again. */
export async function askedFor(event: H3Event, me: SessionUser): Promise<"" | "password" | "sign-in"> {
  if (await signedInRecently(event)) return "";
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { passwordHash: true } });
  return (await confirmsWithPassword(user)) ? "password" : "sign-in";
}

export async function confirmUnlessRecent(event: H3Event, me: SessionUser, password: string): Promise<void> {
  const needs = await askedFor(event, me);
  if (!needs) return;
  // The page may have been open since before the ten minutes were over.
  if (needs === "password" && !password) throw sayError(403, "confirm.password", {}, { needs });
  if (needs === "sign-in") throw sayError(403, "confirm.signIn", {}, { needs });
  await confirmIdentity(event, me, password);
}
