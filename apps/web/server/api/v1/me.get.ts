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
  };
});
