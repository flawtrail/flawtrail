import type { EmailKind } from "@flawtrail/core";

/** Which emails I don't want, and whether any are sent at all. */
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const [{ emailEnabled }, u] = await Promise.all([orgSettings(), prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { email: true, emailOff: true } })]);
  return { enabled: emailEnabled, email: u.email, off: u.emailOff as EmailKind[] };
});
