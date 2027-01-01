import { type AssetType, ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, isPrivate, parseIp, parseNetwork, RELATIONS, serviceName, type Exposure } from "@flawtrail/core/inventory";
import type { LocationQuery, LocationQueryRaw } from "vue-router";
import type { AffectedAsset } from "~~/server/utils/inventory/findings";

// The words, icons and addresses that the pages of the asset inventory share.

/** Where something can be reached from: an icon and a word, never the colour alone. */
export const EXPOSURE_LOOK: Record<Exposure, { icon: string; text: string }> = {
  exposed: { icon: "globe", text: "text-warning" },
  restricted: { icon: "lock", text: "text-info" },
  internal: { icon: "network", text: "text-success" },
  unknown: { icon: "circle-question-mark", text: "text-muted" },
};
export const exposureLabel = (e: string): string => $t(`inventory.exposure.${e in EXPOSURE_LOOK ? (e as Exposure) : "unknown"}`);

export const LIST_TABS = ["hosts", "domains", "applications", "subnets", "changes", "tags"] as const;
export type ListTab = (typeof LIST_TABS)[number];
/** What each tab asks the server for. */
export const KIND_OF = { hosts: "hosts", domains: "domains", applications: "applications", subnets: "networks" } as const;

/** The part of the inventory that a page is about. */
export const PLACE = ["space", "net", "provider", "region", "registered"] as const;
/** What narrows the list down there. */
export const FILTERS = [
  "exposure", "owner", "tag", "environment", "system", "port", "service", "software", "os", "hostname", "hosting", "regions", "country", "asn", "finding", "screenshot", "source", "fields", "seen", "stale", "first", "changed", "expires", "state", "q",
] as const;
type Key = (typeof PLACE)[number] | (typeof FILTERS)[number] | "customer" | "tab" | "view" | "sort" | "dir" | "page" | "per";
export type ListQuery = Partial<Record<Key, string>>;
const KEYS: readonly Key[] = ["customer", ...PLACE, "view", "tab", ...FILTERS, "sort", "dir", "page", "per"];

/** What the page's address says, always in the same order, so that two that mean the same are the same. */
export const listQuery = (q: LocationQuery): ListQuery => Object.fromEntries(KEYS.flatMap((k) => (typeof q[k] === "string" && q[k] ? [[k, q[k]]] : [])));
export const listPath = (q: ListQuery): string => {
  const text = new URLSearchParams(listQuery(q as LocationQuery) as Record<string, string>).toString();
  return text ? `/inventory?${text}` : "/inventory";
};
/** The public addresses that somebody hosts, in one region or in all of them. "none": nobody knows who, or where. */
export const hostedBy = (space: string, provider: string, region?: string): ListQuery => ({ space, provider: provider || "none", ...(region !== undefined && { region: region || "none" }) });
export const sameList = (a: ListQuery, b: ListQuery): boolean => listPath(a) === listPath(b);
export const without = (q: ListQuery, ...keys: Key[]): ListQuery => Object.fromEntries(Object.entries(q).filter(([k]) => !keys.includes(k as Key)));
export const asQuery = (q: ListQuery): LocationQueryRaw => ({ ...listQuery(q as LocationQuery) });

/** Several values of one filter have commas between them, so a comma in one of them is written %2C. The server reads it the same way. */
export const inFilter = (values: readonly string[]): string => values.map((v) => v.replace(/%(?=2C|25)/gi, "%25").replaceAll(",", "%2C")).join(",");
export const fromFilter = (said: string | undefined): string[] => (said ? said.split(",").map((v) => v.replace(/%(?:2C|25)/gi, decodeURIComponent)) : []);

/** What the address says about the fields of an administrator's own: {"criticality":["High"]}. An old or broken one says nothing. */
export function fieldFilter(raw: string | undefined): Record<string, unknown[]> {
  try {
    const said: unknown = JSON.parse(raw ?? "{}");
    return said && typeof said === "object" ? Object.fromEntries(Object.entries(said).filter((e): e is [string, unknown[]] => Array.isArray(e[1]))) : {};
  } catch {
    return {};
  }
}

/** How the server says who answers for something, in a filter. */
export const ownerKey = (o: { id: string; name: string; kind: string }): string => (o.kind === "group" ? `group:${o.id}` : o.kind ? `user:${o.id}` : `name:${o.name}`);

/** The filter that a fact is found by. Its own fields are in `fields`, by their key. */
const FILTER_OF: Partial<Record<string, (typeof FILTERS)[number]>> = { provider: "hosting", region: "regions", asn: "asn", country: "country", os: "os", system: "system", tags: "tag", [ENVIRONMENT_FIELD]: "environment", [OWNER_FIELD]: "owner", [TEAM_FIELD]: "owner" };
/** The other assets of this kind that have the same: null for what a list can't be narrowed by. */
export function samePath(customer: string | null, type: AssetType, f: { key: string; custom?: boolean; filterable?: boolean }, value: string): string | null {
  const filter = FILTER_OF[f.key];
  const said = value.replace(/^!/, "%21");
  if (!value || (f.custom ? !f.filterable : !filter)) return null;
  const tab = type === "domain" ? "domains" : type === "application" ? "applications" : undefined;
  return listPath({ customer: customer ?? undefined, tab, ...(filter ? { [filter]: inFilter([said]) } : { fields: JSON.stringify({ [f.key]: [said] }) }) });
}
/** Whether anybody else than the person who set it by hand says something about it. */
export const othersSay = (f: Pick<AssetFact, "key" | "said">): boolean => f.said.some((s) => !s.held && (s.who ? s.who.length > 0 : f.key === "system" || fieldText(s.value) !== ""));

/** Whether an address or a network is in another. */
export function isIn(key: string, net: string): boolean {
  const n = parseNetwork(net);
  const one = parseIp(key) ?? null;
  const range = one ? { first: one.key, last: one.key } : parseNetwork(key);
  return !!n && !!range && range.first >= n.first && range.last <= n.last && range.first.length === n.first.length;
}

/** 1.28, not "nginx 1.28 " when one of the two isn't known. */
export const softwareOf = (s: { product: string; version: string }): string => [s.product, s.version].filter(Boolean).join(" ");

/** Room in an IPv6 network has more digits than a number holds. */
export const roomText = (room: string): string => (room.length > 15 ? `2^${Math.round(Math.log2(Number(room)))}` : formatNumber(Number(room)));

export { serviceName };

/** "Published via gateway", and what it goes through is said after it. */
export const howText = (why: { how: string; via: string }, exposure: string): string =>
  exposure === "internal" ? exposureLabel("internal") : $t(`inventory.how.${(["direct", "gateway", "vpn"] as const).find((h) => h === why.how) ?? "other"}`);

/** What somebody filled in, as the server takes it. People and groups go by id. A name that nobody here has stays the name it was. */
export function fieldSent(f: { type: string }, v: unknown): unknown {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return null;
  if (f.type === "person" || f.type === "group") return (v as { id: string; name: string; kind: string }[]).map((w) => (w.kind === "group" ? { group: w.id } : { person: w.id || w.name }));
  return v;
}
/** A field's value where there is room for one line of text. */
export function fieldText(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "boolean") return $t(v ? "inventory.value.yes" : "inventory.value.no");
  if (typeof v === "number") return formatNumber(v);
  if (Array.isArray(v)) return v.map(fieldText).filter(Boolean).join(", ");
  if (typeof v === "object") return fieldText((v as { name?: unknown }).name);
  return /^\d{4}-\d\d-\d\d(?:T|$)/.test(String(v)) ? formatDate(String(v), { day: "numeric", month: "short", year: "numeric" }) : String(v);
}

// ── What changed, in words ──

type Change = { kind: string; what: string; label: string; before: unknown; after: unknown };
const CHANGE_ICONS: Record<string, string> = { created: "plus", filled: "pencil-line", changed: "pencil-line", tag: "tag", exposure: "globe", service: "plug", name: "type", certificate: "badge-check", relation: "waypoints", image: "image", note: "message-square", finding: "shield-alert", merged: "git-merge", separated: "split", state: "archive" };
export const changeIcon = (c: Change): string => CHANGE_ICONS[c.kind] ?? "history";

const FACT_NAMES = ["name", "hostname", "names", "system", "environment", "provider", "region", "asn", "asnName", "country", "os", "tags", "owner"] as const;
export const factName = (key: string, label = ""): string => {
  const k = FACT_NAMES.find((f) => f === key);
  return label || (k ? $t(`inventory.facts.${k}`) : key);
};
const inText = (v: unknown): string => fieldText(v) || $t("inventory.changes.nothing");
type Seen = { state?: string; name?: string; product?: string; version?: string; software?: string } | null;
const softwareIn = (s: Seen): string => (s?.product ? softwareOf({ product: s.product, version: s.version ?? "" }) : (s?.software ?? ""));
export const serviceText = (s: Seen): string => [s?.name ? serviceName(s.name) : "", softwareIn(s)].filter(Boolean).join(", ");
export const stateText = (s: string | undefined): string => ((["open", "filtered", "closed", "missing"] as const).includes(s as never) ? $t(`inventory.ports.${s as "open"}`) : (s ?? ""));

export function changeText(c: Change): string {
  const what = factName(c.what, c.label);
  switch (c.kind) {
    case "created": {
      // All that was found together with it is in this one line, with its first ports.
      const { ports = [], more = 0 } = (c.after ?? {}) as { ports?: string[]; more?: number };
      const [first, rest] = [ports.slice(0, 5), more + Math.max(0, ports.length - 5)];
      if (!first.length) return $t("inventory.changes.created");
      return rest ? $t("inventory.changes.createdOpenMore", { ports: first.join(", "), count: rest }) : $t("inventory.changes.createdOpen", { ports: formatList(first) });
    }
    case "exposure": {
      if (c.what === "stale") return $t("inventory.settings.changes.stale");
      const [before, after] = [c.before, c.after] as ({ level?: string } | null)[];
      return before?.level && before.level !== "unknown" ? $t("inventory.changes.exposure", { before: exposureLabel(before.level), after: exposureLabel(after?.level ?? "unknown") }) : $t("inventory.changes.exposureSet", { after: exposureLabel(after?.level ?? "unknown") });
    }
    case "tag": {
      const [before, after] = [c.before, c.after].map((v) => (Array.isArray(v) ? v.map(String) : []));
      const [on, off] = [after!.filter((t) => !before!.includes(t)), before!.filter((t) => !after!.includes(t))];
      return [on.length && $t("inventory.changes.tagAdded", { tags: on.join(", ") }), off.length && $t("inventory.changes.tagRemoved", { tags: off.join(", ") })].filter(Boolean).join(". ");
    }
    case "service": {
      const [before, after] = [c.before as Seen, c.after as Seen];
      if (!before) return serviceText(after) ? $t("inventory.changes.serviceNewIs", { port: c.what, after: serviceText(after) }) : $t("inventory.changes.serviceNew", { port: c.what });
      if (before.state !== after?.state) return $t("inventory.changes.serviceState", { port: c.what, after: stateText(after?.state).toLocaleLowerCase(appLocale()) });
      // The same service with other software: its name says nothing new.
      const of = (s: Seen) => serviceText(before.name === after?.name && softwareIn(before) && softwareIn(after) ? { ...s, name: "" } : s) || $t("inventory.changes.nothing");
      return $t("inventory.changes.serviceChanged", { port: c.what, before: of(before), after: of(after) });
    }
    case "name": return $t("inventory.changes.name", { after: inText(c.after) });
    case "certificate": return $t("inventory.changes.certificate", { what: c.what });
    case "relation": {
      if (c.what === "link_add" || c.what === "link_edit" || c.what === "link_end") return $t(`inventory.dependencies.${c.what}`);
      const link = RELATIONS.find((r) => r === c.what);
      if (link) return $t(`inventory.changes.link.${link}`, { name: inText(c.after) });
      return c.after ? $t("inventory.changes.dnsNew", { what: c.what, after: inText(c.after) }) : $t("inventory.changes.dnsGone", { what: c.what, before: inText(c.before) });
    }
    case "image": return $t(`inventory.changes.image.${c.what as "added"}`) + (c.after || c.before ? `: ${inText(c.after ?? c.before)}` : "");
    case "note": return $t(`inventory.changes.note.${c.what as "added"}`);
    case "finding": return $t("inventory.changes.finding", { what: c.what });
    case "merged": return $t("inventory.changes.merged", { what: c.what });
    case "separated": return $t("inventory.changes.separated", { what: c.what });
    case "state": {
      if (c.what === "unseen") return $t("inventory.settings.changes.unseen", { count: (c.after as { days: number }).days });
      const name = (v: unknown) => ((["active", "retired", "archived"] as const).includes(v as never) ? $t(`inventory.filter.states.${v as "active"}`) : String(v));
      return $t("inventory.changes.state", { before: name(c.before).toLocaleLowerCase(appLocale()), after: name(c.after) });
    }
  }
  if (!fieldText(c.after)) return $t("inventory.changes.removed", { what, before: inText(c.before) });
  return fieldText(c.before) ? $t("inventory.changes.changed", { what, before: inText(c.before), after: inText(c.after) }) : $t("inventory.changes.set", { what, after: inText(c.after) });
}

export function relationshipSource(source: string): string {
  if (source === "manual") return $t("inventory.dependencies.manual");
  if (source === "agent") return $t("inventory.dependencies.agent");
  if (source === "plugin") return $t("inventory.dependencies.plugin");
  return $t("inventory.dependencies.discovered");
}

/** Who changed it by hand, or the source that said so. */
export const changeFrom = (c: { source: { name: string; kind: string } | null; by: { name: string } | null }): string => (c.source && c.source.kind !== "manual" ? c.source.name : (c.by?.name ?? c.source?.name ?? ""));

/** What a certificate is for: its first name, or what it says of itself. */
export const certificateName = (c: { subject: string; names: string[] }): string => c.names[0] ?? c.subject.replace(/^.*?CN=([^,]+).*$/, "$1");
export const isPast = (at: string): boolean => Date.parse(at) < Date.now();

/** What kind of source it is from: By hand, Agent, Scanner. */
export const sourceLabel = (s: { kind: string; name: string }): string => (s.kind ? $t(`inventory.source.${s.kind as "agent"}`) : s.name);

/** portal-01 for portal-01.aster.internal: inside, the first part is what tells them apart. On the internet it is the whole name. */
export const hostOf = (a: { type: string; key: string; hostname: string }): string => { const ip = parseIp(a.key); return a.type === "ip" && ip && !isPrivate(ip.key) ? a.hostname : a.hostname.split(".")[0]!; };

export const ASSET_ICONS: Record<AssetType, string> = { ip: "network", host: "server", device: "monitor", domain: "globe", application: "app-window", network: "waypoints" };

/** The assets that a finding affects, as its page shows them. */
export interface FindingAssetList { sees: boolean; may: { link: boolean; update: boolean }; /** Whose inventory: an id, or "own". */ customer: string; items: AffectedAsset[] }
