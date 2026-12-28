import type { SmtpSecurity } from "@flawtrail/core";
import { emailProblem, publicOrigin, always, and, or } from "@flawtrail/db";

// Email settings and how the latest emails went. The password is never sent
// back, only whether one is set.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const o = await orgSettings();
  const rows = await db.Email.where((e) => or(e.status.in(["sent", "sending", "failed"]), and(e.status.eq("queued"), e.error.isNotNull())))
    .orderBy((e) => e.createdAt.desc())
    .limit(300)
    .select("kind", "findingId", "data", "status", "error", "createdAt", "sentAt")
    .include("user", (u) => always(u.select("id", "name")))
    .all();
  // One email is about several things. Five comments on one finding are one of them, as in the email.
  const emails = new Map<string, { person: { id: string; name: string }; status: string; error: string | null; at: string; about: Set<string> }>();
  for (const r of rows) {
    const key = [r.user.id, r.status, r.error, r.sentAt?.getTime()].join(" ");
    const email = emails.get(key) ?? { person: r.user, status: r.status, error: r.error, at: (r.sentAt ?? r.createdAt).toISOString(), about: new Set() };
    emails.set(key, email);
    email.about.add(`${r.kind} ${r.findingId ?? JSON.stringify(r.data)}`);
  }
  const origin = publicOrigin();
  return {
    enabled: o.emailEnabled,
    host: o.smtpHost,
    port: o.smtpPort,
    security: o.smtpSecurity as SmtpSecurity,
    user: o.smtpUser,
    passwordSet: !!o.smtpPassword,
    from: o.emailFrom,
    details: o.emailDetails,
    /** Why it can't be turned on with what is saved now. */
    problem: emailProblem(o),
    /** Links in the emails would only open on this machine. */
    localOnly: !!origin && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(new URL(origin).hostname),
    origin,
    latest: [...emails.values()]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 10)
      .map((e) => ({ ...e, about: e.about.size })),
  };
});
