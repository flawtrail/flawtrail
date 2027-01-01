import type { Flawtrail, InventoryAsset, InventoryComparison } from "@flawtrail/plugin-kit";
import { asset, type Entry, type Kind } from "./netbox.ts";

export interface Difference {
  kind: Kind; id: number; label: string; issue: "Undocumented" | "Unavailable" | "Changed" | "Removed" | "Added";
  before: string; after: string;
}
export type Baseline = Pick<Entry, "key" | "value" | "kind" | "id"> & { details: Record<string, string> };
export type Counts = Record<Kind, number>;
export const empty = (): Counts => ({ devices: 0, machines: 0, addresses: 0, prefixes: 0, services: 0 });

/** A declared service becomes an application linked to its parent, never an observed open port. */
export function prepare(rows: Entry[], site: string, prefix: string, fields: string[]) {
  const byKey = new Map<string, Entry>();
  const expected = new Map<string, Set<string>>();
  const names = new Set<string>();
  const addresses = new Map<string, Entry[]>();
  const counts = empty();
  for (const row of rows) {
    if (byKey.has(row.key)) throw Error("The NetBox list changed during pagination. Please retry.");
    if (row.kind === "services") {
      const parent = byKey.get(row.parent!);
      if (!parent) continue; // Services have no tenant of their own.
      row.value = `${row.value} on ${parent.value}`;
      row.fields.ports = row.ports!.join(", ");
    }
    const identity = [row.kind, row.network ?? "", row.value.toLowerCase()].join("|");
    if (names.has(identity)) throw Error("Duplicate asset name or address within a tenant and network. Resolve the duplicate before syncing.");
    names.add(identity);
    byKey.set(row.key, row);
    counts[row.kind]++;
    if (row.kind === "addresses" && row.parent) {
      const list = addresses.get(row.parent) ?? [];
      list.push(row);
      addresses.set(row.parent, list);
    }
    if (row.kind !== "services" && row.kind !== "prefixes") expected.set(row.key, new Set());
  }
  // A device and VM with exactly one VRF belong in that same address space.
  for (const row of byKey.values()) {
    if (row.kind === "services") {
      const ips = row.ips?.length ? row.ips.map(i => byKey.get("addresses/" + i)) : addresses.get(row.parent!) ?? [];
      for (const port of row.ports!) {
        expected.get(row.parent!)?.add(port);
        for (const ip of ips) if (ip) expected.get(ip.key)?.add(port);
      }
    } else if (row.kind === "devices" || row.kind === "machines") {
      const networks = new Set((addresses.get(row.key) ?? []).map(ip => ip.network));
      if (networks.size === 1) row.network = [...networks][0];
    }
  }
  const assets: InventoryAsset[] = [];
  const snapshot: Baseline[] = [];
  for (const e of byKey.values()) {
    const a = asset(e, site, prefix, fields);
    const parent = e.parent && byKey.get(e.parent);
    if (parent) {
      const to = asset(parent, site, prefix, fields);
      a.relations = [{ kind: e.kind === "addresses" ? "part_of" : "runs_on", to: { type: to.type, value: to.value } }];
    }
    assets.push(a);
    const details: Record<string, string> = {};
    const values = { status: e.status, network: e.network, dns: e.dns, parent: parent ? parent.value : undefined,
      ports: e.ports?.join(", "), addresses: e.ips?.map(pk => byKey.get("addresses/" + pk)?.value).filter(Boolean).sort().join(", "),
      ...e.fields, vrf: undefined, tags: e.tags.slice().sort().join(", ") };
    for (const [k, v] of Object.entries(values)) if (v) details[k] = v;
    snapshot.push({ key: e.key, value: e.value, id: e.id, kind: e.kind, details });
  }
  return { byKey, expected, assets, snapshot, counts };
}

export function changes(before: Baseline[] | undefined, next: Baseline[]) {
  const out: Difference[] = [];
  if (!before) return out;
  const old = new Map(before.map(r => [r.key, r]));
  const detail = (r: Baseline, keys = Object.keys(r.details)) =>
    keys.map(k => k + " · " + (r.details[k] ?? "—")).join("  /  ") || r.value;
  for (const row of next) {
    const previous = old.get(row.key);
    const base = { label: row.value, id: row.id, kind: row.kind };
    if (!previous) out.push({ ...base, issue: "Added", before: "—", after: detail(row) });
    else {
      const renamed = previous.value !== row.value;
      const fields = [...new Set([...Object.keys(previous.details), ...Object.keys(row.details)])]
        .filter(k => previous.details[k] !== row.details[k]);
      if (renamed || fields.length) {
        const describe = (record: Baseline) => [
          ...(renamed ? [record.value] : []),
          ...(fields.length ? [detail(record, fields)] : []),
        ].join("  /  ");
        out.push({ ...base, issue: "Changed", before: describe(previous), after: describe(row) });
      }
    }
    old.delete(row.key);
  }
  for (const row of old.values()) out.push({ label: row.value, id: row.id, kind: row.kind, issue: "Removed", before: detail(row), after: "Absent from NetBox" });
  return out;
}

// Dense hosts can exceed the host's response budget even in a batch of 100.
// Retry only that batch in halves. A single oversized asset still fails visibly.
async function observed(f: Flawtrail, customer: string, externalIds: string[]): ReturnType<Flawtrail["inventory"]["serviceStates"]> {
  try {
    return await f.inventory.serviceStates({ customer, externalIds });
  } catch (e) {
    if ((e as { code?: string }).code !== "conflict" || externalIds.length < 2) throw e;
    const mid = Math.floor(externalIds.length / 2);
    return [...await observed(f, customer, externalIds.slice(0, mid)), ...await observed(f, customer, externalIds.slice(mid))];
  }
}

export async function differences(f: Flawtrail, customer: string, prefix: string, plan: ReturnType<typeof prepare>) {
  const out: Difference[] = [];
  const comparisons: InventoryComparison[] = [];
  const keys = [...plan.expected.keys()];
  for (let i = 0; i < keys.length; i += 100) {
    const states = await observed(f, customer, keys.slice(i, i + 100).map(k => prefix + k));
    for (const s of states) {
      const key = s.externalId.slice(prefix.length);
      const row = plan.byKey.get(key);
      if (!row) continue;
      const port = s.transport + "/" + s.port;
      const declared = plan.expected.get(key)?.has(port);
      const base = { kind: row.kind, id: row.id, label: row.value };
      if (s.transport !== "tcp" && s.transport !== "udp" && s.transport !== "sctp") continue;
      const extra = s.state === "open" && !declared;
      const unavailable = declared && (s.state === "closed" || s.state === "missing");
      if (!extra && !unavailable && s.state !== "open" && s.state !== "closed") continue;
      const before = declared ? port : "Not listed";
      const after = port + " " + s.state;
      if (extra || unavailable) out.push({ ...base, issue: extra ? "Undocumented" : "Unavailable", before, after });
      comparisons.push({
        externalId: s.externalId, key: port, port: s.port, transport: s.transport,
        kind: extra ? "undocumented_port" : unavailable ? "unavailable_service" : "matching_service",
        title: extra ? "Undocumented open port" : unavailable ? "Declared service unavailable" : "Service matches declaration",
        expected: before, observed: after, status: extra || unavailable ? "open" : "resolved",
      });
    }
  }
  return { drift: out, comparisons };
}
