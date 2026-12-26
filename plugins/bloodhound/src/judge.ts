import { checkAccounts } from "./checks/accounts.ts";
import { checkCertificates } from "./checks/certificates.ts";
import { checkComputers } from "./checks/computers.ts";
import type { Context } from "./checks/context.ts";
import { checkDomains } from "./checks/domains.ts";
import { checkRights } from "./checks/rights.ts";
import type { Directory } from "./directory.ts";
import type { Issues } from "./issues.ts";
import { Privilege } from "./privilege.ts";
import { findWays } from "./ways.ts";

// Once every file was read: all checks, and what couldn't be checked.

export function judge(dir: Directory, issues: Issues) {
  sayWhatIsMissing(dir, issues);
  const c: Context = { dir, who: new Privilege(dir), issues, now: dir.collectedAt() };
  checkAccounts(c);
  checkComputers(c);
  checkDomains(c);
  checkRights(c);
  checkCertificates(c);
  // Last, because the steps point at the findings.
  findWays(c);
}

/** What isn't in the files was not checked. That is something else than finding nothing. */
const MISSING: [types: string[], without: string][] = [
  [["users"], "users: nothing was checked about accounts, such as Kerberoasting, passwords in attributes and old passwords."],
  [["groups"], "groups: nobody can tell who is an administrator. Rights of single accounts, DCSync and attack paths weren't checked, and severities may be too low."],
  [["computers"], "computers: nothing was checked about delegation, LAPS, old versions of Windows, SMB signing, sessions and local administrators."],
  [["domains"], "domains: the password policy, trusts, the machine account quota and DCSync weren't checked."],
  [["certtemplates", "enterprisecas"], "certificate templates or certification authorities: ESC1 and the other weaknesses in AD CS weren't checked. That is fine if there is no AD CS."],
  [["gpos", "ous", "containers"], "group policies, units or containers: rights over them weren't all checked."],
];

function sayWhatIsMissing(dir: Directory, issues: Issues) {
  const absent = MISSING.filter(([types]) => types.some((t) => !dir.types.has(t)));
  if (dir.types.size && !dir.size) return issues.warn("There is nothing in these files. Check the account and the domain that the data was collected with.");
  for (const [, without] of absent) issues.warn(`Without ${without}`);

  if (!dir.types.has("computers")) return;
  const computers = dir.of("computer").filter((m) => m.enabled === true);
  if (!computers.length) return;
  const asked: string[] = [];
  if (!computers.some((m) => m.sessions)) asked.push("sessions");
  if (!computers.some((m) => m.admins)) asked.push("local administrators");
  if (!computers.some((m) => m.signing !== undefined)) asked.push("SMB signing");
  if (asked.length) issues.warn(`No computer answered about ${asked.join(", ")}, so that wasn't checked. Collect with -c All, from an account that may ask.`);
}
