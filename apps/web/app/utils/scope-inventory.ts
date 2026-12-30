import { BY_HAND, ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, type AssetFieldType, type Exposure } from "@flawtrail/core/inventory";
import { targetKey } from "@flawtrail/plugin-kit/scope";

// What an engagement has from the inventory about the targets in its scope, as its page shows it.

export interface ScopeSaid { field: string; label: string; value: unknown; text: string }
export interface ScopeKept extends ScopeSaid {
  who: { id: string; name: string; kind: string }[] | null;
  taken: { value: unknown; text: string; asset: string; assetId: string | null; revision: number; source: string; observedAt: string; by: string; at: string } | null;
  written: { by: string; at: string } | null;
  /** The inventory says something else now, and nobody has said yes or no to that. */
  news: { value: unknown; text: string; stamp: string; source: string; observedAt: string } | null;
  gone: boolean;
}
export interface ScopeInventory {
  sees: boolean;
  may: { enrich: boolean; give: boolean };
  write: { key: string; label: string; type: AssetFieldType; options: string[]; unit: string; help: string; multiple: boolean; required: boolean }[];
  targets: { target: string; fields: ScopeKept[] }[];
  news: number;
}

/** The same target, however often the scope is saved (targetOf in packages/db/src/inventory/enrich.ts). */
export const scopeTarget = (t: { kind: string; value: string }): string => `${t.kind} ${targetKey(t.value)}`.slice(0, 600);

/** In this order, and then the fields that an administrator added. */
export const SCOPE_FIELDS: readonly string[] = ["system", OWNER_FIELD, TEAM_FIELD, ENVIRONMENT_FIELD, "exposure", "tags", "hostname", "services", "os", "provider"];
const OURS = ["exposure", "services", "system", "tags", "hostname", "os", "provider"] as const;
/** What a field is called here. Those that an administrator can name have a name of their own. */
export const scopeFieldName = (field: string, label = ""): string => {
  if (label) return label;
  const ours = OURS.find((f) => f === field);
  return ours === "services" ? $t("inventory.scope.services") : ours === "exposure" ? $t("inventory.scope.exposure") : ours ? $t(`inventory.facts.${ours}`) : field;
};
/** Where it comes from. */
export const scopeSource = (name: string): string => (name === BY_HAND ? $t("inventory.source.manual") : name);
/** A value in one line. */
export const scopeText = (s: Pick<ScopeSaid, "field" | "value" | "text">): string =>
  s.field === "exposure" ? exposureLabel(s.value as Exposure) : typeof s.value === "boolean" || /^\d{4}-\d\d-\d\d(?:T|$)/.test(String(s.value)) ? fieldText(s.value) : s.text;
