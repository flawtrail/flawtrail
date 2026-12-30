import { findingRef } from "@flawtrail/core";
import { ENVIRONMENT_FIELD, appliesTo, networkOf, providerName, type AssetType, type Exposure, type FactKey, type Who } from "@flawtrail/core/inventory";
import { always, and, count, type Row } from "@flawtrail/db";
import { assetFields, inventoryPolicy, type ServiceData } from "@flawtrail/db/inventory";
import type { SessionUser } from "../auth";
import { ownerOf, sharedFields, sourceNames, type OwnerOf } from "./list";

// Everything on the page of one asset. Those outside see what is shared with them: no notes, no sources, and only the
// fields that say so.

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
/** The columns of the asset that are facts, in the order they stand on its page. */
const COLUMN_FACTS: FactKey[] = ["hostname", "system", "environment", "provider", "region", "asn", "country", "os"];

export interface SaidBy {
  source: string;
  held: boolean;
  value: unknown;
  /** People and groups in it, as they are now. */
  who?: OwnerOf[];
  observedAt: string;
}
export interface FactOnPage {
  key: string;
  /** Empty for a column of the asset itself: its name is in the page's own words. */
  label: string;
  type: string;
  options: string[];
  unit: string;
  help: string;
  multiple: boolean;
  required: boolean;
  custom: boolean;
  value: unknown;
  who?: OwnerOf[];
  /** Where it comes from, and whether a person holds it there. */
  source: string;
  held: boolean;
  observedAt: string | null;
  /** What each source says, when there is more than one. */
  said: SaidBy[];
}

type Asset = Row<"InventoryAsset">;

export async function assetDetail(user: SessionUser, asset: Asset) {
  const id = asset.id;
  const inside = !user.outside;
  const [space, customer, system, defs, facts, contacts, sources, policy, shared, services, exposures, notes, findings, images, changes, certificates, dns, from, to, review, subnet] = await Promise.all([
    db.InventorySpace.where({ id: asset.spaceId }).select("id", "name", "kind").first(),
    asset.customerId ? db.Customer.where({ id: asset.customerId }).select("id", "key", "name").first() : null,
    asset.systemId ? db.System.where({ id: asset.systemId }).where(systemScope(user)).select("id", "key", "name").first() : null,
    assetFields(db),
    inside ? db.InventoryFact.where({ assetId: id }).orderBy((f) => f.observedAt.desc()).all() : [],
    db.InventoryContact.where({ assetId: id }).orderBy((c) => c.order.asc()).select("field", "name", "sourceId").include("user", (u) => u.select("id", "name")).include("group", (g) => g.select("id", "name")).all(),
    sourceNames(user),
    inventoryPolicy(db, asset.customerId),
    inside ? null : sharedFields(),
    db.InventoryService.where({ assetId: id }).orderBy([(s) => s.port.asc(), (s) => s.transport.asc()]).limit(2000).include("endpoints", (e) => e.orderBy([(x) => x.host.asc(), (x) => x.path.asc()])).all(),
    db.InventoryExposure.where({ assetId: id }).orderBy((e) => e.observedAt.desc()).all(),
    inside ? db.InventoryNote.where({ assetId: id }).orderBy((n) => n.createdAt.desc()).select("id", "serviceId", "text", "createdAt", "updatedAt", "authorId").include("author", (u) => u.select("id", "name")).all() : [],
    db.InventoryFinding.where({ assetId: id }).select("id", "serviceId", "endpointId").include("finding", (f) => always(f.select("id"))).all(),
    count(db.InventoryImage.where({ assetId: id }).where(imagesFor(user))),
    inside ? count(db.InventoryChange.where({ assetId: id })) : 0,
    db.InventoryCertificateUse.where({ assetId: id }).orderBy((u) => u.lastSeenAt.desc()).limit(500).include("certificate", (c) => always(c)).all(),
    db.InventoryDns.where({ assetId: id }).orderBy([(d) => d.type.asc(), (d) => d.value.asc()]).limit(1000).all(),
    db.InventoryRelation.where({ fromId: id }).limit(1000).all(),
    db.InventoryRelation.where({ toId: id }).limit(1000).all(),
    can(user, "inventory.review") ? count(db.InventoryProposal.where({ assetId: id, state: "open" })) : 0,
    subnetOf(user, asset),
  ]);
  // The other ends of what it is related to, those they can see.
  const others = await db.InventoryAsset.where((a) => a.id.in([...new Set([...from.map((r) => r.toId), ...to.map((r) => r.fromId)])]))
    .where(inventoryScope(user))
    .select("id", "type", "key", "name", "hostname", "exposure", "provider", "region", "lastSeenAt", "mergedIntoId")
    .all();
  const other = new Map(others.map((a) => [a.id, a]));
  const relations = [
    ...from.map((r) => ({ r, out: true, asset: other.get(r.toId) })),
    ...to.map((r) => ({ r, out: false, asset: other.get(r.fromId) })),
  ].flatMap(({ r, out, asset: a }) => (a ? [{ id: r.id, kind: r.kind, out, asset: { id: a.id, type: a.type as AssetType, key: a.key, name: a.name, hostname: a.hostname, exposure: a.exposure as Exposure, provider: providerName(a.provider), region: a.region }, source: sources.get(r.sourceId ?? "")?.name ?? "", firstSeenAt: iso(r.firstSeenAt)!, lastSeenAt: iso(r.lastSeenAt)!, endedAt: iso(r.endedAt) }] : []));
  const seen = await findingsOf(user, findings.map((f) => f.finding.id));
  const listed = findings.flatMap((l) => { const f = seen.get(l.finding.id); return f ? [{ link: l.id, serviceId: l.serviceId, endpointId: l.endpointId, ...f }] : []; });

  return {
    id,
    type: asset.type as AssetType,
    key: asset.key,
    name: asset.name,
    hostname: asset.hostname,
    names: await withPages(user, asset, namesOf(asset, facts, relations, services)),
    exposure: asset.exposure as Exposure,
    exposedVia: asset.exposedVia,
    exposures: exposures.map((e) => ({ id: e.id, level: e.level as Exposure, how: e.how, via: e.via, note: inside ? e.note : "", serviceId: e.serviceId, source: sources.get(e.sourceId)?.name ?? "", held: e.held, observedAt: iso(e.observedAt)! })),
    customer,
    network: space ? { id: space.id, name: space.name, kind: space.kind } : null,
    subnet,
    system,
    tags: asset.tags,
    inheritedTags: asset.inheritedTags,
    state: asset.state,
    registered: asset.registered,
    provider: asset.provider,
    region: asset.region,
    firstSeenAt: iso(asset.firstSeenAt),
    lastSeenAt: iso(asset.lastSeenAt),
    stale: !!asset.lastSeenAt && !!policy.types[asset.type as AssetType]?.staleDays && Date.now() - asset.lastSeenAt.getTime() > policy.types[asset.type as AssetType]!.staleDays * 86_400_000,
    revision: asset.revision,
    facts: await factsOf(asset, { defs, facts, contacts, system, sources, shared }),
    services: services.map((s) => ({
      id: s.id, port: s.port, transport: s.transport, state: s.state, name: s.name, product: s.product, version: s.version, tls: s.tls, held: s.held,
      ...(s.data as ServiceData),
      banner: inside ? (s.data as ServiceData).banner : undefined,
      source: sources.get(s.sourceId ?? "")?.name ?? "", sourceKind: sources.get(s.sourceId ?? "")?.kind ?? "",
      firstSeenAt: iso(s.firstSeenAt)!, lastSeenAt: iso(s.lastSeenAt)!,
      endpoints: s.endpoints.map((e) => ({ id: e.id, host: e.host, path: e.path, kind: e.kind, ...(e.data as { responses?: Response[]; technologies?: string[] }), firstSeenAt: iso(e.firstSeenAt)!, lastSeenAt: iso(e.lastSeenAt)! })),
    })),
    certificates: certificates.map((u) => ({
      id: u.id, serviceId: u.serviceId, sha256: u.certificate.sha256, subject: u.certificate.subject, issuer: u.certificate.issuer, names: u.certificate.names, serial: u.certificate.serial,
      notBefore: iso(u.certificate.notBefore), notAfter: iso(u.certificate.notAfter), source: sources.get(u.sourceId ?? "")?.name ?? "", firstSeenAt: iso(u.firstSeenAt)!, lastSeenAt: iso(u.lastSeenAt)!, endedAt: iso(u.endedAt),
    })),
    dns: dns.map((d) => ({ id: d.id, type: d.type, value: d.value, ttl: d.ttl, source: sources.get(d.sourceId ?? "")?.name ?? "", firstSeenAt: iso(d.firstSeenAt)!, lastSeenAt: iso(d.lastSeenAt)!, endedAt: iso(d.endedAt) })),
    relations,
    subdomains: asset.type === "domain" ? await subdomainsOf(user, asset) : [],
    notes: notes.map((n) => ({ id: n.id, serviceId: n.serviceId, text: n.text, author: n.author, mine: n.authorId === user.id, createdAt: iso(n.createdAt)!, updatedAt: iso(n.updatedAt)! })),
    findings: listed,
    counts: { images, changes, review },
    may: inventoryMay(user),
  };
}
interface Response { url?: string; protocol?: string; status?: number; reason?: string; title?: string | null; server?: string; size?: number; versions?: string[] }
export type AssetDetail = Awaited<ReturnType<typeof assetDetail>>;

/** Pictures: those outside see the ones that were shared with them. */
export const imagesFor = (user: SessionUser) => (user.outside ? { visibility: "owners" } : {});

/** The findings behind these links that this person may see. */
async function findingsOf(user: SessionUser, ids: string[]) {
  if (!ids.length) return new Map<string, never>();
  const rows = await db.Finding.where((f) => f.id.in(ids)).where(await findingScope(user)).select("id", "number", "title", "severity", "state", "status", "releasedAt").include("engagement", (e) => always(e.select("id", "code", "title"))).all();
  return new Map(rows.map((f) => [f.id, { id: f.id, ref: f.number ? findingRef(f.number, f.engagement.code) : null, title: f.title, severity: f.severity, state: f.state, status: f.releasedAt ? f.status : null, engagement: f.engagement }]));
}

/** The network it is in: the smallest that is known, or its /24. */
async function subnetOf(user: SessionUser, a: Asset): Promise<{ net: string; id: string | null; name: string } | null> {
  if (!a.ipKey || !a.ipLast) return null;
  const known = await db.InventoryAsset.where((n) => and(n.spaceId.eq(a.spaceId), n.type.eq("network"), n.ipKey.lte(a.ipKey!), n.ipLast.gte(a.ipLast!), n.id.neq(a.id), n.mergedIntoId.isNull()))
    .where(inventoryScope(user))
    .orderBy((n) => n.prefix.desc())
    .select("id", "key", "name", "prefix")
    .first();
  const v4 = a.ipKey.startsWith("4");
  const usual = a.type === "ip" ? networkOf(a.ipKey, v4 ? 24 : 64) : null;
  if (known && (!usual || known.prefix! >= usual.prefix)) return { net: known.key, id: known.id, name: known.name === known.key ? "" : known.name };
  if (!usual) return null;
  return { net: usual.text, id: null, name: "" };
}

async function subdomainsOf(user: SessionUser, a: Asset) {
  const rows = await db.InventoryAsset.where(inventoryScope(user))
    .where((d) => and(d.spaceId.eq(a.spaceId), d.type.eq("domain"), d.registered.eq(a.registered), d.id.neq(a.id), d.mergedIntoId.isNull(), d.state.eq("active")))
    .orderBy((d) => d.key.asc())
    .limit(2000)
    .select("id", "key", "exposure", "lastSeenAt")
    .all();
  // Below this one, not only beside it under the same registered name.
  return rows.filter((d) => d.key.endsWith(`.${a.key}`)).map((d) => ({ ...d, exposure: d.exposure as Exposure, lastSeenAt: iso(d.lastSeenAt) }));
}

interface NameOnPage {
  name: string;
  /** Its own page, when it is a domain in the inventory. */
  id: string | null;
  how: ("dns" | "endpoint" | "reported")[];
  ports: string[];
  lastSeenAt: string | null;
}
/** Every name that leads to an address, once, with how that is known. */
function namesOf(asset: Asset, facts: Row<"InventoryFact">[], relations: { kind: string; out: boolean; asset: { id: string; type: string; key: string }; lastSeenAt: string; endedAt: string | null }[], services: { port: number; transport: string; endpoints: { host: string; lastSeenAt: Date }[] }[]): NameOnPage[] {
  if (asset.type === "domain" || asset.type === "network") return [];
  const out = new Map<string, NameOnPage>();
  const add = (name: string, how: NameOnPage["how"][number], at: string | null, id: string | null = null, port = "") => {
    const n = out.get(name) ?? { name, id: null, how: [], ports: [], lastSeenAt: null };
    if (!n.how.includes(how)) n.how.push(how);
    if (port && !n.ports.includes(port)) n.ports.push(port);
    out.set(name, { ...n, id: n.id ?? id, lastSeenAt: !n.lastSeenAt || (at && at > n.lastSeenAt) ? at : n.lastSeenAt });
  };
  for (const r of relations) if (!r.out && r.asset.type === "domain" && !r.endedAt) add(r.asset.key, "dns", r.lastSeenAt, r.asset.id);
  for (const s of services) for (const e of s.endpoints) if (e.host && e.host !== asset.key) add(e.host, "endpoint", iso(e.lastSeenAt), null, `${s.port}/${s.transport}`);
  if (asset.hostname) add(asset.hostname, "reported", iso(asset.lastSeenAt));
  for (const f of facts) if (f.field === "names") for (const n of f.value as string[]) add(n, "reported", iso(f.observedAt));
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Those that have a page of their own, whatever they were found by. */
async function withPages(user: SessionUser, asset: Asset, names: NameOnPage[]): Promise<NameOnPage[]> {
  const unknown = names.filter((n) => !n.id).map((n) => n.name);
  if (!unknown.length) return names;
  const pages = await db.InventoryAsset.where(inventoryScope(user)).where((d) => and(d.customerId.eq(asset.customerId), d.type.eq("domain"), d.key.in(unknown), d.mergedIntoId.isNull())).select("id", "key").all();
  return names.map((n) => ({ ...n, id: n.id ?? pages.find((p) => p.key === n.name)?.id ?? null }));
}

type Contact = { field: string; name: string; sourceId: string | null; user: { id: string; name: string } | null; group: { id: string; name: string } | null };
async function factsOf(
  asset: Asset,
  { defs, facts, contacts, system, sources, shared }: { defs: Awaited<ReturnType<typeof assetFields>>; facts: Row<"InventoryFact">[]; contacts: Contact[]; system: { id: string; key: string; name: string } | null; sources: Map<string, { name: string }>; shared: Set<string> | null },
): Promise<FactOnPage[]> {
  const winners = (asset.winners ?? {}) as Record<string, { source?: string; at?: string; held?: boolean } | undefined>;
  const people = await peopleIn(facts);
  const systems = new Map((await db.System.where((s) => s.id.in(facts.filter((f) => f.field === "system").map((f) => String(f.value)))).select("id", "name").all()).map((s) => [s.id, s.name]));
  const said = (key: string, isPeople: boolean): SaidBy[] => {
    const all = facts.filter((f) => f.field === key);
    return all.map((f) => ({ source: sources.get(f.sourceId)?.name ?? "", held: f.held, value: key === "system" ? (systems.get(String(f.value)) ?? "") : f.value, ...(isPeople && { who: (Array.isArray(f.value) ? f.value : [f.value]).map((w) => people(w as Who)) }), observedAt: iso(f.observedAt)! }));
  };
  const of = (key: string) => ({ source: sources.get(winners[key]?.source ?? "")?.name ?? "", held: !!facts.find((f) => f.field === key && f.held), observedAt: winners[key]?.at ?? null });
  const columns: FactOnPage[] = COLUMN_FACTS.filter((k) => k !== "environment" || !defs.some((d) => d.key === ENVIRONMENT_FIELD)).map((key) => ({
    key, label: "", type: key === "system" ? "system" : key === "asn" ? "asn" : "text", options: [], unit: "", help: "", multiple: false, required: false, custom: false,
    value: key === "system" ? system : key === "provider" ? (asset.provider ? providerName(asset.provider) : "") : key === "asn" ? (asset.asn ? { asn: asset.asn, name: asset.asnName } : null) : asset[key as "hostname"],
    ...of(key), said: said(key, false),
  }));
  const custom: FactOnPage[] = defs
    .filter((d) => appliesTo(d, asset.type as AssetType) && (!shared || d.shared))
    .map((d) => {
      const who = d.type === "person" || d.type === "group";
      return {
        key: d.key, label: d.label, type: d.type, options: d.options, unit: d.unit, help: d.help, multiple: d.multiple, required: d.required, custom: true,
        value: d.key === ENVIRONMENT_FIELD ? asset.environment : who ? null : ((asset.fields as Record<string, unknown>)[d.key] ?? null),
        ...(who && { who: contacts.filter((c) => c.field === d.key).map(ownerOf) }),
        ...of(d.key), said: said(d.key, who),
      };
    });
  return [...columns, ...custom];
}

/** Finds the people and groups in facts, so that a page says their names. */
async function peopleIn(facts: Row<"InventoryFact">[]): Promise<(w: Who) => OwnerOf> {
  const all = facts.flatMap((f) => (Array.isArray(f.value) ? f.value : [f.value])).filter((v): v is Record<string, string> => !!v && typeof v === "object");
  const [users, groups] = await Promise.all([
    db.User.where((u) => u.id.in(all.flatMap((w) => (w.user ? [w.user] : [])))).select("id", "name").all(),
    db.Group.where((g) => g.id.in(all.flatMap((w) => (w.group ? [w.group] : [])))).select("id", "name").all(),
  ]);
  return (w) => {
    if ("user" in w) return { id: w.user, name: users.find((u) => u.id === w.user)?.name ?? "", kind: "human" };
    if ("group" in w) return { id: w.group, name: groups.find((g) => g.id === w.group)?.name ?? "", kind: "group" };
    return { id: "", name: w.name, kind: "" };
  };
}
