export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const job = await prisma.job.findUnique({ where: { id: param(event) } });
  if (!job || (job.createdById !== user.id && !can(user, "users.manage"))) notFound("That job");
  return { id: job.id, status: job.status, result: job.result, error: job.error, attempts: job.attempts };
});
