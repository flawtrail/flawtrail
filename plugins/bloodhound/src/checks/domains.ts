import type { Domain } from "../directory.ts";
import { isKrbtgtId } from "../sids.ts";
import { day, pair, plural } from "../text.ts";
import { type Context, DAY } from "./context.ts";

// Settings of the domain as a whole.

/** Bits of pwdProperties. */
const COMPLEX = 1;
const REVERSIBLE = 16;
const YEAR = 365 * DAY;

export function checkDomains({ dir, issues, now }: Context) {
  // krbtgt is always disabled. That says nothing about its key.
  issues.add({
    rule: "krbtgt-old",
    items: dir.of("user").filter((u) => isKrbtgtId(u.id) && now > 0 && !!u.passwordSet && u.passwordSet > 0 && now - u.passwordSet > YEAR),
    domain: (u) => u.domain,
    affected: (u) => u.name,
    columns: ["Account", "Password set", "Age when the data was collected"],
    row: (u) => [u.name, day(u.passwordSet), plural(Math.floor((now - u.passwordSet!) / YEAR), "year")],
    severity: (list) => (list.some((u) => now - u.passwordSet! > 5 * YEAR) ? "medium" : "low"),
    caption: "The password of krbtgt",
  });

  const domains = dir.of("domain");
  issues.add({
    rule: "machine-account-quota",
    items: domains.filter((d) => (d.machineQuota ?? 0) > 0),
    domain: (d) => d.domain,
    affected: (d) => d.name,
    columns: ["Domain", "Computers every user can add"],
    row: (d) => [d.name, String(d.machineQuota)],
    severity: "low",
    caption: "ms-DS-MachineAccountQuota",
  });

  issues.add({
    rule: "password-policy",
    items: domains.flatMap((d) => weakSettings(d).map(([setting, value]) => ({ d, setting, value }))),
    domain: ({ d }) => d.domain,
    affected: ({ d }) => d.name,
    columns: ["Setting", "Value"],
    row: ({ setting, value }) => [setting, value],
    severity: (list) => (list.some(({ d }) => (d.minLength ?? 12) < 8 || d.lockout === 0 || (d.passwordFlags ?? 0) & REVERSIBLE) ? "medium" : "low"),
    caption: "Settings of the default password policy",
  });

  issues.add({
    rule: "trust-sid-filtering",
    // Inside a forest there is nothing to separate. In the other direction it is the other domain's problem.
    items: domains.flatMap((d) => (d.trusts ?? []).filter((t) => t.filtering === false && (t.type === "Forest" || t.type === "External") && (t.direction === "Outbound" || t.direction === "Bidirectional")).map((trust) => ({ d, trust }))),
    domain: ({ d }) => d.domain,
    affected: ({ d, trust }) => pair(trust.name, d.name),
    columns: ["Trusted domain", "Kind", "Direction"],
    row: ({ trust }) => [trust.name, trust.type, trust.direction === "Outbound" ? "one way" : "both ways"],
    severity: "medium",
    caption: "Trusts without SID filtering",
  });
}

/** What is weak about the password policy, or nothing. */
function weakSettings(d: Domain): [setting: string, value: string][] {
  const out: [string, string][] = [];
  if (d.minLength !== undefined && d.minLength < 12) out.push(["Shortest password", `${d.minLength} characters`]);
  if (d.lockout === 0) out.push(["Lockout after wrong passwords", "never"]);
  if (d.passwordFlags !== undefined && d.passwordFlags & REVERSIBLE) out.push(["Passwords that can be read back", "stored for everyone"]);
  // By themselves these two are fine: a policy that asks for long passwords is better without rules for characters.
  if (out.length && d.passwordFlags !== undefined && !(d.passwordFlags & COMPLEX)) out.push(["Rules for characters", "none"]);
  if (out.length && d.history !== undefined && d.history < 5) out.push(["Old passwords that can't be used again", String(d.history)]);
  return out;
}
