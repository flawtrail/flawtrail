import { isWho, sameValue, winner, type AssetField, type Said, type Who } from "@flawtrail/core/inventory";
import type { Row } from "../client";
import type { Source } from "./policy";

// What counts for an asset, worked out from what every source says about it. Nothing else writes these columns, so it
// can always be worked out again: after a delivery, a decision, a merge or its undoing.

/** The facts that have a column on the asset. The others are in `fields`, and people and groups in InventoryContact. */
const TEXT_COLUMNS = ["name", "hostname", "environment", "provider", "region", "asnName", "country", "os"] as const;
export const COLUMN_FACTS: readonly string[] = [...TEXT_COLUMNS, "system", "asn"];

export type Fact = Said & { field: string };
export interface Winner {
  source: string;
  at: string;
  manual?: true;
}
export interface Settled {
  name: string;
  hostname: string;
  environment: string;
  provider: string;
  region: string;
  asnName: string;
  country: string;
  os: string;
  systemId: string | null;
  asn: number | null;
  tags: string[];
  names: string;
  fields: Record<string, unknown>;
  winners: Record<string, Winner>;
}
export interface ValueChange {
  what: string;
  before: unknown;
  after: unknown;
  sourceId: string | null;
  observedAt: Date;
}

export function grouped<T>(list: Iterable<T>, key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of list) {
    const k = key(item);
    const there = out.get(k);
    if (there) there.push(item);
    else out.set(k, [item]);
  }
  return out;
}

/** Which source a field belongs to. */
export const leading = (sources: Iterable<Source>) => {
  const fields = new Map([...sources].map((s) => [s.id, new Set(s.may.leads)]));
  return (field: string) => (sourceId: string) => fields.get(sourceId)?.has(field) ?? false;
};

const unique = (list: string[]) => [...new Set(list)];
const NAMES_MAX = 4000;
/** What a search finds it by. */
const searchText = (names: string[]) => unique(names.map((n) => n.toLowerCase()).filter(Boolean)).join(" ").slice(0, NAMES_MAX);

export function settle(asset: Pick<Row<"InventoryAsset">, "key" | "name" | "winners" | "tags">, facts: readonly Fact[], leads: ReturnType<typeof leading>, defs: ReadonlyMap<string, AssetField>): { is: Settled; contacts: Map<string, { value: Who[]; sourceId: string | null }> } {
  const by = grouped(facts, (f) => f.field);
  // Merging and archiving leave their marks there too.
  const winners: Record<string, Winner> = Object.fromEntries(Object.entries((asset.winners ?? {}) as object as Record<string, Winner>).filter(([k]) => k.startsWith("@")));
  const wins = (field: string) => {
    const w = winner(by.get(field) ?? [], leads(field));
    if (w) winners[field] = { source: w.sourceId, at: w.observedAt.toISOString(), ...(w.held && { manual: true }) };
    return w;
  };
  const texts = Object.fromEntries(TEXT_COLUMNS.map((f) => [f, String(wins(f)?.value ?? "")])) as Record<(typeof TEXT_COLUMNS)[number], string>;
  const asn = wins("asn")?.value;
  const system = wins("system")?.value;
  const lists = (field: string) => (by.get(field) ?? []).flatMap((f) => (Array.isArray(f.value) ? (f.value as string[]) : []));
  // Every source adds its tags. A person can also take away what a source goes on sending.
  const off = new Set(lists("tagsOff").map((t) => t.toLowerCase()));
  const said = unique(lists("tags").filter((t) => !off.has(t.toLowerCase()))).sort();
  // PCI and pci are one tag. The way it is written on the asset stays for as long as somebody writes it so.
  const tags = new Map([...said.toReversed(), ...asset.tags.filter((t) => said.includes(t))].map((t) => [t.toLowerCase(), t] as const));

  const fields: Record<string, unknown> = {};
  const contacts = new Map<string, { value: Who[]; sourceId: string | null }>();
  for (const field of by.keys()) {
    if (COLUMN_FACTS.includes(field) || ["tags", "tagsOff", "names"].includes(field)) continue;
    const w = wins(field);
    if (isWho(defs.get(field)?.type ?? "")) contacts.set(field, { value: (w?.value as Who[] | null) ?? [], sourceId: w?.sourceId ?? null });
    else if (w && !sameValue(w.value, null)) fields[field] = w.value;
  }
  return {
    is: {
      ...texts,
      name: texts.name || asset.name,
      systemId: typeof system === "string" ? system : null,
      asn: typeof asn === "number" ? asn : null,
      tags: [...tags.values()].sort((a, b) => a.localeCompare(b)),
      names: searchText([asset.key, texts.name || asset.name, texts.hostname, ...lists("names")]),
      fields,
      winners,
    },
    contacts,
  };
}

const COMPARED = ["name", "hostname", "environment", "provider", "region", "asnName", "country", "os", "asn"] as const;
/** What a person would call a change. That another source says the same now isn't one. */
export function valueChanges(before: Pick<Settled, (typeof COMPARED)[number] | "systemId" | "tags" | "fields">, is: Settled): ValueChange[] {
  const out: ValueChange[] = [];
  const add = (what: string, a: unknown, b: unknown) => {
    if (sameValue(a, b)) return;
    const w = is.winners[what];
    out.push({ what, before: a ?? null, after: b ?? null, sourceId: w?.source ?? null, observedAt: w ? new Date(w.at) : new Date() });
  };
  for (const c of COMPARED) add(c, before[c], is[c]);
  add("system", before.systemId, is.systemId);
  add("tags", before.tags, is.tags);
  for (const key of unique([...Object.keys(before.fields), ...Object.keys(is.fields)])) add(key, before.fields[key], is.fields[key]);
  return out;
}
