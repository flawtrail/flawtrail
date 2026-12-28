// Revoke an API key of mine. It stops working at once. revokeKey() calls recordActivity().
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await revokeKey(event, me, { id: param(event), userId: me.id });
  return { ok: true };
});
