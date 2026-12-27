// Who this token belongs to and what it may do.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return {
    id: me.id,
    name: me.name,
    kind: me.kind,
    role: { key: me.roleKey, name: me.roleName },
    permissions: me.permissions,
    token: { id: me.tokenId, scope: me.tokenScope },
    // Somebody let an app in by signing in: who, what it reaches, and whether it writes in
    // their name and when it ends by itself, if ever.
    connection: me.actsFor ? { app: me.actsFor.app, person: { id: me.actsFor.id, name: me.actsFor.name }, everywhere: me.actsFor.everywhere, direct: me.actsFor.direct, endsAt: me.actsFor.endsAt } : null,
  };
});
