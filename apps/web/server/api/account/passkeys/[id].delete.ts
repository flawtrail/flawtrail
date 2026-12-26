export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await throttleKey(`passkey-edit:${me.id}`, { limit: 60, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const id = param(event);
  // Where passkeys are turned off, removing one changes nothing about signing in.
  const otherWay = !(await orgSettings()).passkeyLogin || (await canSignInWithoutPasskey(me.id));
  const removed = await withPasskeysLocked(me.id, async (tx) => {
    const passkeys = await tx.passkey.findMany({ where: { userId: me.id }, select: { id: true, name: true } });
    const passkey = passkeys.find((p) => p.id === id);
    if (!passkey) notFound("That passkey");
    if (passkeys.length === 1 && !otherWay) throw createError({ statusCode: 409, statusMessage: "This is your only way to sign in. Add another passkey before you remove it." });
    await tx.passkey.delete({ where: { id } });
    return passkey;
  });
  await recordActivity(event, { actor: me.id, action: "removed_passkey", entityType: "passkey", entityId: id, metadata: { name: removed.name } });
  return { ok: true };
});
