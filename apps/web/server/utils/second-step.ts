import { createHash } from "node:crypto";
import type { H3Event } from "h3";
import { type Prisma, randomGroups } from "@flawtrail/db";

// The second step of signing in with a password: a code from an authenticator
// app (totp.ts), or a recovery code when the phone is gone. Passkeys and
// single sign-on are strong by themselves and never ask for one.

const RECOVERY_CODES = 10;

/** What someone who gave the right password still has to do. */
export async function secondStepFor(user: { totpSince: Date | null }): Promise<"" | "code" | "setup"> {
  if (user.totpSince) return "code";
  return (await orgSettings()).twoFactorRequired ? "setup" : "";
}

/**
 * Start setting it up, with a new secret every time: one that was shown before
 * may have been seen by whoever else knows the password. Nothing changes about
 * signing in until turnOnSecondStep.
 */
export async function startSecondStep(event: H3Event, user: { id: string; email: string }) {
  await throttleKey(`second-step-start:${user.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const secret = newTotpSecret();
  const { count } = await prisma.user.updateMany({ where: { id: user.id, totpSince: null }, data: { totpSecret: encryptSecret(secret), totpStep: null } });
  if (!count) throw alreadyOn();
  const app = (await orgSettings()).appTitle || useRuntimeConfig(event).public.appName;
  return { secret, address: totpAddress(secret, app, user.email) };
}

const alreadyOn = () => createError({ statusCode: 409, statusMessage: "Your second step is on already." });

/**
 * Turn it on once a code shows that the app has the secret. Ends every other
 * session, and hands out the recovery codes: the only time anyone sees them.
 */
export async function turnOnSecondStep(event: H3Event, userId: string, code: string): Promise<{ recoveryCodes: string[]; signedOut: number }> {
  await throttleKey(`second-step-turn-on:${userId}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const { totpSecret, totpSince } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecret: true, totpSince: true } });
  if (totpSince) throw alreadyOn();
  if (!totpSecret) throw createError({ statusCode: 409, statusMessage: "Start again to get a new QR code." });
  const step = matchingStep(decryptSecret(totpSecret), code);
  if (step === null) throw createError({ statusCode: 400, statusMessage: "That code isn't right. Check that the clock on your phone is, and try the next code." });
  const session = currentSessionId(event);
  const recoveryCodes = await prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({ where: { id: userId, totpSince: null, totpSecret }, data: { totpSince: new Date(), totpStep: step } });
    if (!count) throw createError({ statusCode: 409, statusMessage: "This was just set up somewhere else. Start again." });
    // This session has given a code now.
    if (session) await tx.userSession.updateMany({ where: { id: session, method: "password" }, data: { method: WITH_CODE } });
    return replaceRecoveryCodes(tx, userId);
  });
  return { recoveryCodes, signedOut: await revokeUserSessions(userId, session) };
}

/** Turn it off for someone, with the recovery codes. False when it wasn't on. */
export async function turnOffSecondStep(userId: string): Promise<boolean> {
  const [{ count }] = await prisma.$transaction([
    prisma.user.updateMany({ where: { id: userId, totpSince: { not: null } }, data: { totpSecret: "", totpSince: null, totpStep: null } }),
    prisma.recoveryCode.deleteMany({ where: { userId } }),
  ]);
  for (const kind of ["code", "recovery_code"] as const) for (const key of guessKeys(userId, kind)) await resetThrottle(key);
  return count > 0;
}

// ── Recovery codes ──

// 79 random bits, so a plain hash keeps them safe if the database leaks.
const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");

/** New recovery codes in place of the ones there are. */
export async function replaceRecoveryCodes(tx: Prisma.TransactionClient, userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODES }, () => randomGroups(4, 4));
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashCode(c.replaceAll("-", "")) })) });
  return codes;
}

export const recoveryCodesLeft = (userId: string) => prisma.recoveryCode.count({ where: { userId, usedAt: null } });

// ── Signing in ──

export type SecondStepProof = { kind: "code" | "recovery_code"; value: string };

/** What someone typed, however they spaced it, or null when it can't be either. */
export function readProof(typed: string): SecondStepProof | null {
  const value = typed.toLowerCase().replace(/[\s-]/g, "");
  if (/^[0-9]{6}$/.test(value)) return { kind: "code", value };
  return /^[a-z0-9]{16}$/.test(value) ? { kind: "recovery_code", value } : null;
}

const guessKeys = (userId: string, kind: SecondStepProof["kind"]) => [`second-step:${kind}:${userId}`, `second-step-day:${kind}:${userId}`] as const;

/**
 * Whether this proves it's them. Each code works once: the database decides
 * between two requests at the same moment.
 *
 * Six digits can be guessed by whoever has the password, so guesses count per
 * person. Giving the password again doesn't start the count over, and a right
 * code only the short one. Recovery codes count by themselves: someone else's
 * guessing doesn't lock their owner out.
 */
export async function proveSecondStep(userId: string, { kind, value }: SecondStepProof): Promise<boolean> {
  const [now, today] = guessKeys(userId, kind);
  await throttleKey(now, { limit: 10, windowMs: 30 * 60_000, lockMs: 30 * 60_000 });
  await throttleKey(today, { limit: 50, windowMs: 24 * 60 * 60_000, lockMs: 24 * 60 * 60_000 });
  const ok = kind === "code" ? await useCode(userId, value) : await useRecoveryCode(userId, value);
  if (ok) await resetThrottle(now);
  return ok;
}

async function useCode(userId: string, code: string): Promise<boolean> {
  const { totpSecret, totpSince } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecret: true, totpSince: true } });
  if (!totpSecret || !totpSince) return false;
  let secret: string;
  try {
    secret = decryptSecret(totpSecret);
  } catch {
    console.error("[second step] A stored secret can't be read: SECRETS_KEY isn't the one it was encrypted with.");
    throw createError({ statusCode: 503, statusMessage: "This server can't check your codes any more. Use a recovery code, or ask an administrator." });
  }
  const step = matchingStep(secret, code);
  if (step === null) return false;
  const { count } = await prisma.user.updateMany({ where: { id: userId, totpSecret, OR: [{ totpStep: null }, { totpStep: { lt: step } }] }, data: { totpStep: step } });
  return count === 1;
}

async function useRecoveryCode(userId: string, code: string): Promise<boolean> {
  const { count } = await prisma.recoveryCode.updateMany({ where: { userId, codeHash: hashCode(code), usedAt: null }, data: { usedAt: new Date() } });
  return count === 1;
}
