import { SITE } from "#about";

// What costs money, in euros and without VAT. The numbers are here and nowhere else.
export const PRICES = {
  /** A month for each tester, when we host it. */
  tester: 49,
  /** The fewest testers. */
  least: 3,
  /** A year of help for those who host it themselves. */
  help: 2400,
  /** The smallest plugin made to order, once. */
  plugin: 100,
  /** The smallest report template made to order, once. */
  template: 100,
};
/** Where the servers stand. In the EEA, so the GDPR holds, but not in the EU. */
export const HOSTED_IN = "Norway";
/** For the pages that are only in English. The others have a text for it, because languages put the sign or the word in different places. */
export const euros = (n: number) => `€${n.toLocaleString("en-GB")}`;

/** Opens the mail app of whoever presses it, with the letter begun. */
export const writeTo = (subject: string, body = "") => `mailto:${SITE.mail}?subject=${encodeURIComponent(subject)}${body && `&body=${encodeURIComponent(body.replaceAll("\n", "\r\n"))}`}`;
