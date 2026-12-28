// Revoke an API key, of an agent or of a person. It stops working at once.
// revokeKey() calls recordActivity().
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "agents.manage");
  await revokeKey(event, actor, { id: param(event) });
  return { ok: true };
});
