import type { H3Event } from "h3";
import { z } from "zod";
import { safePath } from "@flawtrail/core";
import { dummyHash, verifyPassword } from "@flawtrail/db";

const body = z.object({ email: z.string().trim().toLowerCase().email().max(200), password: z.string().min(1).max(500) });

// The sign-in form posts here as JSON once the page has loaded, and as a
// plain form post before that (or without JavaScript).
export default defineEventHandler(async (event) => {
  const fields = await plainForm(event);
  if (!fields) return signIn(event);
  const next = safePath(fields.next);
  try {
    await signIn(event, fields);
    // Whoever still needs a code is sent to that page from there.
    return sendRedirect(event, next, 303);
  } catch (e) {
    return backTo(event, "/login", e, { next, email: String(fields.email ?? "").slice(0, 200) });
  }
});

async function signIn(event: H3Event, fields?: unknown) {
  // Only wrong passwords count: a whole office can share one address.
  const attempts = [await throttle(event, "login", { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 })];
  const input = fields === undefined ? await readValid(event, body) : body.safeParse(fields).data;
  if (!input) throw createError({ statusCode: 400, statusMessage: "Enter your email and password." });
  const { email, password } = input;
  // Few from one place. More in all, so that nobody can keep someone else out
  // by getting their password wrong, unless they do it from many places.
  attempts.push(await throttle(event, `login-account:${email}`, { limit: 8, windowMs: 15 * 60_000, lockMs: 15 * 60_000 }));
  attempts.push(await throttleKey(`login-account:${email}`, { limit: 100, windowMs: 15 * 60_000, lockMs: 15 * 60_000 }));

  const settings = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  if (settings && !settings.passwordLogin) throw createError({ statusCode: 403, statusMessage: "Password sign-in is turned off. Use your organisation's sign-in." });

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await verifyPassword(user?.passwordHash ?? (await dummyHash()), password);
  if (!user || !ok || !user.passwordHash) {
    await recordActivity(event, { actor: user?.id ?? null, action: "sign_in_failed", entityType: "user", entityId: user?.id ?? null, metadata: { method: "password" } });
    throw createError({ statusCode: 401, statusMessage: "That email and password don't match an account." });
  }
  if (!user.isActive) throw createError({ statusCode: 403, statusMessage: "This account is deactivated. Ask an administrator to turn it back on." });

  await Promise.all(attempts.map((takeBack) => takeBack()));
  const waitsFor = await secondStepFor(user);
  await startUserSession(event, user.id, "password", waitsFor);
  // Changed while this was going on: everybody who was in with the old one is out by now, except this one.
  const now = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (now?.passwordHash !== user.passwordHash) {
    await endUserSession(event);
    throw createError({ statusCode: 401, statusMessage: "That email and password don't match an account." });
  }
  // With something left to do they aren't in yet; it is recorded when they are.
  if (!waitsFor) await recordActivity(event, { actor: user.id, action: "signed_in", entityType: "user", entityId: user.id, metadata: { method: "password" } });
  return { ok: true };
}
