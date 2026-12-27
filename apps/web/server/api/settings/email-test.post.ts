import { composeTestEmail } from "@flawtrail/core";
import { MailError, emailLook, emailProblem, openMail } from "@flawtrail/db";

// Sends one email with the saved settings, only ever to whoever asks.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "settings.manage");
  await throttle(event, `email-test:${user.id}`, { limit: 6, windowMs: 60_000, lockMs: 60_000 });
  const o = await orgSettings();
  const problem = emailProblem(o);
  if (problem) throw createError({ statusCode: 409, statusMessage: problem });
  const look = emailLook(o);
  try {
    const connection = await openMail(o, look.app);
    try {
      await connection.send(user.email, composeTestEmail(look, await languageOf(event)));
    } finally {
      connection.close();
    }
    return { ok: true, to: user.email };
  } catch (e) {
    if (!(e instanceof MailError)) console.error("[email] test failed", e);
    return { ok: false, to: user.email, error: e instanceof MailError ? e.message : "Something went wrong here. The server's log has the details." };
  }
});
