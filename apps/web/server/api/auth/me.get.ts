import { displayOf, FIRST_ADMIN_EMAIL } from "@flawtrail/core";
import { demoOn } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await resolveSessionUser(event);
  if (!user) {
    const pending = await unfinishedSignIn(event);
    if (!pending) return { user: null };
    // The first administrator also says who they are.
    if (pending.waitsFor === "password") return { user: null, newPassword: { email: pending.email, first: pending.email === FIRST_ADMIN_EMAIL } };
    return { user: null, secondStep: pending.waitsFor };
  }
  const [org, display, customer] = await Promise.all([
    prisma.orgSettings.findUnique({ where: { id: "org" } }),
    prisma.user.findUnique({ where: { id: user.id }, select: { textSize: true, density: true, contrast: true } }),
    user.outside ? null : prisma.customer.findFirst({ where: customerScope(user), select: { id: true } }),
  ]);
  return {
    user,
    /** What Flawtrail is in for them. */
    language: await languageOf(event),
    demo: demoOn(),
    org: { name: org?.orgName ?? "Flawtrail", defaultLanguage: org?.defaultLanguage ?? "en" },
    display: displayOf(display),
    timeAway: !!org?.timeAway,
    // Whether they can ask for a test, and whether they decide about those others ask for.
    asking: { may: !!org && mayAsk(user, org), decides: decidesAsks(user) },
    ai: { enabled: !!org?.aiEnabled && aiConfigured(org), notice: org?.aiNotice ?? "", blockedLabels: org?.aiBlockedLabels ?? [] },
    // Whether there are customers this person works for, and what they have to do with them. Nothing for somebody at one.
    customers: user.outside ? null : { any: !!customer, several: !!customer && (user.customers?.length ?? 2) > 1, manage: !demoOn() && mayManageCustomers(user), everyone: !user.customers },
    /** What a report can be written in. */
    reportLanguages: user.outside ? [] : reportLanguages(),
    // What the spelling server can check, for the people who write.
    spelling: { languages: can(user, "findings.write") ? spellingLanguages() : [] },
  };
});
