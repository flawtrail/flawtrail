import {
  ENGAGEMENT_GIVES, FINDING_GIVES, assetSchema, canonical, engagementGivesSchema, placesIn, reaches, sameValue,
  type AssetReport, type AssetType, type Gives, type Place, type ProposalReason,
} from "@flawtrail/core/inventory";
import { and, or } from "@prisma/orm-postgres/orm-client";
import type { Db, Row } from "../client";
import { newId } from "../ids";
import { everything } from "../query";
import { sql } from "../sql";
import { keptIn, liveOf, matchTargets, targetOf } from "./enrich";
import { InventoryError, portName, sha, takeIn, type Taken } from "./intake";
import { assetFields, inventoryPolicy, sourceFor, type Source } from "./policy";
import { put } from "./put";

// What findings and engagements give to the inventory. Both are off until an administrator turns them on, and an engagement
// can give less than the settings allow, never more. They are asked about each time: when somebody sends something, when a
// finding is approved, and again when somebody decides about what was suggested then.
//
// Nothing is read out of what somebody wrote. And what came out of the inventory doesn't go back in as if somebody had seen it.

export type Giver = "finding" | "engagement";
export interface Giving extends Gives {
  /** Why nothing may be given. */
  why: "" | "off" | "customer" | "engagement" | "locked";
}
type EngagementRules = Pick<Row<"Engagement">, "customerId" | "lock" | "gives">;

export async function givingOf(db: Db, from: Giver, e: EngagementRules): Promise<Giving> {
  const policy = await inventoryPolicy(db, e.customerId);
  const all = from === "finding" ? policy.findings : policy.engagements;
  const own = engagementGivesSchema.catch({ findings: false, engagement: false, fields: [] }).parse(e.gives);
  const can = from === "finding" ? new Set<string>(FINDING_GIVES) : new Set<string>([...ENGAGEMENT_GIVES, ...(await assetFields(db)).map((f) => f.key)]);
  const why = all.mode === "off" ? "off" : all.customers.length && !reaches(all.customers, e.customerId) ? "customer" : e.lock ? "locked" : !(from === "finding" ? own.findings : own.engagement) ? "engagement" : "";
  return { ...all, mode: why ? "off" : all.mode, why, fields: all.fields.filter((f) => can.has(f) && (!own.fields.length || own.fields.includes(f))) };
}

/** A finding that somebody approved, and that still holds. What an agent handed in isn't one before that. */
export function findingHolds(f: Pick<Row<"Finding">, "state" | "status" | "releasedAt">, g: Giving): boolean {
  if (g.mode === "off" || f.status === "false_positive") return false;
  return f.releasedAt ? g.states.length > 0 : f.state === "ready" && g.states.includes("ready");
}

/** An engagement that is under way or done. What stands in a plan isn't confirmed by anybody yet. */
export const engagementHolds = (e: Pick<Row<"Engagement">, "status">): boolean => e.status !== "planned" && e.status !== "cancelled";

export const giverSource = (db: Db, from: Giver): Promise<Source> => (from === "finding" ? sourceFor(db, "finding", "findings", "Findings") : sourceFor(db, "engagement", "engagements", "Engagements"));

// ── What was taken from the inventory ──

/** "<field> <value>" of all that this engagement ever took over about an asset. What somebody corrected there is their own. */
async function takenBy(db: Db, engagementId: string, assetIds: readonly string[]): Promise<Map<string, Set<string>>> {
  const rows = assetIds.length ? await db.InventorySnapshot.where((s) => and(s.engagementId.eq(engagementId), s.kind.eq("taken"), s.assetId.in([...assetIds]))).select("assetId", "field", "value").all() : [];
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    const about = out.get(r.assetId!) ?? new Set<string>();
    about.add(canonical([r.field, r.value]));
    if (r.field === "tags" && Array.isArray(r.value)) for (const t of r.value) about.add(tagTaken(String(t)));
    out.set(r.assetId!, about);
  }
  return out;
}
const tagTaken = (tag: string) => canonical(["tag", tag.toLowerCase()]);
/** What isn't a copy of what the inventory said: of tags, those among them. Nothing when all of it is. */
const notCopied = (taken: Set<string> | undefined, field: string, value: unknown): unknown => {
  if (taken?.has(canonical([field, value]))) return undefined;
  if (field !== "tags" || !Array.isArray(value)) return value;
  const own = value.filter((t) => !taken?.has(tagTaken(String(t))));
  return own.length ? own : undefined;
};

// ── What a finding can say ──

export interface GivenService {
  port: number;
  transport: "tcp" | "udp" | "sctp";
  product?: string;
  version?: string;
}
/** What somebody chose to send about one asset. */
export interface Given {
  assetId: string;
  values: Record<string, unknown>;
  service?: GivenService;
}
export interface GivenNew {
  type: AssetType;
  value: string;
  hostname?: string;
  network?: string;
}

export interface Suggestion {
  field: string;
  value: unknown;
  /** What counts there now. */
  now: unknown;
}
export interface Suggested {
  asset: Row<"InventoryAsset">;
  /** Its services that this finding is about, to say more of. */
  services: Row<"InventoryService">[];
  values: Suggestion[];
  /** Ports that the finding names, and that aren't known to be open there. */
  ports: { port: number; transport: "tcp" }[];
}
export interface FromFinding {
  assets: Suggested[];
  /** Exact addresses that the finding names, and that aren't here. */
  fresh: { type: AssetType; value: string; hostname?: string }[];
}

export async function suggestedBy(db: Db, f: Pick<Row<"Finding">, "id" | "engagementId" | "systemId" | "affected" | "tags">, g: Giving, customerId: string | null): Promise<FromFinding> {
  const links = await db.InventoryFinding.where({ findingId: f.id }).select("assetId", "serviceId").all();
  const ids = [...new Set(links.map((l) => l.assetId))];
  const [assets, services, taken] = await Promise.all([
    ids.length ? db.InventoryAsset.where({ customerId, mergedIntoId: null }).where((a) => and(a.id.in(ids), a.state.neq("archived"))).orderBy((a) => a.key.asc()).all() : [],
    ids.length ? db.InventoryService.where((s) => s.assetId.in(ids)).orderBy((s) => s.port.asc()).all() : [],
    takenBy(db, f.engagementId, ids),
  ]);
  const allowed = new Set(g.fields);
  const lines = f.affected.map((line) => placesIn(line));
  const everyName = new Set(lines.flat().filter((p) => p.kind === "domain").map((p) => p.key));
  const isAt = (a: Row<"InventoryAsset">, p: Place) => p.key === a.key || (p.kind === "domain" && [a.hostname.toLowerCase(), ...a.names.split(" ")].includes(p.key));

  const out: Suggested[] = [];
  for (const a of assets) {
    if (!g.types.includes(a.type as AssetType)) continue;
    const here = lines.filter((line) => line.some((p) => isAt(a, p)));
    const values: Suggestion[] = [];
    const say = (field: string, value: unknown, now: unknown) => {
      if (allowed.has(field) && !sameValue(value, now) && !taken.get(a.id)?.has(canonical([field, value]))) values.push({ field, value, now });
    };
    if (a.type === "ip" || a.type === "host" || a.type === "device") {
      // The name beside the address, or the only one there is.
      const beside = [...here.flat(), ...(assets.length === 1 && everyName.size === 1 ? lines.flat() : [])].find((p) => p.kind === "domain" && !isAt(a, p));
      if (beside) say("hostname", beside.key, a.hostname);
    }
    if (f.systemId) say("system", f.systemId, a.systemId);
    const have = new Set([...a.tags, ...a.inheritedTags].map((t) => t.toLowerCase()));
    const tags = notCopied(taken.get(a.id), "tags", f.tags.filter((t) => !have.has(t.toLowerCase())));
    if (Array.isArray(tags) && tags.length) say("tags", tags, a.tags);
    const open = new Set(services.filter((s) => s.assetId === a.id && s.state === "open").map(portName));
    const named = here.flat().filter((p) => isAt(a, p) && p.port !== null).map((p) => p.port!);
    out.push({
      asset: a,
      services: allowed.has("software") ? services.filter((s) => links.some((l) => l.serviceId === s.id && l.assetId === a.id)) : [],
      values,
      ports: allowed.has("software") && a.type !== "domain" && a.type !== "network" ? [...new Set(named)].filter((p) => !open.has(`${p}/tcp`)).map((port) => ({ port, transport: "tcp" as const })) : [],
    });
  }
  return { assets: out, fresh: g.creates ? await notHere(db, lines, g, customerId) : [] };
}

async function notHere(db: Db, lines: Place[][], g: Giving, customerId: string | null): Promise<FromFinding["fresh"]> {
  const said = lines.flat().filter((p) => g.types.includes(p.kind as AssetType));
  const keys = [...new Set(said.map((p) => p.key))].slice(0, 200);
  if (!keys.length) return [];
  const known = await db.InventoryAsset.where({ customerId }).where((a) => or(a.key.in(keys), a.hostname.in(keys))).select("key", "hostname").all();
  const have = new Set(known.flatMap((a) => [a.key, a.hostname]));
  return keys.filter((k) => !have.has(k)).map((value) => {
    const line = lines.find((l) => l.some((p) => p.key === value))!;
    const type = line.find((p) => p.key === value)!.kind as AssetType;
    const names = line.filter((p) => p.kind === "domain");
    return { type, value, ...(type === "ip" && names.length === 1 && g.fields.includes("hostname") && { hostname: names[0]!.key }) };
  });
}

// ── Sending it ──

export interface Sending {
  from: Giver;
  giving: Giving;
  engagement: Pick<Row<"Engagement">, "id" | "customerId">;
  finding?: Pick<Row<"Finding">, "id" | "updatedAt">;
  byId: string | null;
  /** When it was seen, or when somebody says so now. */
  at?: Date;
  /** This person decides about the inventory anyway. Then it doesn't wait for anybody. */
  approved?: boolean;
  preview?: boolean;
}
export interface Sent extends Taken {
  /** Came from the inventory in the first place, and nobody changed it since. */
  copied: { assetId: string; field: string }[];
}

interface Said {
  values: Record<string, unknown>;
  fields: Record<string, unknown>;
  service?: GivenService;
}
/** What a report has a place of its own for. */
const NAMED = ["hostname", "system", "tags", "environment"];

/** Would take the place of something else that is there. The settings can't let that through: somebody looks at it. */
const replaces = (value: unknown, now: unknown) => now !== null && now !== undefined && now !== "" && !sameValue(value, now);

/** A report names a person as a source does. */
const asReported = (v: unknown): unknown => (Array.isArray(v) ? v.map((x) => (x && typeof x === "object" && "user" in x ? { person: (x as { user: string }).user } : x && typeof x === "object" && "name" in x ? (x as { name: string }).name : x)) : v);
/** Takes in what somebody chose, or what the settings let through by themselves. Throws an InventoryError for what may not be given. */
export async function give(db: Db, s: Sending, given: readonly Given[], fresh: readonly GivenNew[] = []): Promise<Sent> {
  const { giving: g, engagement: e } = s;
  if (g.mode === "off") throw new InventoryError("Nothing may be sent to the inventory from here.");
  if (fresh.length && !g.creates) throw new InventoryError("New assets may not be suggested from here.");
  const ids = [...new Set(given.map((x) => x.assetId))];
  const [assets, services, taken, source] = await Promise.all([
    ids.length ? db.InventoryAsset.where({ customerId: e.customerId, mergedIntoId: null }).where((a) => a.id.in(ids)).include("space", (x) => x.select("name", "kind")).all() : [],
    ids.length ? db.InventoryService.where((x) => x.assetId.in(ids)).select("assetId", "port", "transport", "product", "version", "state").all() : [],
    takenBy(db, e.id, ids),
    giverSource(db, s.from),
  ]);
  const live = await nowOf(db, assets);
  const byId = new Map(assets.map((a) => [a.id, a]));
  const allowed = new Set(g.fields);
  const copied: Sent["copied"] = [];
  const reports: AssetReport[] = [];
  const others: AssetReport[] = [];
  for (const x of given) {
    const a = byId.get(x.assetId);
    if (!a) throw new InventoryError("That asset isn't there any more.");
    if (!g.types.includes(a.type as AssetType)) throw new InventoryError("Nothing may be sent about this kind of asset.");
    const now = Object.fromEntries((live.get(a.id) ?? []).map((l) => [l.field, l.value]));
    const calm: Said = { values: {}, fields: {} };
    const clash: Said = { values: {}, fields: {} };
    for (const [field, value] of Object.entries(x.values)) {
      if (!allowed.has(field)) throw new InventoryError(`${field} may not be sent from here.`);
      const own = notCopied(taken.get(a.id), field, value);
      if (own === undefined) copied.push({ assetId: a.id, field });
      else (field !== "tags" && replaces(value, now[field]) ? clash : calm)[NAMED.includes(field) ? "values" : "fields"][field] = asReported(own);
    }
    if (x.service && !allowed.has("software")) throw new InventoryError("Services and versions may not be sent from here.");
    if (x.service) {
      const { port, transport, product, version } = x.service;
      const there = services.find((v) => v.assetId === a.id && v.port === port && v.transport === transport);
      // A port that was found closed since isn't open again because a finding names it.
      const clashes = (there && there.state !== "open") || (product && replaces(product, there?.product)) || (version && replaces(version, there?.version));
      (clashes ? clash : calm).service = x.service;
    }
    for (const [said, list] of [[calm, reports], [clash, others]] as const) {
      if (!said.service && !Object.keys(said.values).length && !Object.keys(said.fields).length) continue;
      const about = { type: a.type, value: a.key, seen: false, ...(a.space && a.space.kind !== "public" && { network: a.space.name }) };
      list.push(assetSchema.parse({ ...about, ...said.values, ...(Object.keys(said.fields).length && { fields: said.fields }), ...(said.service && { services: [{ ...said.service, state: "open" }] }) }) as AssetReport);
    }
  }
  for (const n of fresh) {
    if (!g.types.includes(n.type)) throw new InventoryError("Nothing may be sent about this kind of asset.");
    reports.push(assetSchema.parse({ ...n, seen: false }) as AssetReport);
  }
  const deliver = (assets: AssetReport[], mode: "auto" | "review") =>
    takeIn(db, {
      // What it may do is what the settings say about findings and engagements, not what they say about sources.
      source: { ...source, may: { ...source.may, customers: ["*"], types: [], creates: g.creates ? "review" : "never", sees: mode, tags: mode, exposure: "never", fields: {}, others: mode, leads: [] } },
      customerId: e.customerId,
      assets,
      byId: s.byId,
      observedAt: s.at ?? new Date(),
      origin: { engagementId: e.id, ...(s.finding && { findingId: s.finding.id, revision: s.finding.updatedAt.toISOString() }) },
      ...(s.approved && { approved: true }),
      ...(s.preview && { preview: true, explain: true }),
    });
  const first = await deliver(reports, g.mode === "auto" ? "auto" : "review");
  if (!others.length) return { ...first, copied };
  const second = await deliver(others, "review");
  const counts = Object.fromEntries(Object.entries(first.counts).map(([k, n]) => [k, n + second.counts[k as keyof Taken["counts"]]])) as unknown as Taken["counts"];
  return { ...first, counts, results: [...first.results, ...second.results], would: [...(first.would ?? []), ...(second.would ?? [])], copied };
}

/** What an approved finding says by itself, as far as the settings go: at once, or for somebody to decide. */
export async function giveByItself(db: Db, findingId: string): Promise<Sent | null> {
  const f = await db.Finding.where({ id: findingId }).include("engagement", (e) => e.select("id", "customerId", "lock", "gives")).first();
  if (!f?.engagement) return null;
  const g = await givingOf(db, "finding", f.engagement);
  if (!findingHolds(f, g)) return null;
  const said = await suggestedBy(db, f, g, f.engagement.customerId);
  const given = said.assets.flatMap((a): Given[] => {
    const values = Object.fromEntries(a.values.map((v) => [v.field, v.value]));
    const [first, ...more] = a.ports;
    return [...(a.values.length || first ? [{ assetId: a.asset.id, values, ...(first && { service: first }) }] : []), ...more.map((service) => ({ assetId: a.asset.id, values: {}, service }))];
  });
  if (!given.length && !said.fresh.length) return null;
  return give(db, { from: "finding", giving: g, engagement: f.engagement, finding: f, byId: null, at: f.releasedAt ?? f.updatedAt }, given, said.fresh);
}

// ── What an engagement can say ──

export interface FromTarget {
  target: string;
  asset: Row<"InventoryAsset">;
  values: Suggestion[];
}
/** What somebody corrected about the targets in scope, and the systems they put them in. Not what came from the inventory. */
export async function saidInScope(db: Db, e: Pick<Row<"Engagement">, "id" | "customerId">, g: Giving): Promise<FromTarget[]> {
  const [scope, kept] = await Promise.all([db.ScopeItem.where({ engagementId: e.id }).orderBy((s) => s.order.asc()).all(), keptIn(db, e.id)]);
  const targets = scope.filter((t) => t.inScope && (t.systemId || kept.get(targetOf(t))?.some((k) => k.written)));
  const [matches, taken] = await Promise.all([matchTargets(db, { customerId: e.customerId, may: everything, scope, targets }), takenBy(db, e.id, [...new Set([...kept.values()].flat().flatMap((k) => k.taken?.assetId ?? k.written?.assetId ?? []))])]);
  const out = new Map<string, FromTarget>();
  for (const t of targets) {
    const target = targetOf(t);
    const match = matches.get(target);
    if (!match || !("assets" in match)) continue;
    const mine = kept.get(target) ?? [];
    // Of several, the one that somebody chose for it.
    const chosen = mine.map((k) => k.taken?.assetId ?? k.written?.assetId).find(Boolean);
    const asset = match.assets.find((a) => a.id === chosen) ?? (match.is === "several" ? undefined : match.assets[0]);
    if (!asset || !g.types.includes(asset.type as AssetType) || out.has(target)) continue;
    const now = new Map((await nowOf(db, [asset])).get(asset.id)?.map((l) => [l.field, l.value]));
    const said = [...(t.systemId ? [{ field: "system", value: t.systemId as unknown }] : []), ...mine.flatMap((k) => (k.written ? [{ field: k.field, value: k.written.value as unknown }] : []))];
    // Tags are only added, so those it has are no news.
    const have = new Set(((now.get("tags") ?? []) as string[]).map((t) => t.toLowerCase()));
    const values = said.flatMap((v) => {
      if (!g.fields.includes(v.field) || sameValue(v.value, now.get(v.field))) return [];
      const own = notCopied(taken.get(asset.id), v.field, v.field === "tags" ? (v.value as string[]).filter((t) => !have.has(t.toLowerCase())) : v.value);
      return own === undefined || (Array.isArray(own) && !own.length) ? [] : [{ field: v.field, value: own, now: now.get(v.field) ?? null }];
    });
    if (values.length) out.set(target, { target, asset, values });
  }
  return [...out.values()];
}
const nowOf = async (db: Db, assets: Row<"InventoryAsset">[]) => liveOf(db, assets, new Map((await assetFields(db)).map((f) => [f.key, f])));

/** What an engagement corrected, once its report was delivered. */
export async function followEngagement(db: Db, engagementId: string): Promise<void> {
  const e = await db.Engagement.first({ id: engagementId });
  if (!e) return;
  const g = await givingOf(db, "engagement", e);
  if (g.mode === "off" || !engagementHolds(e)) return;
  const said = await saidInScope(db, e, g);
  if (said.length) await give(db, { from: "engagement", giving: g, engagement: e, byId: null }, said.map((s) => ({ assetId: s.asset.id, values: Object.fromEntries(s.values.map((v) => [v.field, v.value])) })));
}

// ── When it doesn't hold any more ──

const QUESTION = { id: "text", key: "text", sourceId: "text", customerId: "text", assetId: "text", kind: "text", what: "text", current: "jsonb", suggested: "jsonb", reason: "text", state: "text", observedAt: "timestamp", createdAt: "timestamp" } as const;
const UNSUPPORTED: ProposalReason = "unsupported";
const doubt = (id: string, value: unknown) => sha(canonical(["unsupported", id, value])).slice(0, 40);

/**
 * A finding was dismissed, deleted or taken off an asset. What only it said stays until somebody has looked at it; what another
 * source says too just stays. Asks one question for each.
 */
export const doubtGiven = (db: Db, findingId: string, assetId?: string): Promise<number> => doubtFacts(db, ["finding"], sql`f.origin->>'findingId' = ${findingId} ${assetId ? sql`AND f."assetId" = ${assetId}` : sql``}`);
/** The same for an engagement that was cancelled or deleted, with all its findings; or for one correction that was taken back. */
export const doubtEngagement = (db: Db, engagementId: string, only?: { assetId: string; field: string }): Promise<number> =>
  doubtFacts(db, only ? ["engagement"] : ["engagement", "finding"], sql`f.origin->>'engagementId' = ${engagementId} ${only ? sql`AND f."assetId" = ${only.assetId} AND f.field = ${only.field}` : sql``}`);

async function doubtFacts(db: Db, from: Giver[], which: ReturnType<typeof sql>): Promise<number> {
  const sources = (await Promise.all(from.map((g) => giverSource(db, g)))).map((s) => s.id);
  const rows = await db.rows(
    sql`SELECT f.id, f."assetId" AS asset, f.field, f.value, f."sourceId" AS source, a."customerId" AS customer FROM "InventoryFact" f JOIN "InventoryAsset" a ON a.id = f."assetId" WHERE f."sourceId" = ANY(${sources}::text[]) AND ${which}`,
    { id: "text", asset: "text", field: "text", value: "json", source: "text", customer: "text?" },
  );
  if (!rows.length) return 0;
  const others = (await db.InventoryFact.where((f) => f.assetId.in(rows.map((r) => r.asset))).select("id", "assetId", "field", "value", "observedAt").all()).filter((o) => !rows.some((r) => r.id === o.id));
  const now = new Date().toISOString();
  const questions = rows.flatMap((r) => {
    const rest = others.filter((o) => o.assetId === r.asset && o.field === r.field).sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
    if (rest.some((o) => sameValue(o.value, r.value))) return [];
    return [{ id: newId(), key: doubt(r.id, r.value), sourceId: r.source, customerId: r.customer, assetId: r.asset, kind: "value", what: r.field, current: r.value ?? null, suggested: rest[0]?.value ?? null, reason: UNSUPPORTED, state: "open", observedAt: now, createdAt: now }];
  });
  // One that somebody kept once isn't asked about again; one that was open and closed by itself is.
  await db.InventoryProposal.where((p) => and(p.key.in(questions.map((q) => q.key)), p.state.eq("outdated"))).deleteAndCount();
  return put(db, "InventoryProposal", QUESTION, questions, ["key"]);
}

/** Which of these suggestions nobody has to answer: what they came from doesn't hold any more, or the settings changed since. */
export async function noLongerGiven(db: Db, proposals: readonly Pick<Row<"InventoryProposal">, "id" | "kind" | "what" | "findingId" | "engagementId">[]): Promise<Set<string>> {
  const from = proposals.filter((p) => p.engagementId || p.findingId);
  const out = new Set<string>();
  if (!from.length) return out;
  const [engagements, findings] = await Promise.all([
    db.Engagement.where((e) => e.id.in([...new Set(from.flatMap((p) => p.engagementId ?? []))])).select("id", "customerId", "lock", "gives", "status").all(),
    db.Finding.where((f) => f.id.in([...new Set(from.flatMap((p) => p.findingId ?? []))])).select("id", "state", "status", "releasedAt").all(),
  ]);
  const giving = new Map<string, Giving>();
  for (const p of from) {
    const e = engagements.find((x) => x.id === p.engagementId);
    const giver: Giver = p.findingId ? "finding" : "engagement";
    const key = `${giver} ${p.engagementId}`;
    if (e && !giving.has(key)) giving.set(key, await givingOf(db, giver, e));
    const g = giving.get(key);
    const f = findings.find((x) => x.id === p.findingId);
    const field = p.kind === "service" ? "software" : p.what;
    if (!g || g.mode === "off" || (!p.findingId && !engagementHolds(e!)) || (p.findingId && !(f && findingHolds(f, g))) || (p.kind === "new" ? !g.creates : !g.fields.includes(field))) out.add(p.id);
  }
  return out;
}

/** After a finding was approved, released, linked or taken back: says what it has to say, or asks about what it said. For the worker. */
export async function followFinding(db: Db, findingId: string): Promise<void> {
  const f = await db.Finding.where({ id: findingId }).select("state", "status").first();
  if (f && f.state !== "dismissed" && f.status !== "false_positive") return void (await giveByItself(db, findingId));
  await db.InventoryProposal.where({ findingId, state: "open" }).updateAndCount({ state: "outdated" });
  await doubtGiven(db, findingId);
}

/** One finding became part of another: what it affects and what it said go along. */
export async function moveGiven(tx: Db, findingId: string, into: string): Promise<void> {
  await tx.run(sql`UPDATE "InventoryFinding" SET "findingId" = ${into}, key = ${into} || substr(key, strpos(key, ':'))
    WHERE "findingId" = ${findingId} AND ${into} || substr(key, strpos(key, ':')) NOT IN (SELECT key FROM "InventoryFinding" WHERE "findingId" = ${into})`);
  await tx.InventoryFinding.where({ findingId }).deleteAndCount();
  await tx.InventoryProposal.where({ findingId, state: "open" }).updateAndCount({ findingId: into });
  await tx.run(sql`UPDATE "InventoryFact" SET origin = jsonb_set(origin, '{findingId}', to_jsonb(${into}::text)) WHERE origin->>'findingId' = ${findingId}`);
}
