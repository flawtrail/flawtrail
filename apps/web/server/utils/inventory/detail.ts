import { routeSummary, type EndpointData, ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, appliesTo, networkOf, providerName, typePolicy, type AssetField, type AssetType, type Exposure, type FactKey, type Who } from "@flawtrail/core/inventory";
import { always, and, count, sql, type Row } from "@flawtrail/db";
import { inventoryPolicy, type ServiceData } from "@flawtrail/db/inventory";
import type { SessionUser } from "../auth";
import { lookupsFor } from "../plugins/inventory";
import { relationshipScope } from "./relationships";
import { findingsOf } from "./findings";
import { imagesFor } from "./images";
import { isOld, ownerOf, sourceNames, type OwnerOf } from "./list";
import { reviewable } from "./review";
import { whoIn } from "./who";

// Everything on the page of one asset. Those outside see what is shared with them: no notes, no sources, and only the
// fields that say so.

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
/** The columns of the asset that are facts, in the order they stand on its page. The environment is one of the fields. */
const COLUMN_FACTS: FactKey[] = ["hostname", "system", "provider", "region", "asn", "country", "os"];

export interface SaidBy {
  id: string;
  source: string;
  held: boolean;
  value: unknown;
  /** People and groups in it, as they are now. */
  who?: OwnerOf[];
  observedAt: string;
  /** The source hasn't said so for longer than its own setting allows. */
  old: boolean;
  /** Why it is the one that counts. Empty: it isn't. */
  counts: "" | "held" | "leads" | "newest" | "only";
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
  /** A list can be narrowed by it. */
  filterable: boolean;
  value: unknown;
  who?: OwnerOf[];
  /** Where it comes from, and whether a person holds it there. */
  source: string;
  held: boolean;
  observedAt: string | null;
  old: boolean;
  /** What each source says, the one that counts first. */
  said: SaidBy[];
}

type Asset = Row<"InventoryAsset">;

export async function assetDetail(user: SessionUser, asset: Asset) {
  const id = asset.id;
  const inside = !user.outside;
  const [space, customer, system, facts, contacts, sources, policy, seen, services, exposures, notes, findings, images, changes, certificates, dns, from, to, review, subnet] = await Promise.all([
    db.InventorySpace.where({ id: asset.spaceId }).select("id", "name", "kind").first(),
    asset.customerId ? db.Customer.where({ id: asset.customerId }).select("id", "key", "name").first() : null,
    asset.systemId ? db.System.where({ id: asset.systemId }).where(systemScope(user.inventory?.through ?? user)).select("id", "key", "name").first() : null,
    inside ? db.InventoryFact.where({ assetId: id }).orderBy((f) => f.observedAt.desc()).all() : [],
    db.InventoryContact.where({ assetId: id }).orderBy((c) => c.order.asc()).select("field", "name", "sourceId").include("user", (u) => u.select("id", "name")).include("group", (g) => g.select("id", "name")).all(),
    sourceNames(user),
    inventoryPolicy(db, asset.customerId),
    listRules(user, asset.customerId),
    db.InventoryService.where({ assetId: id }).orderBy([(s) => s.port.asc(), (s) => s.transport.asc()]).limit(2000).include("endpoints", (e) => e.orderBy([(x) => x.host.asc(), (x) => x.path.asc(), (x) => x.method.asc()])).all(),
    db.InventoryExposure.where({ assetId: id }).orderBy((e) => e.observedAt.desc()).all(),
    inside ? db.InventoryNote.where({ assetId: id }).orderBy((n) => n.createdAt.desc()).select("id", "serviceId", "text", "createdAt", "updatedAt", "authorId").include("author", (u) => u.select("id", "name")).all() : [],
    db.InventoryFinding.where({ assetId: id }).select("id", "serviceId", "endpointId").include("finding", (f) => always(f.select("id"))).all(),
    count(db.InventoryImage.where({ assetId: id }).where(imagesFor(user))),
    inside ? count(db.InventoryChange.where({ assetId: id })) : 0,
    db.InventoryCertificateUse.where({ assetId: id }).orderBy((u) => u.lastSeenAt.desc()).limit(500).include("certificate", (c) => always(c)).all(),
    db.InventoryDns.where({ assetId: id }).orderBy([(d) => d.type.asc(), (d) => d.value.asc()]).limit(1000).all(),
    db.InventoryRelation.where({ fromId: id }).limit(1000).select("id", "fromId", "toId", "kind", "sourceId", "firstSeenAt", "lastSeenAt", "endedAt").all(),
    db.InventoryRelation.where({ toId: id }).limit(1000).select("id", "fromId", "toId", "kind", "sourceId", "firstSeenAt", "lastSeenAt", "endedAt").all(),
    inventoryMay(user).review ? count(db.InventoryProposal.where({ assetId: id }).where(await reviewable(user, asset.customerId))) : 0,
    subnetOf(user, asset),
  ]);
  const [port, page] = [typePolicy(policy, "service"), typePolicy(policy, "endpoint")];
  const [observations] = inside && typePolicy(policy, asset.type as AssetType).shown ? await db.rows(sql`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE s.status IN ('open', 'acknowledged'))::int AS active
    FROM "InventoryExternal" e JOIN "InventorySignal" s ON s."externalId" = e.id
    WHERE e."assetId" = ${id} AND e.scope = ${asset.customerId ?? "own"}
      AND (${port.shown}::boolean OR s.port IS NULL)
  `, { total: "int", active: "int" }) : [];
  // The other ends of what it is related to, those they can see.
  const others = await db.InventoryAsset.where((a) => a.id.in([...new Set([...from.map((r) => r.toId), ...to.map((r) => r.fromId)])]))
    .where(relationshipScope(user, asset.customerId, policy))
    .select("id", "type", "key", "name", "hostname", "exposure", "provider", "region", "lastSeenAt", "mergedIntoId")
    .all();
  const other = new Map(others.map((a) => [a.id, a]));
  const relations = [
    ...from.map((r) => ({ r, out: true, asset: other.get(r.toId) })),
    ...to.map((r) => ({ r, out: false, asset: other.get(r.fromId) })),
  ].flatMap(({ r, out, asset: a }) => (a ? [{ id: r.id, kind: r.kind, out, asset: { id: a.id, type: a.type as AssetType, key: a.key, name: a.name, hostname: a.hostname, exposure: a.exposure as Exposure, provider: providerName(a.provider), region: a.region }, source: sources.get(r.sourceId ?? "")?.name ?? "", firstSeenAt: iso(r.firstSeenAt)!, lastSeenAt: iso(r.lastSeenAt)!, endedAt: iso(r.endedAt) }] : []));
  const theirs = await findingsOf(user, findings.map((f) => f.finding.id));
  const listed = findings.flatMap((l) => { const f = theirs.get(l.finding.id); return f ? [{ link: l.id, serviceId: l.serviceId, endpointId: l.endpointId, ...f }] : []; });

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
    stale: isOld(asset.lastSeenAt, typePolicy(policy, asset.type as AssetType).staleDays),
    /** The settings leave these out for every asset. */
    without: { services: !port.shown, endpoints: !page.shown },
    revision: asset.revision,
    facts: await factsOf(user, asset, { defs: [...seen.fields.values()], facts, contacts, system, sources, order: typePolicy(policy, asset.type as AssetType).details }),
    services: (port.shown ? services : []).map((s) => ({
      id: s.id, port: s.port, transport: s.transport, state: s.state, name: s.name, product: s.product, version: s.version, tls: s.tls, held: s.held,
      ...(s.data as ServiceData),
      banner: inside ? (s.data as ServiceData).banner : undefined,
      source: sources.get(s.sourceId ?? "")?.name ?? "", sourceKind: sources.get(s.sourceId ?? "")?.kind ?? "",
      firstSeenAt: iso(s.firstSeenAt)!, lastSeenAt: iso(s.lastSeenAt)!, stale: isOld(s.lastSeenAt, port.staleDays),
      endpoints: (page.shown ? s.endpoints : []).map((e) => {
        const data = e.data as EndpointData;
        const internal = inside && user.kind === "human" && !user.tokenId;
        return {
          id: e.id, host: e.host, path: e.path, kind: e.kind, ...routeSummary(data),
          ...(e.method && { method: e.method, routeSource: internal ? sources.get(e.sourceId ?? "")?.name : undefined,
            revision: internal ? data.revision : undefined, reportedAt: data.reportedAt,
            hasSchema: internal && !!data.schemaVersion, hasSample: internal && inventoryMay(user).originals && !!data.responseSample }),
          firstSeenAt: iso(e.firstSeenAt)!, lastSeenAt: iso(e.lastSeenAt)!, stale: isOld(e.lastSeenAt, page.staleDays),
        };
      }),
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
    counts: { images, changes, review, observations: observations?.active ?? 0, hasObservations: !!observations?.total },
    may: inventoryMay(user),
    /** The plugins that may look it up: their buttons are on its page. */
    plugins: inventoryMay(user).edit ? await lookupsFor(asset) : [],
    /** Those that nobody gave this customer yet, for somebody who can. */
    ungiven: inventoryMay(user).edit && inventoryMay(user).manage ? await lookupsFor(asset, { given: false }) : [],
  };
}
export type AssetDetail = Awaited<ReturnType<typeof assetDetail>>;

/** The network it is in: the smallest that is known, or its /24. */
export async function subnetOf(user: SessionUser, a: Asset): Promise<{ net: string; id: string | null; name: string } | null> {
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
  for (const r of relations) if (r.kind === "resolves_to" && !r.out && r.asset.type === "domain" && !r.endedAt) add(r.asset.key, "dns", r.lastSeenAt, r.asset.id);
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
  user: SessionUser,
  asset: Asset,
  { defs, facts, contacts, system, sources, order }: { defs: AssetField[]; facts: Row<"InventoryFact">[]; contacts: Contact[]; system: { id: string; key: string; name: string } | null; sources: Map<string, { name: string; staleDays: number; leads: string[] }>; order: string[] },
): Promise<FactOnPage[]> {
  const winners = (asset.winners ?? {}) as Record<string, { source?: string; at?: string; held?: boolean } | undefined>;
  const people = await whoIn(facts.map((f) => f.value));
  const systems = new Map((await db.System.where(systemScope(user.inventory?.through ?? user)).where((s) => s.id.in(facts.filter((f) => f.field === "system").map((f) => String(f.value)))).select("id", "name").all()).map((s) => [s.id, s.name]));
  const said = (key: string, isPeople: boolean): SaidBy[] => {
    const all = facts.filter((f) => f.field === key).sort((a, b) => Number(b.sourceId === winners[key]?.source) - Number(a.sourceId === winners[key]?.source));
    const why = (f: (typeof all)[number]): SaidBy["counts"] => (f.sourceId !== winners[key]?.source ? "" : f.held ? "held" : all.length === 1 ? "only" : sources.get(f.sourceId)?.leads.includes(key) ? "leads" : "newest");
    return all.map((f) => ({ id: f.id, counts: why(f), source: sources.get(f.sourceId)?.name ?? "", held: f.held, value: key === "system" ? (systems.get(String(f.value)) ?? "") : key === "provider" ? providerName(String(f.value)) : f.value, ...(isPeople && { who: (Array.isArray(f.value) ? f.value : [f.value]).map((w) => people(w as Who)) }), observedAt: iso(f.observedAt)!, old: isOld(f.observedAt, sources.get(f.sourceId)?.staleDays ?? 0) }));
  };
  const old = (w: { source?: string; at?: string } | undefined) => !!w?.at && isOld(new Date(w.at), sources.get(w.source ?? "")?.staleDays ?? 0);
  const of = (key: string) => ({ source: sources.get(winners[key]?.source ?? "")?.name ?? "", held: !!facts.find((f) => f.field === key && f.held), observedAt: winners[key]?.at ?? null, old: old(winners[key]) });
  const columns: FactOnPage[] = COLUMN_FACTS.map((key) => ({
    key, label: "", type: key === "system" ? "system" : key === "asn" ? "asn" : "text", options: [], unit: "", help: "", multiple: false, required: false, custom: false, filterable: true,
    value: key === "system" ? system : key === "provider" ? (asset.provider ? providerName(asset.provider) : "") : key === "asn" ? (asset.asn ? { asn: asset.asn, name: asset.asnName } : null) : asset[key as "hostname"],
    ...of(key), said: said(key, false),
  }));
  const custom: FactOnPage[] = defs
    .filter((d) => appliesTo(d, asset.type as AssetType))
    .map((d) => {
      const who = d.type === "person" || d.type === "group";
      return {
        key: d.key, label: d.label, type: d.type, options: d.options, unit: d.unit, help: d.help, multiple: d.multiple, required: d.required, custom: true, filterable: d.filterable,
        value: d.key === ENVIRONMENT_FIELD ? asset.environment : who ? null : ((asset.fields as Record<string, unknown>)[d.key] ?? null),
        ...(who && { who: contacts.filter((c) => c.field === d.key).map(ownerOf) }),
        ...of(d.key), said: said(d.key, who),
      };
    });
  // As the settings say, then who answers for it, then the rest.
  const first = [...order, "system", OWNER_FIELD, TEAM_FIELD];
  const place = (key: string) => { const i = first.indexOf(key); return i < 0 ? first.length : i; };
  return [...columns, ...custom].sort((a, b) => place(a.key) - place(b.key));
}
