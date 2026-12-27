import { type About, type Issues, oneLine, pages, plural, type Severity, worst } from "./issues.ts";

// A cloud check fails for many resources at once. Each check becomes one
// finding, with the resources as a list and not as a piece of evidence each.

/** More than Flawtrail lists for a finding. A large account has thousands. */
const MAX_PLACES = 1000;

interface Resource {
  /** An ARN, a path in Azure, or a shorter id. */
  id: string;
  name: string;
  region: string;
  account: string;
}

export function resourcePlace({ id, name, region, account }: Resource): string {
  // These say it all by themselves, the account included.
  if (/^arn:|^\/subscriptions\//i.test(id)) return oneLine(id, 500);
  const what = name && id && name !== id ? `${name} (${id})` : name || id;
  return oneLine([what, region, account && `account ${account}`].filter(Boolean).join(", "), 500);
}

export class Checks {
  readonly #byRule = new Map<string, { about: About; severity: Severity; places: Set<string>; lines: string[] }>();

  /** `line` is what the scanner says about this resource. */
  add(rule: string, severity: Severity, place: string, line: string, about: () => About) {
    let check = this.#byRule.get(rule);
    if (!check) this.#byRule.set(rule, (check = { about: about(), severity, places: new Set(), lines: [] }));
    check.severity = worst(check.severity, severity);
    if (place) check.places.add(place);
    check.lines.push(line);
  }

  into(issues: Issues) {
    for (const [rule, { about, severity, places, lines }] of this.#byRule)
      issues.add(rule, { severity, where: [...places].slice(0, MAX_PLACES), evidence: pages(plural(places.size, "resource"), lines, "\n", 2) }, () => about);
  }
}
