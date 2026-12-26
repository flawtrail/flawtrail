import { z } from "zod";

const body = z.object({ password: z.string().max(500).default("") });

// Start setting up a second step for your own password, after confirming it's you.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const { password } = await readValid(event, body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { passwordHash: true } });
  if (!(await confirmsWithPassword(user))) throw createError({ statusCode: 409, statusMessage: "A second step is for signing in with a password, and you don't use one." });
  await confirmIdentity(event, me, password);
  return startSecondStep(event, me);
});
