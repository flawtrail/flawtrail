import { parseIp, parseNetwork, type Exposure } from "@flawtrail/core/inventory";
import type { LocationQuery, LocationQueryRaw } from "vue-router";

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
export const FILTERS = ["exposure", "owner", "tag", "environment", "system", "port", "stale", "changed", "state", "q"] as const;
type Key = (typeof PLACE)[number] | (typeof FILTERS)[number] | "customer" | "tab" | "view" | "sort" | "dir" | "page" | "per";
export type ListQuery = Partial<Record<Key, string>>;
const KEYS: readonly Key[] = ["customer", ...PLACE, "view", "tab", ...FILTERS, "sort", "dir", "page", "per"];

/** What the page's address says, always in the same order, so that two that mean the same are the same. */
export const listQuery = (q: LocationQuery): ListQuery => Object.fromEntries(KEYS.flatMap((k) => (typeof q[k] === "string" && q[k] ? [[k, q[k]]] : [])));
export const listPath = (q: ListQuery): string => {
  const text = new URLSearchParams(listQuery(q as LocationQuery) as Record<string, string>).toString();
  return text ? `/inventory?${text}` : "/inventory";
};
export const sameList = (a: ListQuery, b: ListQuery): boolean => listPath(a) === listPath(b);
export const without = (q: ListQuery, ...keys: Key[]): ListQuery => Object.fromEntries(Object.entries(q).filter(([k]) => !keys.includes(k as Key)));
export const asQuery = (q: ListQuery): LocationQueryRaw => ({ ...listQuery(q as LocationQuery) });

/** How the server says who answers for something, in a filter. */
export const ownerKey = (o: { id: string; name: string; kind: string }): string => (o.kind === "group" ? `group:${o.id}` : o.kind ? `user:${o.id}` : `name:${o.name}`);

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

/** The names of services as people write them. */
const SERVICES: Record<string, string> = {
  http: "HTTP", https: "HTTPS", http3: "HTTP/3", ssh: "SSH", ftp: "FTP", ftps: "FTPS", smtp: "SMTP", smtps: "SMTPS", submission: "SMTP", imap: "IMAP", imaps: "IMAPS", pop3: "POP3", pop3s: "POP3S", dns: "DNS", domain: "DNS",
  postgresql: "PostgreSQL", mysql: "MySQL", mongodb: "MongoDB", redis: "Redis", mssql: "SQL Server", "ms-sql-s": "SQL Server", oracle: "Oracle", elasticsearch: "Elasticsearch", memcached: "Memcached",
  "microsoft-ds": "SMB", "netbios-ssn": "NetBIOS", "ms-wbt-server": "RDP", rdp: "RDP", vnc: "VNC", telnet: "Telnet", ldap: "LDAP", ldaps: "LDAPS", kerberos: "Kerberos", snmp: "SNMP", ntp: "NTP", nfs: "NFS", rpcbind: "RPC", jetdirect: "JetDirect", ipp: "IPP", sip: "SIP", mqtt: "MQTT", amqp: "AMQP",
};
export const serviceName = (name: string): string => SERVICES[name.toLowerCase()] ?? name;

/** "Published via gateway", and what it goes through is said after it. */
export const howText = (why: { how: string; via: string }, exposure: string): string =>
  exposure === "internal" ? exposureLabel("internal") : $t(`inventory.how.${(["direct", "gateway", "vpn"] as const).find((h) => h === why.how) ?? "other"}`);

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

const FACT_NAMES = ["name", "hostname", "names", "system", "environment", "provider", "region", "asn", "country", "os", "tags", "owner"] as const;
export const factName = (key: string, label = ""): string => {
  const k = FACT_NAMES.find((f) => f === key);
  return label || (k ? $t(`inventory.facts.${k}`) : key);
};
const inText = (v: unknown): string => fieldText(v) || $t("inventory.changes.nothing");
type Seen = { state?: string; name?: string; product?: string; version?: string; software?: string } | null;
const serviceText = (s: Seen): string => [s?.name ? serviceName(s.name) : "", s?.product ? softwareOf({ product: s.product, version: s.version ?? "" }) : (s?.software ?? "")].filter(Boolean).join(", ");
const stateText = (s: string | undefined): string => ((["open", "filtered", "closed", "missing"] as const).includes(s as never) ? $t(`inventory.ports.${s as "open"}`) : (s ?? ""));

export function changeText(c: Change): string {
  const what = factName(c.what, c.label);
  switch (c.kind) {
    case "created": return $t("inventory.changes.created");
    case "exposure": {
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
      return $t("inventory.changes.serviceChanged", { port: c.what, before: serviceText(before) || $t("inventory.changes.nothing"), after: serviceText(after) || $t("inventory.changes.nothing") });
    }
    case "name": return $t("inventory.changes.name", { after: inText(c.after) });
    case "certificate": return $t("inventory.changes.certificate", { what: c.what });
    case "relation": return c.after ? $t("inventory.changes.relationNew", { what: c.what, after: inText(c.after) }) : $t("inventory.changes.relationGone", { what: c.what, before: inText(c.before) });
    case "image": return $t("inventory.changes.image", { what: c.what });
    case "note": return $t("inventory.changes.note", { what: c.what });
    case "finding": return $t("inventory.changes.finding", { what: c.what });
    case "merged": return $t("inventory.changes.merged", { what: c.what });
    case "separated": return $t("inventory.changes.separated", { what: c.what });
    case "state": {
      const name = (v: unknown) => ((["active", "retired", "archived"] as const).includes(v as never) ? $t(`inventory.filter.states.${v as "active"}`) : String(v));
      return $t("inventory.changes.state", { before: name(c.before).toLocaleLowerCase(appLocale()), after: name(c.after) });
    }
  }
  if (!fieldText(c.after)) return $t("inventory.changes.removed", { what, before: inText(c.before) });
  return fieldText(c.before) ? $t("inventory.changes.changed", { what, before: inText(c.before), after: inText(c.after) }) : $t("inventory.changes.set", { what, after: inText(c.after) });
}

/** What a certificate is for: its first name, or what it says of itself. */
export const certificateName = (c: { subject: string; names: string[] }): string => c.names[0] ?? c.subject.replace(/^.*?CN=([^,]+).*$/, "$1");
export const isPast = (at: string): boolean => Date.parse(at) < Date.now();
