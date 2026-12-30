import { EXPOSURES, SEARCH_WORDS, countryName, asksVersion, daysOf, providerName, readPorts, readSearch, readSoftware, writeFilter, type Bounds, type DayFilter, type SearchFilter } from "@flawtrail/core/inventory";
import { SEVERITIES } from "@flawtrail/core";
import type { ListTab } from "./inventory";

// The filters of a list of assets: what they are called, what one chooses in them, and how what somebody writes becomes one.

/** Under its name in the page's address, or "field:rack" for a field of an administrator's own. */
export type FilterKey = SearchFilter | "stale" | `field:${string}`;
export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}
export interface ListFilter {
  key: FilterKey;
  label: string;
  /** What one writes before the colon. */
  word: string;
  /** "counted": the server says which there are. "days": how long. "written": anything. */
  from: "counted" | "fixed" | "days" | "written";
  options?: FilterOption[];
  /** One value at a time, and there is no "is not". */
  single?: true;
  /** "Seen in the last 7 days", without "is". */
  sentence?: true;
  /** What somebody wrote, when that can be a value itself: a range of ports, a part of a name. */
  free?: (text: string) => FilterOption | null;
  /** An example, for whoever hasn't used it before. */
  hint: string;
}
export type OwnField = { key: string; label: string; type: string; filterable: boolean };

const DAYS = [1, 7, 30, 90, 365];
const dayText = (n: number): string => $t("inventory.filter.day", { count: n });
const part = (text: string): FilterOption | null => (text.length > 1 ? { value: plainValue(text), label: text } : null);
/** A part of a name, or versions of it: nginx<1.25.4. */
const versioned = (text: string): FilterOption | null => (!asksVersion(text) ? part(text) : readSoftware(text) ? { value: plainValue(text), label: softwareText(text) } : null);
/** One that begins with ! itself: without this it would mean the others. */
const plainValue = (v: string) => v.replace(/^!/, "%21");

/** All of them for one kind of list, in the order that they are offered in. */
export function listFilters(tab: ListTab, o: { fields: readonly OwnField[]; owner: boolean; environment: boolean; inside: boolean }): ListFilter[] {
  const label = (k: SearchFilter | "stale") => $t(`inventory.filter.names.${k}`);
  const base = (key: SearchFilter, from: ListFilter["from"], hint: string, more: Partial<ListFilter> = {}): ListFilter => ({ key, label: label(key), word: SEARCH_WORDS[key][0], from, hint, ...more });
  const none = (text: string): FilterOption => ({ value: "none", label: text });
  const days = (key: DayFilter | "stale"): ListFilter => ({
    key, label: label(key), word: key === "stale" ? "-seen" : SEARCH_WORDS[key][0], from: "days", single: true, sentence: true, hint: "30d",
    options: DAYS.map((n) => ({ value: String(n), label: dayText(n) })),
    free: (text) => { const n = daysOf(text); return n && !DAYS.includes(n) ? { value: String(n), label: dayText(n) } : null; },
  });
  const servers = tab !== "domains";
  const eg = { owner: "Kari", environment: "Production", system: "Payments", os: "Debian" }; // stays English: examples
  return [
    base("exposure", "counted", "exposed", { options: EXPOSURES.map((e) => ({ value: e, label: exposureLabel(e) })) }),
    ...(o.owner ? [base("owner", "counted", eg.owner, { options: [none($t("inventory.list.unassigned"))], free: part })] : []),
    base("tag", "counted", "PCI", { options: [none($t("inventory.list.noTags"))] }),
    ...(o.environment ? [base("environment", "counted", eg.environment, { options: [none($t("inventory.filter.notKnown"))] })] : []),
    base("system", "counted", eg.system, { options: [none($t("inventory.filter.noSystem"))] }),
    ...(servers
      ? [
          base("port", "counted", "8000-8999", { options: [none($t("inventory.filter.noPorts"))], free: (text) => (readPorts(text) ? { value: text.toLowerCase(), label: text.toLowerCase() } : null) }),
          base("service", "counted", "SSH"),
          base("software", "counted", "nginx<1.28", { free: versioned }),
          base("os", "counted", eg.os, { options: [none($t("inventory.filter.notKnown"))], free: versioned }),
        ]
      : []),
    base("hostname", "written", "web-*", { options: [none($t("inventory.filter.noHostname"))], free: part }),
    base("hosting", "counted", "AWS", { options: [none($t("inventory.filter.notKnown"))] }),
    base("regions", "counted", "eu-north-1"),
    base("country", "counted", "NO"),
    base("asn", "counted", "AS16509"),
    base("finding", "fixed", "critical", { options: [{ value: "open", label: $t("inventory.filter.findings.open") }, { value: "any", label: $t("inventory.filter.findings.any") }, { value: "none", label: $t("inventory.filter.findings.none") }, ...SEVERITIES.map((s) => ({ value: s, label: $t("inventory.filter.findings.severity", { severity: $t(`terms.severity.${s}`) }) }))] }),
    { ...base("screenshot", "fixed", "any"), single: true, sentence: true, options: [{ value: "any", label: $t("inventory.value.yes") }, { value: "none", label: $t("inventory.value.no") }] },
    days("seen"),
    days("stale"),
    days("first"),
    days("changed"),
    ...(tab === "hosts" || tab === "domains" ? [days("expires")] : []),
    ...(o.inside ? [base("source", "counted", "Nmap")] : []),
    { ...base("state", "fixed", "archived"), single: true, options: (["active", "retired", "archived", "any"] as const).map((s) => ({ value: s, label: $t(`inventory.filter.states.${s}`) })) },
    ...o.fields.filter((d) => d.filterable).map((d): ListFilter => ({ key: `field:${d.key}`, label: d.label, word: d.key, from: "counted", hint: "", options: [none($t("inventory.filter.notSet"))] })),
  ];
}

/** What is chosen in one filter. */
export function chosenIn(q: ListQuery, key: FilterKey): string[] {
  if (key.startsWith("field:")) return (fieldFilter(q.fields)[key.slice(6)] ?? []).map(String);
  return fromFilter(q[key as SearchFilter | "stale"]);
}
/** The change of the address that chooses these. */
export function choose(q: ListQuery, key: FilterKey, values: readonly string[]): ListQuery {
  if (!key.startsWith("field:")) return { [key]: inFilter(values) || undefined };
  const all = Object.entries({ ...fieldFilter(q.fields), [key.slice(6)]: values }).filter(([, v]) => v.length);
  return { fields: all.length ? JSON.stringify(Object.fromEntries(all)) : undefined };
}

// ── Versions ──

const SAID = { "<": "before", "<=": "upTo", ">": "after", ">=": "from" } as const;
/** "from 1.3.9 and before 1.25.4". Empty without any. */
export const versionsText = (bounds: Bounds): string => formatList(bounds.map((b) => (b.sign === "=" ? b.version : $t(`inventory.ask.versions.${SAID[b.sign]}`, { version: b.version }))));
/** nginx>=1.3.9<1.25.4 in words. What is no comparison stays as it is. */
export function softwareText(value: string): string {
  const s = readSoftware(value);
  if (!s) return value;
  const { product } = s;
  if (!s.bounds.length) return $t("inventory.ask.versions.unknown", { product });
  return s.unsure ? $t("inventory.ask.versions.maybe", { product, versions: versionsText(s.bounds) }) : `${product} ${versionsText(s.bounds)}`;
}

/** What a chosen value is called. `called` has the names of people, systems and sources. */
export function valueText(f: ListFilter, value: string, called: Record<string, string>): string {
  const v = value.replace(/^!/, "").replace(/^%21/, "!");
  if (called[v] && called[v] !== v) return called[v];
  const known = f.options?.find((o) => o.value === v || o.value === v.toLowerCase());
  if (known) return known.label;
  if (f.from === "days") return daysOf(v) ? dayText(daysOf(v)!) : v;
  if (f.key === "hosting") return providerName(v);
  if (f.key === "country") return countryName(v, appLocale());
  if (f.key === "asn" && /^\d+$/.test(v)) return `AS${v}`;
  if (v === "true" || v === "false") return $t(v === "true" ? "inventory.value.yes" : "inventory.value.no");
  if (f.key === "software" || f.key === "os") return softwareText(v);
  return v.replace(/^name:/, "");
}

const last = /(?:"[^"]*"?|[^\s"])*$/;
/** The word that somebody is writing, and what stands before it. */
export function writing(text: string): { before: string; word: string } {
  const word = last.exec(text)?.[0] ?? "";
  return { before: text.slice(0, text.length - word.length), word };
}
/** The filter that the word is about, and as much of a value as is there: -tag:pc */
export function filterBegun(word: string, filters: readonly ListFilter[]): { filter: ListFilter; not: boolean; like: string } | null {
  const m = /^(-?)([a-z][\w-]*):(.*)$/is.exec(word);
  if (!m) return null;
  const said = m[2]!.toLowerCase();
  const key = Object.entries(SEARCH_WORDS).find(([, words]) => (words as readonly string[]).includes(said))?.[0];
  const filter = (m[1] && key === "seen" && filters.find((f) => f.key === "stale")) || filters.find((f) => f.key === key || (f.key.startsWith("field:") && f.word.toLowerCase() === said));
  return filter ? { filter, not: !!m[1] && !filter.single, like: (m[3]!.split(",").pop() ?? "").replaceAll('"', "") } : null;
}
/** Everything that is a filter in a text becomes one, and what is left stays for the search. */
export function filtersIn(q: ListQuery, text: string, filters: readonly ListFilter[]): ListQuery {
  const read = readSearch(text, filters.flatMap((f) => (f.key.startsWith("field:") ? [f.word] : [])));
  let out: ListQuery = {};
  const add = (key: FilterKey, values: readonly string[]) => {
    const f = filters.find((x) => x.key === key);
    if (!f) return void rest.push(writeFilter(key.startsWith("field:") ? key.slice(6) : SEARCH_WORDS[key as SearchFilter][0], values));
    const now = f.single ? [] : chosenIn({ ...q, ...out }, key);
    const said = f.from === "days" ? values.map((v) => String(daysOf(v) ?? v)) : values;
    out = { ...out, ...choose({ ...q, ...out }, key, f.single ? said.slice(-1) : [...new Set([...now, ...said])]) };
  };
  const rest = [...read.words, ...read.not.map((w) => `-${w}`)].map((w) => (/\s/.test(w) ? (w.startsWith("-") ? `-"${w.slice(1)}"` : `"${w}"`) : w));
  for (const [key, values] of Object.entries(read.filters)) add(key as FilterKey, values);
  for (const [key, values] of Object.entries(read.fields)) add(`field:${key}`, values);
  if (read.stale) add("stale", [read.stale]);
  return { ...out, q: rest.join(" ") || undefined };
}
