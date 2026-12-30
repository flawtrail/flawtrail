import type { InternalApi } from "nitropack/types";
import type { InjectionKey } from "vue";
import { canonical, type AssetFieldType, type Policy, type PolicyPart, type TypePolicy } from "@flawtrail/core/inventory";

// Settings, Asset inventory. The page (pages/settings/inventory.vue) has one draft of the settings for everybody, or for one
// customer, and every tab changes its own parts of it. A part that says the same as for everybody is the usual one, so
// nobody has to say that they want something of their own before they change it.

export type InventorySettingsData = InternalApi["/api/inventory/settings"]["get"];
type PartValue<P extends PolicyPart> = P extends `types.${string}` ? TypePolicy : P extends keyof Policy ? Policy[P] : never;
type Parts = { [P in PolicyPart]: PartValue<P> };

export interface InventorySettings {
  data: Ref<InventorySettingsData>;
  draft: Ref<Parts>;
  /** The customer they are for. Null: for everybody. */
  customer: ComputedRef<{ id: string; name: string } | null>;
  /** What roles will allow in the inventory once it is saved, by role. Only those that somebody changed. */
  roles: Ref<Record<string, string[]>>;
  /** Where the settings of this customer, or those for everybody, are. */
  link: (customer: string | null) => string;
}
const KEY: InjectionKey<InventorySettings> = Symbol();
export const provideInventorySettings = (settings: InventorySettings) => provide(KEY, settings);
export function useInventorySettings() {
  const found = inject(KEY);
  // For whoever writes a page. It stays English.
  if (!found) throw new Error("This belongs on the page of the inventory's settings.");
  return found;
}
/** One part of the draft, to change in place. */
export const usePolicyPart = <P extends PolicyPart>(part: MaybeRefOrGetter<P>): ComputedRef<PartValue<P>> => {
  const { draft } = useInventorySettings();
  return computed(() => draft.value[toValue(part)] as PartValue<P>);
};
/** A copy that can be changed without what was loaded changing with it. */
export const partsOf = (policy: InventorySettingsData["policy"]): Parts => JSON.parse(JSON.stringify(policy)) as Parts;
export const sameSetting = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
/** In a list of customers where an empty one means all of them: none of them. No customer has this id. */
export const NOBODY = "";
/** What is still missing before findings, or engagements, can give anything. */
export function givesProblem(from: "findings" | "engagements", g: Policy["findings"]): { at: "whose" | "types" | "states" | "fields"; say: string } | null {
  if (g.mode === "off") return null;
  if (g.customers.includes(NOBODY)) return { at: "whose", say: $t("inventory.settings.gives.noCustomer") };
  if (!g.types.length) return { at: "types", say: $t("inventory.settings.gives.noType") };
  if (from === "findings" && !g.states.length) return { at: "states", say: $t("inventory.settings.gives.noState") };
  return g.fields.length ? null : { at: "fields", say: $t("inventory.settings.gives.noField") };
}
/** A part of the settings, as a list or a sentence calls it. */
export const partName = (part: PolicyPart): string => (part.startsWith("types.") ? $t(`inventory.settings.types.name.${part.slice(6) as "ip"}`) : $t(`inventory.settings.part.${part as "history"}`));
/** What a source says about an asset besides its fields. */
export const sourceFieldName = (key: string): string => (key === "asnName" ? $t("inventory.settings.asnName") : key === "software" ? $t("inventory.ports.software") : factName(key));

// ── Fields ──

export type AssetFieldRow = InternalApi["/api/inventory/settings/fields"]["get"]["items"][number];
const FIELD_ICONS: Record<AssetFieldType, string> = {
  text: "type", longtext: "align-left", number: "hash", date: "calendar", timestamp: "calendar-clock", boolean: "toggle-left", url: "link", select: "list", multiselect: "list-checks", person: "user-round", group: "users-round", system: "server", asset: "network", ip: "map-pin", cidr: "waypoints", domain: "globe",
};
export const fieldTypeIcon = (t: AssetFieldType): string => FIELD_ICONS[t];
export const fieldTypeName = (t: AssetFieldType): string => $t(`inventory.settings.fields.types.${t}`);
