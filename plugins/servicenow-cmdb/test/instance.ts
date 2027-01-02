import type { FakeRequest, FakeResponse } from "@flawtrail/plugin-kit/testing";

// A small ServiceNow with a CMDB in it, that answers as the Table API does: both values of each field, no word about a field
// that a class doesn't have, and pages that are shorter than asked for when the account may not see everything.

export const SITE = "https://aster-example.service-now.com";
export const id = (n: number) => n.toString(16).padStart(32, "0");

type Field = string | [stored: string, shown: string];
export type Item = Record<string, Field> & { sys_id: string };
const stored = (f: Field | undefined) => (Array.isArray(f) ? f[0] : (f ?? ""));

export const item = (n: number, more: Record<string, Field> = {}): Item => ({
  sys_id: id(n),
  sys_class_name: ["cmdb_ci_linux_server", "Linux Server"],
  sys_updated_on: ["2026-06-01 08:00:00", "01.06.2026 10:00:00"],
  name: `srv-${n}`,
  ip_address: `10.42.16.${n}`,
  fqdn: `srv-${n}.aster.internal`,
  os: "Ubuntu",
  os_version: "24.04",
  install_status: ["1", "Installed"],
  operational_status: ["1", "Operational"],
  environment: "Production",
  owned_by: [id(900), "Ingrid Lund"],
  support_group: [id(901), "Platform"],
  company: [id(800), "Aster"],
  ...more,
});

export class Instance {
  tables = new Map<string, Item[]>();
  /** Sys_ids that the account may not see. They leave a gap in a page. */
  hidden = new Set<string>();
  /** What it says instead, for the next requests. */
  broken: FakeResponse | null = null;

  constructor(tables: Record<string, Item[]>) {
    for (const [name, items] of Object.entries(tables)) this.tables.set(name, items);
  }

  readonly answer = (r: FakeRequest): FakeResponse => {
    if (this.broken) return this.broken;
    const url = new URL(r.url);
    const table = url.pathname.split("/").at(-1)!;
    const items = table === "cmdb_ci" ? [...this.tables.values()].flat() : this.tables.get(table);
    if (!items) return { status: 400, body: { error: { message: `Invalid table ${table}`, detail: null }, status: "failure" } };
    const conditions = (url.searchParams.get("sysparm_query") ?? "").split("^").filter((c) => c && !c.startsWith("ORDERBY"));
    const known = items.filter((i) => conditions.every((c) => matches(i, c))).toSorted((a, b) => (a.sys_id < b.sys_id ? -1 : 1));
    const page = known.slice(0, Number(url.searchParams.get("sysparm_limit"))).filter((i) => !this.hidden.has(i.sys_id));
    const fields = url.searchParams.get("sysparm_fields")!.split(",");
    return {
      headers: url.searchParams.get("sysparm_no_count") ? {} : { "x-total-count": String(known.length) },
      body: { result: page.map((i) => Object.fromEntries(fields.flatMap((f) => (f in i ? [[f, { value: stored(i[f]), display_value: Array.isArray(i[f]) ? i[f][1] : i[f] }]] : [])))) },
    };
  };
}

function matches(i: Item, condition: string): boolean {
  const [, field, op, value] = /^([a-z_]+)(>=|=|>|IN)(.*)$/.exec(condition) ?? [];
  // It leaves out what it doesn't know.
  if (!field || !(field in i)) return true;
  const own = stored(i[field]);
  return op === "IN" ? value!.split(",").includes(own) : op === "=" ? own === value : op === ">" ? own > value! : own >= value!;
}
