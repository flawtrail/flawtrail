import type { EmailKind } from "@flawtrail/core";
import { there } from "@flawtrail/db";

/** Which emails I don't want, and whether any are sent at all. */
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const [{ emailEnabled }, u] = await Promise.all([orgSettings(), db.User.where({ id: me.id }).select("email", "emailOff").first().then(there)]);
  return { enabled: emailEnabled, email: u.email, off: u.emailOff as EmailKind[] };
});
