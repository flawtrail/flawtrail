import type { Payment, Severity } from "./words.ts";

// What HackerOne and Bugcrowd have in common for whoever hands reports in.
// Each has its own words for where a report stands. Here they come down to the
// few that say what to do next.

export const PLATFORMS = { hackerone: "HackerOne", bugcrowd: "Bugcrowd", other: "another place" } as const;
export type PlatformId = keyof typeof PLATFORMS;

/**
 * new: nobody there has decided. asked: they wait for an answer. retest: they
 * want the fix checked. accepted: it is real, and not fixed yet. resolved: they
 * say it is fixed. closed: they won't do anything with it.
 */
export type Stand = "new" | "asked" | "retest" | "accepted" | "resolved" | "closed";
export const isOpen = (stand: Stand): boolean => stand !== "resolved" && stand !== "closed";

/** What they think of it, in their own scale. */
export interface Rating {
  severity: Severity;
  /** "Medium", "P3" */
  word: string;
}

/** The programme an engagement is about. */
export interface Programme {
  platform: PlatformId;
  /** The platform's own name for it. */
  id: string;
  name: string;
  /** Its page. */
  href: string;
}

/** A report as the platform's list has it. */
export interface Listed {
  id: string;
  programme: { id: string; name: string };
  title: string;
  /** Where it stands, in a word or two. */
  word: string;
  stand: Stand;
  rating: Rating | null;
  sent: string;
  href: string;
  /** Another one when anything about the report has changed. */
  stamp: string;
}
export interface Message {
  /** The same for good. */
  key: string;
  at: string;
  /** When it was last changed. */
  changed: string;
  from: string;
  ours: boolean;
  /** Written by a person who may want something, and not by the platform itself. */
  personal: boolean;
  /** Empty for something of ours that the platform doesn't show. */
  text: string;
}
/** One report, with everything the platform tells about it. */
export interface Details extends Listed {
  messages: Message[];
  paid: Payment[];
  closed: string;
  /** Only begun there, and not submitted. */
  draft: boolean;
  text: { description: string; impact: string; /** Whoever rated it. */ severity: Severity | null; cwe: string; cvss: string; affected: string[] };
}

export interface Asset {
  id: string;
  name: string;
  kind: string;
  /** What the programme says about it. */
  note: string;
  /** "P1 $5,000 to $10,000", "No bounty" */
  pays: string;
}
export interface Weakness {
  id: string;
  name: string;
  /** cwe-639, or "". */
  cwe: string;
}
export interface Scope {
  inside: Asset[];
  outside: Asset[];
  /** It has more than Flawtrail reads. */
  more: boolean;
}
export interface Rules extends Scope {
  /** Whether it takes reports now, in the platform's word. */
  state: string;
  text: string;
  /** What isn't worth reporting, and other rules by kind of vulnerability. */
  exceptions: string[];
  news: { title: string; at: string; text: string }[];
}

export interface HandIn {
  programme: Programme;
  title: string;
  text: string;
  impact: string;
  severity: Severity;
  weakness: Weakness | null;
  asset: Asset | null;
}

/** How a message starts that the platform only tells of, without its text. */
const UNTOLD = "Wrote something on Bugcrowd.";
export const untold = (href: string): string => `${UNTOLD} Its API doesn’t hand out the text, so read it there: ${href}`;
export const isUntold = (text: string): boolean => text.startsWith(UNTOLD);

export interface Platform {
  id: Exclude<PlatformId, "other">;
  /** It has a word for everything a report can be, and gives what was written. Nobody here has to add to that. */
  tellsAll?: boolean;
  /** Its list has what was only begun there too, and only the report itself says so. */
  listsDrafts?: boolean;
  /** One page of everything that was submitted with this account. */
  list(page: number): Promise<{ reports: Listed[]; more: boolean }>;
  get(id: string): Promise<Details | null>;
  /** By its handle or the address of its page. */
  programme(name: string): Promise<Programme | null>;
  rules(programme: Programme): Promise<Rules>;
  /** Only what may be tested and what mustn't. Fails when the platform doesn't know the programme any more. */
  scope(programme: Programme): Promise<Scope>;
  /** The kinds of vulnerability a report can be filed under. Empty where only their form has them. */
  weaknesses(programme: Programme): Promise<Weakness[]>;
  /** Only where a program may submit. Elsewhere people do it on the platform's own form. */
  handIn?(report: HandIn): Promise<{ id: string; href: string }>;
}

/** The page with the form for a new report. */
export const formOf = ({ platform, id, href }: Programme): string =>
  platform === "hackerone" ? `https://hackerone.com/${encodeURIComponent(id)}/reports/new` : platform === "bugcrowd" ? `${href}/submissions/new` : href;
/** "Kelpie Pay on HackerOne", or only the name where nobody knows the place. */
export const placed = (p: Programme): string => (p.platform === "other" ? p.name : `${p.name} on ${PLATFORMS[p.platform]}`);
/** The platform with the number of the report: "HackerOne 2900104". A long id is shortened, as Bugcrowd does itself. */
export const nameOfReport = ({ platform, id }: { platform: PlatformId; id: string }): string => {
  const where = platform === "other" ? "Report" : PLATFORMS[platform];
  return id ? `${where} ${id.length > 20 ? id.slice(0, 8) : id}` : where;
};
/** Where people go to write to them. */
export const placeOf = (p: Pick<Programme, "platform">): string => (p.platform === "other" ? "their page" : PLATFORMS[p.platform]);

/** Flawtrail keeps 639, HackerOne cwe-639. */
const cweNumber = (cwe: string): string => /^(?:cwe-)?(\d{1,6})$/i.exec(cwe.trim())?.[1] ?? "";
export const sameCwe = (a: string, b: string): boolean => !!cweNumber(a) && cweNumber(a) === cweNumber(b);
export const cweName = (cwe: string): string => (cweNumber(cwe) ? `CWE-${cweNumber(cwe)}` : cwe);

const host = (address: string) => address.trim().toLowerCase().replace(/^(?:[a-z]+\s+)?(?:[a-z][a-z0-9+.-]*:\/\/)?/, "").replace(/[/?#:].*$/, "");
/** Whether something in a programme's list of assets is about this address: the same host, or one under *.example.com. */
export function covers(asset: string, address: string): boolean {
  const [scope, target] = [host(asset), host(address)];
  if (!scope || !target) return false;
  return scope.startsWith("*.") ? target.endsWith(scope.slice(1)) : scope === target;
}

/** Two titles that only differ in case, spaces and signs belong to the same report. */
export const sameTitle = (title: string): string => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
