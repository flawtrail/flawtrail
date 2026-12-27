// Save a draft, send it, or change what was sent. A question from the security
// team can be answered by changing the form, so it is theirs again after that.
export default defineEventHandler(async (event) => {
  const { user, ask, sides } = await requireAsk(event, param(event));
  if (!sides.mine) notFound("That request");
  const { org } = await requireAsker(event);
  const b = await readValid(event, askSchema);
  const draft = ask.state === "draft";
  if (!draft && !b.send) throw createError({ statusCode: 409, statusMessage: "The security team has it already. Send your changes, or withdraw the request." });
  const data = await askData(user, org, b, ask);
  await assertRoomToAsk(user, b.send, ask.id);
  if (draft) {
    const { count } = await prisma.testRequest.updateMany({ where: { id: ask.id, state: "draft" }, data: { ...data, ...(b.send ? { state: "waiting", sentAt: new Date() } : {}) } });
    if (!count) throw createError({ statusCode: 409, statusMessage: "This draft was sent meanwhile. Reload the page to see it." });
  } else await changeAsk(ask.id, () => ({ ...data, state: "waiting", news: ask.news === "asked" && ask.state === "waiting" ? "asked" : "changed", revision: { increment: 1 } }));
  if (b.send) await recordActivity(event, { actor: user, action: draft ? "asked_for_test" : "changed_test_request", ...(await askAudit({ ...ask, ...data })) });
  return { id: ask.id };
});
