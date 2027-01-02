import type { FetchResponse, Flawtrail, InventoryAsset } from "@flawtrail/plugin-kit";
import { ASK } from "../../shared/src/api.ts";
import { dnsName, said, text } from "../../shared/src/assets.ts";
import { line } from "../../shared/src/text.ts";
import { caller, jsonIn, linesIn, listIn, setting, TrackerError } from "../../shared/src/tracker.ts";

// The Table API, for the configuration items in the classes that an administrator chose. Nothing here writes: every request
// is a GET, and an account that may only read is enough.
//
// ServiceNow is quiet about what it doesn't know. It leaves out a field that a class doesn't have, and also the part of a
// query with one, which then finds everything. So what comes back is compared with what was asked for.

export type Row = Record<string, string>;

export const PAGE = 250;
const BATCH = 80;
const NAME = /^[a-z][a-z0-9_]*$/;
/** support_group, and owned_by.email through what it points to. */
const COLUMN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,3}$/;
const ID = /^[0-9a-f]{32}$/;

const KINDS = ["host", "device", "application", "domain"] as const;
type Kind = (typeof KINDS)[number];
/** What an item is, by the start of the name of its class. */
const USUAL: [start: RegExp, kind: Kind][] = [
  [/^cmdb_ci_(?:appl|service|business_app|web_application|db_)/, "application"],
  [/^cmdb_ci_(?:netgear|ip_|printer|ups|msd|pc_hardware|handheld)/, "device"],
  [/^cmdb_ci_dns_name/, "domain"],
];

const ALWAYS = ["sys_id", "sys_class_name", "sys_updated_on", "name", "ip_address", "fqdn", "host_name", "os", "os_version", "install_status", "operational_status", "life_cycle_stage", "environment", "used_for", "owned_by", "support_group"];

export interface Classes {
  table: string;
  kind: Kind;
}
export interface Settings {
  classes: Classes[];
  filter: string;
  /** The column that says whose an item is, and what stands there for which customer, in small letters. */
  company: string;
  customers: Map<string, string>;
  /** Column → what stands there when an item is retired, in small letters. */
  retired: [column: string, values: string[]][];
}

const wrong = (what: string) => new TrackerError(`${what} ${ASK}`, 400);
const small = (s: string) => s.trim().toLowerCase();

export function readSettings(flawtrail: Flawtrail): Settings {
  const column = (name: string) => {
    if (!COLUMN.test(name)) throw wrong(`“${line(name, 60)}” in the settings isn't the name of a field. Use its name and not its label, such as operational_status.`);
    return name;
  };
  const classes = setting(flawtrail, "classes").split(/[\n,]/).map(small).filter(Boolean).map((l): Classes => {
    const [table = "", kind] = l.split("=").map(small);
    if (!NAME.test(table)) throw wrong(`“${line(table, 60)}” in the settings isn't the name of a class. Use its name and not its label, such as cmdb_ci_server.`);
    if (kind && !(KINDS as readonly string[]).includes(kind)) throw wrong(`“${line(kind, 60)}” in the settings isn't something that a class can be. It is one of ${KINDS.join(", ")}.`);
    return { table, kind: (kind as Kind | undefined) ?? USUAL.find(([start]) => start.test(table))?.[1] ?? "host" };
  });
  if (!classes.length) throw wrong("The settings have no class to read.");
  if (classes.length > 20) throw wrong("The settings have more than 20 classes. A class brings those under it too, so cmdb_ci_server is enough for all servers.");
  const filter = setting(flawtrail, "filter");
  // With either of these the pages would no longer follow each other.
  if (/\^NQ|ORDERBY|GROUPBY/.test(filter)) throw wrong("The filter in the settings can't have ^NQ, ORDERBY or GROUPBY in it.");
  return {
    classes,
    filter,
    company: column(small(setting(flawtrail, "company")) || "company"),
    customers: new Map(linesIn(setting(flawtrail, "customers")).map(([there, here]) => [small(there), here])),
    retired: linesIn(setting(flawtrail, "retired")).map(([name, values]) => [column(small(name)), listIn(values).map(small)]),
  };
}

export function serviceNow(flawtrail: Flawtrail, o: Settings, mapped: readonly string[]) {
  const site = new URL(setting(flawtrail, "site")).origin;
  const user = setting(flawtrail, "user");
  const withKey = setting(flawtrail, "signIn") === "key";
  if (!withKey && !user) throw wrong("Signing in with a password needs a user name.");
  const call = caller(flawtrail, "ServiceNow", withKey ? { header: ["x-sn-apikey", "secret"] } : { basic: [user, "secret"] });
  const states = o.retired.map(([name]) => name);
  const columns = [...new Set([...ALWAYS, o.company, ...states, ...mapped.filter((f) => COLUMN.test(f))])];

  async function request(table: string, query: string, fields: string[], limit: number, more: Record<string, string> = {}) {
    const asked = { sysparm_query: query, sysparm_fields: fields.join(","), sysparm_limit: String(limit), sysparm_display_value: "all", sysparm_exclude_reference_link: "true", ...more };
    const answer = await call(`${site}/api/now/table/${table}?${Object.entries(asked).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`);
    const json = jsonIn(answer) as { result?: unknown } | null;
    if (!answer.ok || !Array.isArray(json?.result)) throw explain(answer, json, table);
    return { rows: (json.result as Record<string, unknown>[]).map(flat), total: Number(answer.headers["x-total-count"] ?? Number.NaN) };
  }
  const all = (...parts: string[]) => parts.filter(Boolean).join("^");
  const isRetired = (r: Row) => o.retired.some(([name, values]) => [r[name], r[`${name} `]].some((v) => v && values.includes(small(v))));

  return {
    /** How many there are, when ServiceNow says so. */
    async count(table: string): Promise<number | null> {
      const { total } = await request(table, o.filter, ["sys_id"], 1);
      return Number.isInteger(total) ? total : null;
    },

    /** Those after this sys_id, in that order: new ones that come in meanwhile don't move the others to another page. */
    async page(table: string, after: string, since: string): Promise<Row[]> {
      const { rows } = await request(table, all(o.filter, since && `sys_updated_on>=${since}`, after && `sys_id>${after}`, "ORDERBYsys_id"), columns, PAGE, { sysparm_no_count: "true", sysparm_suppress_pagination_header: "true" });
      if (rows.some((r) => !ID.test(r.sys_id ?? "") || r.sys_id! <= after)) throw new TrackerError(`ServiceNow didn't answer with the next part of ${table}, so Flawtrail stopped. Check the filter in the settings. ${ASK}`, 200);
      return rows;
    },

    isRetired,

    /** Of these addresses, those that something else has that isn't retired: they go on when one item is put away. */
    async inUse(retired: Row[]): Promise<Row[]> {
      const addresses = [...new Set(retired.map((r) => r.ip_address).filter((a): a is string => !!a && /^[0-9a-f.:]+$/i.test(a)))];
      const found: Row[] = [];
      for (let i = 0; i < addresses.length; i += BATCH) {
        const { rows } = await request("cmdb_ci", `ip_addressIN${addresses.slice(i, i + BATCH).join(",")}`, [...new Set(["sys_id", "ip_address", o.company, ...states])], 1000, { sysparm_no_count: "true" });
        found.push(...rows.filter((r) => !isRetired(r)));
      }
      return found;
    },
  };
}
export type ServiceNow = ReturnType<typeof serviceNow>;

const DATE = /^\d{4}-\d\d-\d\d(?: \d\d:\d\d:\d\d)?$/;
/**
 * A record with each field as people see it: Operational and not 1, and the name of a group and not its sys_id. What is
 * stored stands beside it under the same name with a space, for the states in the settings, and stays in here.
 */
function flat(raw: Record<string, unknown>): Row {
  const row: Row = {};
  for (const [name, v] of Object.entries(raw)) {
    const { value, display_value: shown } = (v && typeof v === "object" ? v : { value: v }) as { value?: unknown; display_value?: unknown };
    const [stored, seen] = [String(value ?? "").trim(), String(shown ?? value ?? "").trim()];
    // A time as it is shown is in the format and the zone of the account.
    row[name] = (name === "sys_id" || name === "sys_class_name" || DATE.test(stored) ? stored : seen).slice(0, 4000).toWellFormed();
    if (stored && stored !== row[name]) row[`${name} `] = stored.slice(0, 200);
  }
  return row;
}
/** The company of an item: by its name, and by its sys_id. */
export const companyOf = (r: Row, o: Settings): string[] => [r[o.company], r[`${o.company} `]].filter((v): v is string => !!v);

/** An item as an asset. Null: it has neither an address nor a name. */
export function readItem(r: Row, kind: Kind, at: string, retired: boolean): InventoryAsset | null {
  const name = text(r.name, 300);
  const host = [r.fqdn, r.host_name, r.name].map((n) => text(n, 253)).find((n) => n && /^[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?$/i.test(n));
  const ip = kind === "host" || kind === "device" ? text(r.ip_address, 45) : undefined;
  const value = ip ?? (kind === "domain" ? dnsName(r.name) : kind === "host" ? (host ?? name) : name);
  if (!value) return null;
  const person = text(r.owned_by, 200);
  const group = text(r.support_group, 200);
  return {
    type: ip ? "ip" : kind,
    value,
    externalId: r.sys_id!,
    // It says what somebody wrote down, and not that anything answers there.
    seen: false,
    observedAt: at,
    ...(retired && { retired: true }),
    ...said({
      name: ip ? undefined : name,
      hostname: kind === "host" || kind === "device" ? host : undefined,
      os: text([r.os, r.os_version].filter(Boolean).join(" "), 200),
      environment: text(r.environment || r.used_for, 80),
      owner: person ? { person } : undefined,
      team: group ? { group } : undefined,
    }),
    record: { format: "servicenow.cmdb_ci/1", data: Object.fromEntries(Object.entries(r).filter(([k, v]) => v && !k.endsWith(" "))) },
  };
}

/** What went wrong and what to do about it, with ServiceNow's own words where they help. */
function explain(answer: FetchResponse, json: unknown, table: string): TrackerError {
  const { status, headers } = answer;
  const { message, detail } = ((json as { error?: unknown } | null)?.error ?? {}) as { message?: unknown; detail?: unknown };
  const words = line([message, detail].filter(Boolean).join(": "), 300);
  const says = words && ` ServiceNow says: ${words}`;
  const to = status >= 300 && status < 400 ? (headers.location ?? "") : "";
  const itself = `Fill in the address of the instance itself, such as https://your-instance.service-now.com. ${ASK}`;
  if (to) return new TrackerError(`The address sends requests on to ${line(URL.parse(to)?.origin ?? to, 100)}. ${itself}`, 400);
  if (answer.ok) return new TrackerError(words ? `ServiceNow couldn't finish this.${says}` : `The address answers with a page instead of data. The instance may be asleep, or it is another address. ${itself}`, status);
  if (/invalid table/i.test(words)) return new TrackerError(`ServiceNow has no class ${table}. Use its name and not its label, such as cmdb_ci_server. ${ASK}`, status);
  const reasons: Record<number, string> = {
    400: `ServiceNow refused to read ${table}.`,
    401: `ServiceNow doesn't accept the user and password, or the API key. ${ASK}`,
    402: "ServiceNow says that this isn't included in what is paid for.",
    403: `The ServiceNow account may not read ${table}. Somebody who manages ServiceNow can give it the right role.`,
    404: `ServiceNow can't find ${table}, or the account may not see it.`,
  };
  return new TrackerError(`${reasons[status] ?? `ServiceNow answered with status ${status}.`}${says}`, status);
}
