import { ACCOUNTS } from "./texts/accounts.ts";
import { CERTIFICATES } from "./texts/certificates.ts";
import { COMPUTERS } from "./texts/computers.ts";
import { DOMAINS } from "./texts/domains.ts";
import { RIGHTS_TEXTS } from "./texts/rights.ts";

// What each finding says, by its rule. The texts are for the people who have
// to fix it, so they don't assume that anyone knows BloodHound. Nothing in
// them is counted: a later import adds to the list of affected objects, and
// the text stays as it was. The names of the rules are what a finding is
// recognised by. Changing one makes copies of everything already imported.
//
// They are Markdown. {domain} becomes the name of the domain.

export interface Text {
  title: string;
  description: string;
  impact: string;
  recommendation: string;
  references: readonly string[];
  cwe?: number;
}

const ALL = { ...ACCOUNTS, ...COMPUTERS, ...DOMAINS, ...RIGHTS_TEXTS, ...CERTIFICATES };
export type Rule = keyof typeof ALL;
export const TEXTS: Record<Rule, Text> = ALL;
