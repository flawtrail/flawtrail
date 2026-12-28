// Ask for a test, or keep the form for later. Nobody else sees a draft.
export default defineEventHandler(async (event) => {
  const { user, org } = await requireAsker(event);
  const b = await readValid(event, askSchema);
  const data = await askData(user, org, b);
  await assertRoomToAsk(user, b.send);
  const ask = await db.TestRequest.select("id", "customerId", "systemIds", "newSystems").create({ ...data, askedById: user.id, ...(b.send ? { state: "waiting", sentAt: new Date() } : {}) });
  if (b.send) await recordActivity(event, { actor: user, action: "asked_for_test", ...(await askAudit(ask)) });
  setResponseStatus(event, 201);
  return { id: ask.id };
});
