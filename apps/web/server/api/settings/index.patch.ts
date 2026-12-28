import { z } from "zod";
import { askQuestionsSchema, languageSchema, PDF_PASSWORD_MODES, REPORT_LINK_DAYS_MAX, slaDaysSchema, todoWords, updateChannelSchema } from "@flawtrail/core";
import { countTodos, forgetAnnounced, forgetTodos, parseSla } from "@flawtrail/db";

const body = z.object({
  orgName: z.string().trim().min(1).max(120).optional(),
  ...appearanceBody,
  defaultLanguage: languageSchema.optional(),
  appLanguage: languageSchema.optional(),
  passwordLogin: z.boolean().optional(),
  passkeyLogin: z.boolean().optional(),
  twoFactorRequired: z.boolean().optional(),
  slaDays: slaDaysSchema.optional(),
  riskAcceptanceMaxDays: z.number().int().min(1).max(1825).optional(),
  todoWords: z.string().max(200).transform((s) => todoWords(s).join(", ")).optional(),
  updateCheck: z.boolean().optional(),
  updateChannel: updateChannelSchema.optional(),
  timeAway: z.boolean().optional(),
  customerLetter: z.boolean().optional(),
  pdfPasswords: z.enum(PDF_PASSWORD_MODES).optional(),
  reportLinks: z.boolean().optional(),
  reportLinkDays: z.number().int().min(1).max(REPORT_LINK_DAYS_MAX).optional(),
  askOwners: z.boolean().optional(),
  askCustomers: z.boolean().optional(),
  askQuestions: askQuestionsSchema.optional(),
  retestMonths: z.number().int().min(1).max(120).nullable().optional(),
  retestRemindWeeks: z.number().int().min(1).max(26).optional(),
  ...cleanUpBody(false),
});

// SLA changes apply to findings released from now on; due dates already set
// stay as they were promised.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "settings.manage");
  const b = await readValid(event, body);
  if (b.passkeyLogin === false && !(await canSignInWithoutPasskey(user.id))) {
    throw createError({ statusCode: 409, statusMessage: "A passkey is your only way to sign in. Set a password or link another sign-in method first." });
  }
  // If codes never matched here, for example because the server's clock is
  // wrong, everyone would be stuck at setting one up. So whoever asks for it
  // has given a code themselves, or gets in without a password.
  if (b.twoFactorRequired && currentSignInMethod(event) === "password") {
    throw createError({ statusCode: 409, statusMessage: "Set up two-factor authentication on your own account first, to make sure it works on this server." });
  }
  await checkPictures(b);
  const before = await orgSettings();
  if (b.defaultLanguage) checkReportLanguage(b.defaultLanguage, before.defaultLanguage);
  if (b.appLanguage) checkAppLanguage(b.appLanguage, before.appLanguage);
  assertCleanUp(b, before);
  const data = { ...b, slaDays: b.slaDays as object | undefined, askQuestions: b.askQuestions as object[] | undefined };
  const o = await prisma.$transaction(async (tx) => {
    const saved = await tx.orgSettings.update({ where: { id: "org" }, data });
    if (b.passwordLogin === false && !(await loadAuthProviders(tx)).some((p) => p.enabled && p.ready)) throw createError({ statusCode: 409, statusMessage: "Set up another way to sign in before turning off passwords." });
    if (b.cleanUpMonths !== undefined || b.cleanUpWhat) await forgetAnnounced(tx);
    if (saved.todoWords !== before.todoWords) await forgetTodos(tx, todoWords(saved.todoWords));
    return saved;
  });
  if (o.todoWords !== before.todoWords) await countTodos(prisma);
  const cleansUp = b.cleanUpMonths !== undefined || !!b.cleanUpWhat;
  await recordActivity(event, {
    actor: user,
    action: "updated_settings",
    entityType: "settings",
    entityId: "org",
    metadata: { changed: Object.keys(b), ...(b.pdfPasswords && { pdfPasswords: { from: before.pdfPasswords, to: b.pdfPasswords } }), ...(cleansUp && { cleanUpBefore: { months: before.cleanUpMonths, what: before.cleanUpWhat }, cleanUpAfter: { months: o.cleanUpMonths, what: o.cleanUpWhat } }), ...(b.slaDays ? { slaBefore: parseSla(before.slaDays), slaAfter: b.slaDays } : {}) },
  });
  return { orgName: o.orgName, ...appearanceSettings(o), defaultLanguage: o.defaultLanguage, appLanguage: o.appLanguage, passwordLogin: o.passwordLogin, passkeyLogin: o.passkeyLogin, twoFactorRequired: o.twoFactorRequired, slaDays: parseSla(o.slaDays), riskAcceptanceMaxDays: o.riskAcceptanceMaxDays, todoWords: o.todoWords, updateCheck: o.updateCheck, updateChannel: o.updateChannel, timeAway: o.timeAway, customerLetter: o.customerLetter, pdfPasswords: o.pdfPasswords, reportLinks: o.reportLinks, reportLinkDays: o.reportLinkDays, cleanUpMonths: o.cleanUpMonths, cleanUpWhat: o.cleanUpWhat };
});
