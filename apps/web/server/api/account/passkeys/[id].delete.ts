import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await throttleKey(`passkey-edit:${me.id}`, { limit: 60, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const id = param(event);
  // Where passkeys are turned off, removing one changes nothing about signing in.
  const otherWay = !(await orgSettings()).passkeyLogin || (await canSignInWithoutPasskey(me.id));
  const removed = await withPasskeysLocked(me.id, async (tx) => {
    const passkeys = await tx.Passkey.where({ userId: me.id }).select("id", "name").all();
    const passkey = passkeys.find((p) => p.id === id);
    if (!passkey) throw sayError(404, "missing.passkey");
    if (passkeys.length === 1 && !otherWay) throw sayError(409, "passkeys.onlyWay");
    there(await tx.Passkey.where({ id }).deleteFirst());
    return passkey;
  });
  await recordActivity(event, { actor: me.id, action: "removed_passkey", entityType: "passkey", entityId: id, metadata: { name: removed.name } });
  return { ok: true };
});
