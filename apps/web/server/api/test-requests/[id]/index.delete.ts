// Throw a draft away. Nobody else ever saw it, so nothing about it is kept.
export default defineEventHandler(async (event) => {
  const { ask, sides } = await requireAsk(event, param(event));
  if (!sides.mine) notFound("That request");
  const { count } = await prisma.testRequest.deleteMany({ where: { id: ask.id, state: "draft" } });
  if (!count) throw createError({ statusCode: 409, statusMessage: "The security team has it already. Withdraw it instead." });
  return { ok: true };
});
