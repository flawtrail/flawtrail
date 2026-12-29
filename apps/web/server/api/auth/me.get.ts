import { displayOf, FIRST_ADMIN_EMAIL } from "@flawtrail/core";
import { demoOn, demoResets } from "@flawtrail/db";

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
    db.OrgSettings.first({ id: "org" }),
    db.User.where({ id: user.id }).select("textSize", "density", "contrast").first(),
    user.outside ? null : db.Customer.where(customerScope(user)).select("id").first(),
  ]);
  return {
    user,
    session: sessionLeft(event),
    /** What Flawtrail is in for them. */
    language: await languageOf(event),
    demo: demoOn() ? { resets: demoResets().next } : null,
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
