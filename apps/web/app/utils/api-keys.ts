import { TOKEN_RIGHTS, type TokenRight } from "@flawtrail/core";

// What the dialogs for a new API key have in common: the one for the key of an
// agent, and the one for a key of one's own.

/** What somebody chose for a new key. */
export interface KeyChoice {
  rights: TokenRight[];
  /** All that its owner can write in, also later. Otherwise only `picked`. */
  all: boolean;
  picked: string[];
}

export interface KeyEngagement {
  id: string;
  code: string;
  title: string;
  customer?: string | null;
  /** The agent is on its team already. */
  onTeam?: boolean;
  keptFromAi?: boolean;
}

/** The most that most keys need. Creating engagements, changing what others wrote and report themes are for somebody to turn on. */
const RARE: readonly TokenRight[] = ["engagements", "report", "themes", "inventory", "inventory_read"];
export const usualRights = (may: readonly TokenRight[] = TOKEN_RIGHTS): TokenRight[] => may.filter((r) => !RARE.includes(r));

/** Whether a key is of use when no engagement is selected: it makes them, or works on report themes. */
export const worksWithout = (rights: readonly string[]): boolean => rights.includes("engagements") || rights.includes("themes");

/** Where one works that has no engagement now. */
export const reachWithout = (rights: readonly string[]): string => $t(rights.includes("engagements") ? "settings.keys.reach.own" : rights.includes("themes") ? "settings.keys.reach.themes" : "settings.keys.reach.none");

export const keyExpiry = () => [
  { label: $t("settings.keys.in30"), value: "30" },
  { label: $t("settings.keys.in90"), value: "90" },
  { label: $t("settings.keys.inYear"), value: "365" },
  { label: $t("settings.keys.never"), value: "never" },
];

/** What is sent to make one. */
export const newKeyBody = (name: string, { rights, all, picked }: KeyChoice, expires: string) => ({ name: name.trim(), rights, all, engagementIds: all ? [] : picked, ...(expires !== "never" && { expiresInDays: Number(expires) }) });

/** What a key can do, in a sentence: "read, submit findings and import scans". */
export const rightsInWords = (rights: readonly string[]): string => formatList(["read" as const, ...(rights as TokenRight[])].map((r) => $t(`settings.keys.can.${r}`)));

/** When it ends and when it was used last. */
export function keyFacts(t: { revokedAt?: string | null; expiresAt: string | null; lastUsedAt: string | null; lastUsedIp: string | null }): string {
  const date = t.expiresAt ? formatDate(t.expiresAt, { day: "numeric", month: "short", year: "numeric" }) : "";
  const over = !!t.expiresAt && Date.parse(t.expiresAt) <= Date.now();
  return [
    t.revokedAt ? $t("settings.keys.facts.revoked", { when: timeAgo(t.revokedAt) }) : date ? $t(over ? "settings.keys.facts.expired" : "settings.keys.facts.expires", { date }) : $t("settings.keys.facts.never"),
    t.lastUsedAt ? $t(t.lastUsedIp ? "settings.keys.facts.usedFrom" : "settings.keys.facts.used", { when: timeAgo(t.lastUsedAt), address: t.lastUsedIp ?? "" }) : $t("settings.keys.facts.notUsed"),
  ].join(", ");
}
