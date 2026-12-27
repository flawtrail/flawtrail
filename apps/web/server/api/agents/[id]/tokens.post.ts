// Issue an API token for an agent. The secret is shown once, in this
// response; only its hash is stored.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "agents.manage");
  await throttle(event, `token:${actor.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  const b = await readValid(event, newTokenSchema);
  const agent = await prisma.user.findFirst({ where: { id: param(event), kind: "agent" }, select: { id: true, name: true, email: true, isActive: true, owner: { select: ACCOUNT } } });
  if (!agent) notFound("That agent");
  if (isConnectedApp(agent.email)) throw sayError(409, "agent.connectedApp");
  if (!agent.isActive) throw sayError(409, "agent.switchedOff");
  const join = await checkToken(actor, b, agent.id, agent.owner);
  const issued = await prisma.$transaction((tx) => issueToken(tx, actor, agent.id, b, join));
  // tokenIssued calls recordActivity().
  const token = await tokenIssued(event, actor, agent, issued, join);
  setResponseStatus(event, 201);
  return token;
});
