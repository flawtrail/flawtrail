export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const job = await db.Job.first({ id: param(event) });
  // What comes of these is the file itself, which has its own address (themes/[id]/file).
  if (!job || job.type.startsWith("theme-") || (job.createdById !== user.id && !can(user, "users.manage"))) notFound("That job");
  return { id: job.id, status: job.status, result: job.result, error: job.error, attempts: job.attempts };
});
