import type { Flawtrail, InventoryAsset } from "@flawtrail/plugin-kit";

export const resources = {
  devices: "dcim/devices", machines: "virtualization/virtual-machines", prefixes: "ipam/prefixes",
  addresses: "ipam/ip-addresses", services: "ipam/services", tenants: "tenancy/tenants",
} as const;
export type Resource = keyof typeof resources;
export type Kind = Exclude<Resource, "tenants">;
export type Row = Record<string, unknown>;
export type Tenant = { id: number; name: string };
export type Mapping = Tenant & { customer: string };
export type Entry = {
  key: string; kind: Kind; id: number; tenant: number; value: string; status: string; fields: Record<string, string>;
  tags: string[]; network?: string; parent?: string; ips?: number[]; ports?: string[]; dns?: string;
};

export function instance(f: Flawtrail) {
  const raw = String(f.settings.site || "").trim().replace(/\/+$/, "").replace(/\/api$/, "");
  if (!raw || /[?#]/.test(raw) || raw.length > 180) throw Error("Enter the NetBox base URL without query parameters or fragments.");
  const url = new URL(raw);
  if (url.username || url.password) throw Error("Enter credentials only in the token field.");
  if (!["https:", "http:"].includes(url.protocol)) throw Error("Use an HTTP or HTTPS instance address.");
  return url.origin + url.pathname.replace(/\/+$/, "");
}

export async function page(f: Flawtrail, kind: Resource, offset: number, tenant?: number, parents?: string[]) {
  const filter = parents ? parents.map(k => {
    const [type, pk] = k.split("/");
    return "&" + (type === "devices" ? "device_id" : "virtual_machine_id") + "=" + pk;
  }).join("") : tenant === undefined ? "" : "&tenant_id=" + (tenant || "null");
  const url = `${instance(f)}/api/${resources[kind]}/?limit=100&offset=${offset}&ordering=id${filter}`;
  const res = await f.fetch(url, {
    method: "GET", headers: { Accept: "application/json" },
    auth: f.settings.auth === "legacy" ? { header: ["Authorization", "token", "Token "] } : { bearer: "token" },
  });
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403 ? "Check token format and view permissions." :
      res.status === 429 ? "NetBox is rate limiting requests. Retry later." : "Check the instance address and API availability.";
    throw Error(`NetBox returned HTTP ${res.status} for ${resources[kind]}. ${hint}`);
  }
  const data = res.json() as { count: number; results: Row[]; next?: string | null };
  if (!data || !Number.isSafeInteger(data.count) || !Array.isArray(data.results) || data.count < offset + data.results.length ||
      !data.results.every(r => r && id(r)) || (!!data.next !== (data.count > offset + data.results.length)) || (data.next && !data.results.length))
    throw Error("NetBox returned an incomplete page. Retry the sync.");
  // Never follow a URL from a response with an instance credential.
  return { rows: data.results, count: data.count, more: !!data.next };
}

const obj = (v: unknown): Row => v && typeof v === "object" ? v as Row : {};
export function id(v: unknown): number {
  const n = typeof v === "number" ? v : obj(v).id;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : 0;
}
export const label = (v: unknown) => String(typeof v === "string" ? v : obj(v).name ?? obj(v).display ?? obj(v).label ?? "").trim().slice(0, 200);
const choice = (v: unknown) => String(obj(v).value ?? label(v)).toLowerCase();
function owner(type: unknown, pk: unknown): string | undefined {
  const prefix = type === "dcim.device" ? "devices" : type === "virtualization.virtualmachine" ? "machines" : undefined;
  return prefix && id(pk) ? prefix + "/" + id(pk) : undefined;
}

export function parentOfService(r: Row) {
  return owner(r.parent_object_type, r.parent_object_id ?? r.parent) ??
    owner("dcim.device", r.device) ?? owner("virtualization.virtualmachine", r.virtual_machine);
}

function mappings(r: Row): string[] {
  const ports = Array.isArray(r.port_mappings) ? r.port_mappings :
    Array.isArray(r.ports) ? r.ports.map(p => choice(r.protocol) + "/" + String(p)) : [];
  const normalized = ports.map(p => String(p).toLowerCase());
  if (!normalized.length || normalized.some(p => !/^(tcp|udp|sctp)\/[1-9]\d{0,4}$/.test(p) || +p.split("/")[1]! > 65535))
    throw Error("NetBox returned an unsupported service port mapping. The comparison was stopped.");
  return [...new Set(normalized)].sort();
}

/** Retain only inventory fields. Never copy arbitrary comments, configuration or secret-like custom fields. */
export function read(kind: Kind, r: Row, tenant: number, fields: string[]): Entry | null {
  if (kind !== "services" && (r.tenant === null ? 0 : id(r.tenant) || -1) !== tenant) return null;
  const value = kind === "prefixes" ? label(r.prefix) : kind === "addresses" ? label(r.address).split("/")[0]! : label(r.name);
  if (!id(r) || !value) return null;
  const entry: Entry = { id: id(r), key: kind + "/" + id(r), kind, tenant, value, status: choice(r.status),
    tags: (Array.isArray(r.tags) ? r.tags : []).map(label).filter(Boolean).map(t => t.slice(0, 60)).slice(0, 50), fields: {} };
  const values = { site: r.site ?? r.scope, vrf: r.vrf, vlan: r.vlan, role: r.role, platform: r.platform, rack: r.rack, cluster: r.cluster,
    owner: r.owner, manufacturer: obj(r.device_type).manufacturer, model: obj(r.device_type).model, serial: r.serial };
  for (const [key, v] of Object.entries(values)) if (label(v)) entry.fields[key] = label(v);
  for (const field of fields) {
    if (!/^custom_[A-Za-z0-9_]+$/.test(field) || /secret|pass|token|private|key|credential/i.test(field)) continue;
    const v = obj(r.custom_fields)[field.slice(7)];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") entry.fields[field] = String(v).slice(0, 240);
  }
  if (id(r.vrf)) entry.network = (label(r.vrf).slice(0, 90) || "VRF") + " (#" + id(r.vrf) + ")";
  if (kind === "machines") entry.parent = owner("dcim.device", r.device);
  if (kind === "addresses") {
    const iface = obj(r.assigned_object);
    entry.parent = owner("dcim.device", iface.device) ?? owner("virtualization.virtualmachine", iface.virtual_machine);
    if (label(r.dns_name)) entry.dns = label(r.dns_name);
  }
  if (kind === "services") {
    entry.parent = parentOfService(r);
    if (!entry.parent) return null;
    entry.ports = mappings(r);
    entry.ips = Array.isArray(r.ipaddresses) ? r.ipaddresses.map(id).filter(Boolean) : [];
  }
  return entry;
}

export function asset(e: Entry, site: string, prefix: string, mapped: string[]): InventoryAsset {
  const type = ({ devices: "device", machines: "host", addresses: "ip", prefixes: "network", services: "application" } as const)[e.kind];
  const fields = { ...e.fields, status: e.status, ports: e.ports?.join(", "), url: `${site}/${resources[e.kind]}/${e.id}/` };
  return { type, value: e.value, externalId: prefix + e.key, seen: false,
    ...(e.network && { network: e.network }), ...(e.dns && { hostname: e.dns }), ...(e.tags.length && { tags: e.tags }),
    fields: Object.fromEntries(Object.entries(fields).filter(([key, v]) => v && mapped.includes(key))),
  };
}
