import { TOKEN_RIGHTS, type TokenRight } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";

// What the dialogs for a new API key have in common: the one for the key of an
// agent, and the one for a key of one's own.

/** What somebody chose for a new key. */
export interface KeyChoice {
  rights: TokenRight[];
  /** All that its owner can write in, also later. Otherwise only `picked`. */
  all: boolean;
  picked: string[];
  /** Whose asset inventory, for a key that has something to do there: ids of customers, "own", or ALL_INVENTORIES. */
  inventories: string[];
}
export const noChoice = (): KeyChoice => ({ rights: [], all: false, picked: [], inventories: [] });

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

/** What a key can do in the asset inventory. */
export const INVENTORY_RIGHTS = ["inventory", "inventory_read"] as const satisfies readonly TokenRight[];
export const usesInventory = (rights: readonly string[]): boolean => INVENTORY_RIGHTS.some((r) => rights.includes(r));
/** Whether a key is of use when no engagement is selected: it makes them, or works on report themes or in the asset inventory. */
export const worksWithout = (rights: readonly string[]): boolean => rights.includes("engagements") || rights.includes("themes") || usesInventory(rights);

/** Where one works that has no engagement now. */
export const reachWithout = (rights: readonly string[]): string => $t(rights.includes("engagements") ? "settings.keys.reach.own" : rights.includes("themes") ? "settings.keys.reach.themes" : usesInventory(rights) ? "settings.keys.reach.noEngagements" : "settings.keys.reach.none");

export type InventoryChoices = InternalApi["/api/agents/options"]["get"]["inventories"];
/** All that whoever makes the key can open, also later. */
export const ALL_INVENTORIES = "*";
/** Those there are to select from: the organisation's own, and its customers'. */
export const inventoryItems = (c: InventoryChoices | null): { id: string; key: string; name: string }[] => [...(c?.own ? [{ id: "own", key: "", name: $t("inventory.side.own") }] : []), ...(c?.customers ?? [])];
/** Those that are selected and still there. When there is only one, that is it. */
export function pickedInventories({ rights, inventories }: Pick<KeyChoice, "rights" | "inventories">, choices: InventoryChoices | null): string[] {
  if (!usesInventory(rights)) return [];
  const ids = inventoryItems(choices).map((c) => c.id);
  if (ids.length < 2) return ids;
  return inventories.includes(ALL_INVENTORIES) ? [ALL_INVENTORIES] : ids.filter((id) => inventories.includes(id));
}

/** Whose inventories a key opens, as a list of keys says it. */
export interface InventoriesOfKey {
  all: boolean;
  own: boolean;
  customers: string[];
  /** So many more that the reader can't open. */
  beyond: number;
}
export const inventoriesFrom = (of: readonly string[], choices: InventoryChoices | null): InventoriesOfKey => ({ all: of.includes(ALL_INVENTORIES), own: of.includes("own"), customers: (choices?.customers ?? []).filter((c) => of.includes(c.id)).map((c) => c.name), beyond: 0 });
/** "your organisation, Aster AS and Orbit AS" */
export function inventoriesInWords({ all, own, customers, beyond }: InventoriesOfKey): string {
  if (all) return $t("settings.keys.whose.all");
  const names = [...(own ? [$t("settings.keys.whose.own")] : []), ...customers];
  const more = Math.max(0, names.length - 6);
  const listed = [...names.slice(0, names.length - more), ...(more ? [$t("app.common.more", { count: more })] : []), ...(beyond ? [$t("settings.keys.whose.beyond", { count: beyond })] : [])];
  return listed.length ? formatList(listed) : $t("settings.keys.whose.none");
}

export const keyExpiry = () => [
  { label: $t("settings.keys.in30"), value: "30" },
  { label: $t("settings.keys.in90"), value: "90" },
  { label: $t("settings.keys.inYear"), value: "365" },
  { label: $t("settings.keys.never"), value: "never" },
];

/** What is sent to make one. */
export const newKeyBody = (name: string, { rights, all, picked, inventories }: KeyChoice, expires: string) => ({ name: name.trim(), rights, all, engagementIds: all ? [] : picked, inventoryOf: inventories, ...(expires !== "never" && { expiresInDays: Number(expires) }) });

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
