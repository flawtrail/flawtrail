// Throw a draft away. Nobody else ever saw it, so nothing about it is kept.
export default defineEventHandler(async (event) => {
  const { ask, sides } = await requireAsk(event, param(event));
  if (!sides.mine) notFound("That request");
  const count = await db.TestRequest.where({ id: ask.id, state: "draft" }).deleteAndCount();
  if (!count) throw createError({ statusCode: 409, statusMessage: "This request is already sent. Withdraw it instead." });
  return { ok: true };
});
