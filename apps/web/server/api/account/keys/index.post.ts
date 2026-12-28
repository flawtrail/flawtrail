// Make an API key of my own. The secret is shown once, in this answer; only its
// hash is stored.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await throttle(event, `token:${me.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  const { password, ...b } = await readValid(event, newOwnKeySchema);
  await checkOwnKey(me, b);
  await confirmUnlessRecent(event, me, password);
  const issued = await prisma.$transaction((tx) => issueToken(tx, me, me.id, b));
  // tokenIssued calls recordActivity().
  const key = await tokenIssued(event, me, null, issued);
  setResponseStatus(event, 201);
  return key;
});
