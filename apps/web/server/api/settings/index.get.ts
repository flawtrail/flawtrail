import { DEFAULT_SLA_DAYS, readAskQuestions } from "@flawtrail/core";
import { parseSla } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const o = await orgSettings();
  return {
    orgName: o.orgName,
    ...appearanceSettings(o),
    defaultLanguage: o.defaultLanguage,
    appLanguage: o.appLanguage,
    passwordLogin: o.passwordLogin,
    /** Days to fix a released finding, per severity (null: no deadline). */
    slaDays: parseSla(o.slaDays),
    defaultSlaDays: DEFAULT_SLA_DAYS,
    /** The longest a risk acceptance may run before it has to be renewed. */
    riskAcceptanceMaxDays: o.riskAcceptanceMaxDays,
    /** Which words in a text say that something is still to be written, with commas between. */
    todoWords: o.todoWords,
    /** People can add when they are away. */
    timeAway: o.timeAway,
    /** Whoever delivers a report can make a letter about it for the customer. */
    customerLetter: o.customerLetter,
    /** Whether the PDFs of reports have a password: never, choose (each engagement) or always. */
    pdfPasswords: o.pdfPasswords,
    /** Who can still get a report without one, as Word. */
    wordRoles: (await prisma.role.findMany({ where: { permissions: { has: "reports.word" } }, orderBy: { name: "asc" }, select: { name: true } })).map((r) => r.name),
    /** Whoever delivers a report can share it by link, for this many days at most. */
    reportLinks: o.reportLinks,
    reportLinkDays: o.reportLinkDays,
    /** Who can ask for a test, what they are asked, and how often systems are tested. */
    askOwners: o.askOwners,
    askCustomers: o.askCustomers,
    askQuestions: readAskQuestions(o.askQuestions),
    retestMonths: o.retestMonths,
    retestRemindWeeks: o.retestRemindWeeks,
  };
});
