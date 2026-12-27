import { DEFAULT_SLA_DAYS } from "@flawtrail/core";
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
    /** People can add when they are away. */
    timeAway: o.timeAway,
    /** Whoever delivers a report can make a letter about it for the customer. */
    customerLetter: o.customerLetter,
  };
});
