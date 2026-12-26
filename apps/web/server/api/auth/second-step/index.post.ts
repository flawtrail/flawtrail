import type { H3Event } from "h3";
import { safePath } from "@flawtrail/core";

// The second step of signing in with a password: a code from the app, or a
// recovery code. Like the sign-in form, it also works as a plain form post.
export default defineEventHandler(async (event) => {
  const fields = await plainForm(event);
  if (!fields) return finish(event, ((await readBody<{ code?: unknown }>(event).catch(() => null)) ?? {}).code);
  const next = safePath(fields.next);
  try {
    await finish(event, fields.code);
    return sendRedirect(event, next, 303);
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode === 401) return backTo(event, "/login", e, { next });
    return backTo(event, "/second-step", e, { next, ...(fields.recovery && { recovery: "1" }) });
  }
});

async function finish(event: H3Event, typed: unknown) {
  const who = await unfinishedSignIn(event);
  if (who?.waitsFor !== "code") throw createError({ statusCode: 401, statusMessage: "That took too long. Sign in again." });
  const takeBack = await throttle(event, "second-step", { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const proof = typeof typed === "string" ? readProof(typed.slice(0, 100)) : null;
  if (!proof) throw createError({ statusCode: 400, statusMessage: "Enter the six digits from your app, or a recovery code of 16 letters and digits." });

  if (!(await proveSecondStep(who.id, proof))) {
    await recordActivity(event, { actor: who.id, action: "second_step_failed", entityType: "user", entityId: who.id, metadata: { recoveryCode: proof.kind === "recovery_code" } });
    throw createError({ statusCode: 400, statusMessage: proof.kind === "code" ? "That code isn't right, or it was used already. Try the next one." : "That recovery code isn't right, or it was used already." });
  }
  // Ended meanwhile, by an administrator or a new password? Then the code comes too late.
  const { count } = await prisma.userSession.deleteMany({ where: { id: currentSessionId(event) ?? "" } });
  if (!count) throw createError({ statusCode: 401, statusMessage: "This sign-in was ended. Sign in again." });

  await takeBack();
  await startUserSession(event, who.id, WITH_CODE);
  const left = proof.kind === "recovery_code" ? await recoveryCodesLeft(who.id) : undefined;
  if (left !== undefined) await recordActivity(event, { actor: who.id, action: "used_recovery_code", entityType: "user", entityId: who.id, metadata: { left } });
  await recordActivity(event, { actor: who.id, action: "signed_in", entityType: "user", entityId: who.id, metadata: { method: WITH_CODE } });
  return { ok: true, recoveryCodesLeft: left };
}
