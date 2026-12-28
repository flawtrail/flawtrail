// Who this key belongs to and what it may do.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return {
    id: me.id,
    name: me.name,
    kind: isOwnKey(me) ? "human" : me.kind,
    role: { key: me.roleKey, name: me.roleName },
    permissions: me.permissions,
    // `scope` says the same as `may` in one word: read, or write when it may do more.
    token: { id: me.tokenId, scope: me.rights?.length ? "write" : "read", may: me.rights ?? [], engagementIds: me.onlyIn ?? (isOwnKey(me) && !me.actsFor!.everywhere ? me.actsFor!.engagementIds : null) },
    // Somebody let an app in by signing in: who, what it reaches, and whether it writes in
    // their name and when it ends by itself, if ever.
    connection: me.actsFor?.via === "app" ? { app: me.actsFor.app, person: { id: me.actsFor.id, name: me.actsFor.name }, everywhere: me.actsFor.everywhere, direct: me.actsFor.direct, endsAt: me.actsFor.endsAt } : null,
  };
});
