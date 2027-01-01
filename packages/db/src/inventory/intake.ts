import { createHash } from "node:crypto";
import {
  prepareRoutes, type EndpointData, type HttpMethod, ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, appliesTo, applyMapping, assetSchema, canonical, clean, cleanText, domainKey, exposureOf, hostKey, hostingOf, instantOf, isDomain, isNothing, isPrivate,
  isWho, mappingSchema, mayFill, modeOf, noCounts, parseIp, parseNetwork, portRanges, providerKey, readField, sameValue,
  type AssetField, type AssetList, type AssetRead, type AssetType, type CertificateReport, type ChangeKind, type FieldRead, type IntakeCounts, type IntakeResult, type Mode, type Policy, type ProposalKind, type ProposalReason,
  type RelationKind, type ServiceReport, type Who,
} from "@flawtrail/core/inventory";
import { isCounted, registeredDomain } from "@flawtrail/core/inventory/domains";
import type { Db, Row } from "../client";
import { newId } from "../ids";
import { and } from "@prisma/orm-postgres/orm-client";
import { asIs, sql } from "../sql";
import { assetKeyOf, contactRows, finderFor } from "./finder";
import { tidyHistory } from "./history";
import { assetFields, byHand, inventoryPolicy, reachesCustomer, withRules, type Source } from "./policy";
import { change, put } from "./put";
import { COLUMN_FACTS, grouped, leading, settle, valueChanges, type Fact, type Settled } from "./settle";

// The one way in. Whatever tells us something, a person, a file, an agent or a plugin, says it as a report
// (packages/core/src/inventory/report.ts), and here it meets what is known: is it an asset we have, does this source
// decide about it, and what changed? Everything a source says is kept beside what others say; settle() works out what counts.
//
// The same delivery twice changes nothing the second time, a late one doesn't undo a newer one, and two at once wait for
// each other. Assets are taken in by the hundred, so what went in stays in when something fails after it.

export class InventoryError extends Error {}

export interface Delivery {
  source: Source;
  customerId: string | null;
  /** The network its private addresses are in, by name. */
  network?: string;
  assets: AssetList;
  /** Who typed it or chose the file. */
  byId?: string | null;
  runId?: string | null;
  /** A person says so: it counts until they let go of it. */
  held?: boolean;
  /** For what doesn't say when it was seen. */
  observedAt?: Date;
  /** Where a copy came from, so that it doesn't go back there as news. */
  origin?: { findingId?: string; engagementId?: string; /** Which one it was then. */ revision?: string };
  /** Works everything out and writes nothing. */
  preview?: boolean;
  /** Somebody looked at it already: nothing waits for a decision again. */
  approved?: boolean;
  /** Of a preview, for a few assets: also says what would be kept and what would wait. */
  explain?: boolean;
  onProgress?: (done: number, counts: IntakeCounts) => Promise<void> | void;
}
export interface Taken {
  counts: IntakeCounts & { linked?: number };
  results: IntakeResult[];
  would: Would[];
}
/** What a delivery would do to one asset (Delivery.explain). */
export interface Would {
  asset: { id: string | null; type: string; key: string };
  /** What the source says of a field, what counts now, and what would count then. */
  values: { field: string; says: unknown; before: unknown; after: unknown }[];
  services: string[];
  exposures: { level: string; via: string }[];
  /** What its history would say, apart from values. */
  history: { kind: string; what: string; before: unknown; after: unknown }[];
  /** What somebody would have to decide about it first. */
  waits: { kind: string; what: string; says: unknown }[];
}

const AT_ONCE = 400;
/** They are known by a name, and a name can change. */
const NAMED: readonly string[] = ["host", "device", "application"];
/** Networks at home and at work that nobody registered: never a customer's domain. */
const INSIDE = /\.(?:local|localdomain|internal|intranet|lan|home|corp|private|arpa|test|invalid|localhost)$/;
export const sha = (text: string) => createHash("sha256").update(text).digest("hex");
export const spaceKey = (customerId: string | null, name: string | null) => `${customerId ?? "own"}:${name === null ? "public" : name.trim().toLowerCase()}`;
export const DEFAULT_NETWORK = "Internal";

type Asset = Row<"InventoryAsset">;
type Space = Row<"InventorySpace">;
interface Wanted {
  at: number;
  report: AssetRead;
  type: AssetType;
  key: string;
  /** null: the internet, and names. Otherwise the name of a network, or undefined when the source didn't say. */
  network: string | null | undefined;
  ip?: { key: string; last: string; prefix: number | null };
  observedAt: Date;
  exactAt: string;
  why: string[];
}

/** What it is about: which kind, and what makes it the same one. */
export function identify(type: AssetType, value: string): { type: AssetType; key: string; isPublic: boolean; ip?: Wanted["ip"] } | { error: string } {
  if (type === "ip") {
    const ip = parseIp(value);
    return ip ? { type, key: ip.text, isPublic: !isPrivate(ip.key), ip: { key: ip.key, last: ip.key, prefix: null } } : { error: `${value} isn't an IP address` };
  }
  if (type === "network") {
    const n = parseNetwork(value);
    return n ? { type, key: n.text, isPublic: !isPrivate(n.first), ip: { key: n.first, last: n.last, prefix: n.prefix } } : { error: `${value} isn't a network such as 10.42.0.0/16` };
  }
  if (type === "domain") {
    const d = domainKey(value);
    return d?.includes(".") ? { type, key: d, isPublic: true } : { error: `${value} isn't a domain name` };
  }
  const key = (type === "host" ? hostKey(value) : null) ?? value.trim().toLowerCase().replace(/\s+/g, " ");
  return { type, key, isPublic: type === "application" };
}

export async function takeIn(db: Db, d: Delivery): Promise<Taken> {
  if (d.source.state !== "active") throw new InventoryError(`${d.source.name} is ${d.source.state}, so nothing was added. Somebody who manages the asset inventory can turn it on again under Sources.`);
  if (!reachesCustomer(d.source, d.customerId)) throw new InventoryError(`${d.source.name} isn't allowed to add to this inventory.`);
  const results: IntakeResult[] = [];
  const counts = noCounts();
  const now = d.observedAt ?? new Date();
  // The same asset twice in one delivery: the second meets what the first one made. Only their places are kept here, and
  // each is read again when its turn comes: a large scan would be in memory twice otherwise.
  // Domains go first: whose a name is, is no question when the file says so further down.
  const rounds: { domains: number[]; others: number[] }[] = [];
  const nth = new Map<string, { n: number; first: number; last: number }>();
  // A preview writes nothing, so the second doesn't meet the first there. When it says the very same thing, it adds nothing.
  const repeats: { at: number; of: number; what: string }[] = [];
  for (let at = 0; at < d.assets.length; at++) {
    const read = readOne(d.assets.at(at), at, d, now);
    if ("result" in read) {
      results.push(read);
      continue;
    }
    const key = `${read.type} ${read.network ?? ""} ${read.key}`;
    const before = nth.get(key);
    nth.set(key, { n: (before?.n ?? 0) + 1, first: before?.first ?? at, last: at });
    const of = d.preview && before ? [before.first, before.last].find((i) => canonical(d.assets.at(i)) === canonical(d.assets.at(at))) : undefined;
    if (of !== undefined) {
      repeats.push({ at, of, what: read.key });
      continue;
    }
    const round = (rounds[before?.n ?? 0] ??= { domains: [], others: [] });
    (read.type === "domain" ? round.domains : round.others).push(at);
  }
  nth.clear();
  counts.rejected = results.length;
  const made = new Set<string>();
  // Only a plugin asks how many explicit dependencies were accepted. Keep
  // delivery totals separate from counts of created or updated assets.
  const linked = d.source.kind === "plugin" && !d.preview ? new Set<string>() : undefined;
  const would: Would[] = [];
  const known = await context(db, d);
  for (const { domains, others } of rounds) {
    const round = [...domains, ...others];
    for (let i = 0; i < round.length; i += AT_ONCE) {
      const part = round.slice(i, i + AT_ONCE).map((at) => readOne(d.assets.at(at), at, d, now) as Wanted);
      const some = d.preview
        ? await new Chunk(db, d, known, part, made, would).plan()
        : await db.transaction(
            async (tx) => {
              // One at a time for each customer: two sources that see the same new address at once would both make it.
              await tx.run(sql`SELECT pg_advisory_xact_lock(hashtext(${`inventory:${d.customerId ?? "own"}`}))`);
              const chunk = new Chunk(tx, d, known, part, made, would, linked);
              const planned = await chunk.plan();
              await chunk.write();
              return planned;
            },
            { timeout: 120_000 },
          );
      results.push(...some);
      for (const r of some) counts[r.result]++;
      await d.onProgress?.(results.length, counts);
    }
  }
  results.sort((a, b) => a.at - b.at);
  if (repeats.length) {
    const first = new Map(results.map((r) => [r.at, r]));
    for (const { at, of, what } of repeats) {
      const result = ["created", "enriched"].includes(first.get(of)!.result) ? "unchanged" : first.get(of)!.result;
      results.push({ at, what, result, why: [] });
      counts[result]++;
    }
    results.sort((a, b) => a.at - b.at);
  }
  return { counts: linked?.size ? { ...counts, linked: linked.size } : counts, results, would };
}

function readOne(raw: unknown, at: number, d: Delivery, now: Date): Wanted | IntakeResult {
  const read = assetSchema.safeParse(raw);
  const value = (raw as { value?: unknown } | null)?.value;
  const what = typeof value === "string" && value ? value.slice(0, 200) : `Number ${at + 1}`;
  const no = (why: string): IntakeResult => ({ at, what, result: "rejected", why: [why], unread: true });
  if (!read.success) return no(read.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "The asset"}: ${i.message}`).join("; "));
  const r = read.data;
  const routeProblem = prepareRoutes(r);
  if (routeProblem) return no(routeProblem);
  const id = identify(r.type, r.value);
  if ("error" in id) return no(id.error);
  const { may } = d.source;
  if (may.types.length && !may.types.includes(r.type)) return no(`${d.source.name} may not add this kind of asset`);
  const observedAt = r.observedAt ? instantOf(r.observedAt) : now;
  // A clock that is wrong would win over everything that comes later.
  if (observedAt.getTime() > Date.now() + 86_400_000) return no("It was seen in the future: check the clock of the source");
  return { at, report: r, type: id.type, key: id.key, network: id.isPublic ? null : (r.network ?? d.network), ...(id.ip && { ip: id.ip }), observedAt, exactAt: r.observedAt ?? observedAt.toISOString(), why: [] };
}

/** What stays the same for the whole delivery. */
async function context(db: Db, d: Delivery) {
  const mapping = mappingSchema.catch({ fields: [], people: [] }).parse(d.source.mapping ?? {});
  const [policy, all, sources, finder, manual] = await Promise.all([
    inventoryPolicy(db, d.customerId),
    assetFields(db, { archived: true }),
    db.InventorySource.all(),
    finderFor(db, d.customerId, mapping),
    byHand(db),
  ]);
  const map = (list: AssetField[]) => new Map(list.map((f) => [f.key, f]));
  // Nothing new goes into a field in the archive. What is in it is still people or groups, or a value.
  return { policy, defs: map(all.filter((f) => !f.archivedAt)), kept: map(all), leads: leading(sources.map(withRules)), finder, manual, mapping };
}
type Known = Awaited<ReturnType<typeof context>>;

const iso = (d: Date | null) => d?.toISOString() ?? null;
const later = (a: Date | null, b: Date) => (a && a > b ? a : b);
const earlier = (a: Date | null, b: Date) => (a && a < b ? a : b);
/**
 * When something was over already at that time: an old report can come in late, or again. `others`: what the same source showed in its
 * place. Null: it isn't, or it is there again.
 */
function overSince(old: { endedAt: Date | null } | undefined, others: readonly { firstSeenAt: Date; lastSeenAt: Date }[], at: Date): Date | null {
  if (old && !old.endedAt) return null;
  if (old?.endedAt && at <= old.endedAt) return old.endedAt;
  const since = others.filter((o) => o.lastSeenAt > at).map((o) => (o.firstSeenAt > at ? o.firstSeenAt : o.lastSeenAt));
  return since.length ? new Date(Math.min(...since.map(Number))) : null;
}
export const portName = (s: { port: number; transport: string }) => `${s.port}/${s.transport}`;
/** Letters, digits and spaces of what a source wrote, for a list. */
const short = (s: string | undefined, max: number) => cleanText(s ?? "").text.slice(0, max);

/** What the page shows of a service without opening its history. */
export interface ServiceData {
  protocols?: string[];
  banner?: string;
  software?: NonNullable<ServiceReport["software"]>;
  fingerprints?: { kind: string; value: string }[];
}

interface Draft {
  row: Asset;
  isNew: boolean;
  touched: boolean;
  seen: boolean;
  facts: (Fact & { id: string; origin?: unknown; byId?: string | null; recordId?: string | null; dirty?: boolean })[];
  /** As they were before this delivery. */
  was: readonly Fact[];
  services: Map<string, Row<"InventoryService"> & { isNew?: boolean; dirty?: boolean }>;
  exposures: (Row<"InventoryExposure"> & { dirty?: boolean })[];
  relink: boolean;
}

type Seen = Pick<Row<"InventoryObservation">, "id" | "hash" | "firstAt" | "lastAt" | "times" | "runId">;

/** One transaction's worth: first everything is read, then worked out, then written. */
class Chunk {
  private readonly receivedAt = new Date();
  private readonly spaces = new Map<string, Space & { isNew?: boolean }>();
  private readonly drafts = new Map<string, Draft>();
  /** "<space> <type> <key>" → id, also of assets that are only pointed at. */
  private readonly ids = new Map<string, string>();
  private registered = new Set<string>();
  private readonly out = {
    changes: [] as Record<string, unknown>[],
    proposals: new Map<string, Record<string, unknown>>(),
    observations: [] as Record<string, unknown>[],
    seenAgain: [] as Record<string, unknown>[],
    records: [] as Record<string, unknown>[],
    revisions: [] as Record<string, unknown>[],
    endpoints: new Map<string, Record<string, unknown>>(),
    dns: new Map<string, Record<string, unknown>>(),
    dnsEnded: [] as Record<string, unknown>[],
    certificates: new Map<string, Record<string, unknown>>(),
    uses: new Map<string, Record<string, unknown>>(),
    usesEnded: [] as Record<string, unknown>[],
    relations: new Map<string, Record<string, unknown>>(),
    externals: new Map<string, Record<string, unknown>>(),
    contacts: new Map<string, { assetId: string; field: string; rows: Record<string, unknown>[] }>(),
  };
  private proposals = new Map<string, Row<"InventoryProposal">>();
  private observed = new Map<string, Seen[]>();
  private byService = new Map<string, Row<"InventoryEndpoint">[]>();
  private endpoints = new Map<string, Row<"InventoryEndpoint">>();
  private dns = new Map<string, Row<"InventoryDns">[]>();
  private uses = new Map<string, Row<"InventoryCertificateUse">[]>();
  private relations = new Map<string, Row<"InventoryRelation">>();
  private externals = new Map<string, string>();
  /** Those that became part of another one, by "<space> <type> <key>". */
  private readonly merged = new Map<string, string>();
  /** The one it is about by its own name, when that became part of another one (merge.ts). */
  private as: string | undefined;
  /** Which asset each became, when that is another one than itself. */
  private readonly final = new Map<string, string>();
  /** Which network somebody chose, for an address that is in several: "<type> <key>" → its id. */
  private readonly chosen = new Map<string, string>();
  /** What was waiting for one of these to be here. */
  private readonly answered = { keys: [] as string[], domains: [] as string[], fields: [] as { asset: string; field: string; at: string }[] };

  constructor(
    private readonly db: Db,
    private readonly d: Delivery,
    private readonly known: Known,
    private readonly wanted: Wanted[],
    /** What this delivery made by now, or would have made, and what it asked about all of it. */
    private readonly made: Set<string>,
    private readonly would: Would[] = [],
    private readonly linked?: Set<string>,
  ) {}

  private get source() {
    return this.d.source;
  }
  /** How far the source is trusted with this. What a person holds, or approved, needs nobody else. */
  private mode(m: Mode): Mode {
    return this.d.held || this.d.approved ? "auto" : m;
  }

  async plan(): Promise<IntakeResult[]> {
    await this.load();
    const results = this.wanted.map((w) => this.one(w));
    this.link();
    this.settleAll();
    if (this.d.explain) this.would.push(...[...this.drafts.values()].filter((x) => this.said.has(x)).map((x) => this.explain(x)));
    const keys = [...this.out.proposals.keys()];
    if (keys.length) this.proposals = new Map((await this.db.InventoryProposal.where((p) => p.key.in(keys)).all()).map((p) => [p.key, p]));
    return results.map((r) => r());
  }

  /** The assets that the report is about, apart from those it only leads to. */
  private readonly said = new Set<Draft>();
  private explain(draft: Draft): Would {
    const { row } = draft;
    const known = (v: unknown) => (isNothing(v) ? null : v);
    const fields = [...new Set(draft.facts.filter((f) => f.dirty && f.field !== "names" && f.sourceId === this.source.id).map((f) => f.field))];
    return {
      asset: { id: draft.isNew ? null : row.id, type: row.type, key: row.key },
      values: fields.map((field) => ({ field, says: draft.facts.find((f) => f.field === field && f.dirty)!.value, before: known(this.current({ row, facts: draft.was }, field)), after: known(this.current(draft, field)) })),
      services: [...draft.services.values()].filter((s) => s.dirty).map(portName),
      exposures: draft.exposures.filter((e) => e.dirty).map(({ level, via }) => ({ level, via })),
      history: this.out.changes.filter((c) => c.assetId === row.id && !["created", "filled", "changed"].includes(String(c.kind))).map((c) => ({ kind: String(c.kind), what: String(c.what), before: c.before, after: c.after })),
      waits: [...this.out.proposals.values()].filter((p) => p.assetId === row.id).map((p) => ({ kind: String(p.kind), what: String(p.what), says: p.suggested })),
    };
  }

  // ── Reading ──

  private async load() {
    const { db, d } = this;
    const of = { customerId: d.customerId };
    for (const s of await db.InventorySpace.where(of).all()) this.spaces.set(s.key, s);
    this.space(null);

    const keys = new Set<string>();
    for (const w of this.wanted) {
      keys.add(w.key);
      for (const rel of w.report.relations ?? []) keys.add(assetKeyOf(rel.to.value));
      for (const n of [...(w.report.names ?? []), w.report.hostname ?? "", w.report.value]) if (isDomain(n)) keys.add(domainKey(n)!), keys.add(registeredDomain(domainKey(n)!));
      for (const r of w.report.dns ?? []) if (["A", "AAAA"].includes(r.type)) keys.add(assetKeyOf(r.value));
      for (const [k, v] of Object.entries(w.report.fields ?? {})) if (this.known.defs.get(k)?.type === "asset") for (const one of [v].flat()) if (typeof one === "string") keys.add(assetKeyOf(one));
    }
    const external = this.wanted.flatMap((w) => w.report.externalId ?? []);
    const [named, called, open] = await Promise.all([
      db.InventoryAsset.where(of).where((a) => a.key.in([...keys])).all(),
      external.length ? db.InventoryExternal.where((e) => and(e.sourceId.eq(this.source.id), e.scope.eq(d.customerId ?? "own"), e.externalId.in(external))).all() : [],
      db.InventoryAsset.where(of).where({ type: "domain", mergedIntoId: null }).distinct("registered").select("registered").all(),
    ]);
    this.registered = new Set(open.map((o) => o.registered));
    if (this.wanted.some((w) => w.network === undefined)) {
      const answers = await db.InventoryProposal.where({ ...of, sourceId: this.source.id, reason: "ambiguous", state: "accepted" }).where((p) => p.what.in([...new Set(this.wanted.map((w) => w.key))])).select("what", "spaceId", "suggested").all();
      for (const a of answers) if (a.spaceId) this.chosen.set(`${(a.suggested as { type?: string }).type} ${a.what}`, a.spaceId);
    }
    for (const e of called) this.externals.set(e.externalId, e.assetId);
    const rows = new Map(named.map((a) => [a.id, a]));
    // What was merged is found as the one it became, however often that happened.
    for (let missing = this.beyond(rows, called.map((e) => e.assetId)); missing.length; missing = this.beyond(rows, [])) {
      const more = await db.InventoryAsset.where((a) => a.id.in(missing)).all();
      if (!more.length) break;
      for (const a of more) rows.set(a.id, a);
    }
    const final = (id: string): Asset | undefined => {
      let a = rows.get(id);
      for (let i = 0; a?.mergedIntoId && i < 20; i++) a = rows.get(a.mergedIntoId);
      return a;
    };
    for (const a of rows.values()) {
      const to = final(a.id);
      if (to) this.ids.set(`${a.spaceId} ${a.type} ${a.key}`, to.id);
      if (a.mergedIntoId) this.merged.set(`${a.spaceId} ${a.type} ${a.key}`, a.id);
      if (to) this.final.set(a.id, to.id);
    }
    for (const a of rows.values()) if (!a.mergedIntoId) this.known.finder.assets.set(a.key, a.id), this.known.finder.assets.set(a.id, a.id);

    const all = [...new Set([...rows.values()].flatMap((a) => final(a.id)?.id ?? []))];
    if (all.length) {
      const [facts, services, exposures, uses, dns, relations] = await Promise.all([
        db.InventoryFact.where((f) => f.assetId.in(all)).all(),
        db.InventoryService.where((s) => s.assetId.in(all)).all(),
        db.InventoryExposure.where((e) => e.assetId.in(all)).all(),
        // Also what is over: an old report must not start it again.
        db.InventoryCertificateUse.where((u) => u.assetId.in(all)).all(),
        db.InventoryDns.where((r) => r.assetId.in(all)).all(),
        db.InventoryRelation.where((r) => r.fromId.in(all)).all(),
      ]);
      const [f, s, e] = [grouped(facts, (x) => x.assetId), grouped(services, (x) => x.assetId), grouped(exposures, (x) => x.assetId)];
      for (const id of all) {
        this.drafts.set(id, { row: rows.get(id)!, isNew: false, touched: false, seen: false, facts: f.get(id) ?? [], was: f.get(id) ?? [], services: new Map((s.get(id) ?? []).map((x) => [portName(x), x])), exposures: e.get(id) ?? [], relink: false });
      }
      this.uses = grouped(uses, (u) => u.assetId);
      this.dns = grouped(dns, (r) => r.assetId);
      this.relations = new Map(relations.map((r) => [`${r.fromId} ${r.toId} ${r.kind}`, r]));
      // Only what this source saw: that is what a new sighting continues.
      const [observed, endpoints] = await Promise.all([
        db.InventoryObservation.where((o) => and(o.sourceId.eq(this.source.id), o.assetId.in(all))).select("id", "hash", "firstAt", "lastAt", "times", "runId").all(),
        services.length ? db.InventoryEndpoint.where((x) => x.serviceId.in(services.map((y) => y.id))).all() : [],
      ]);
      this.observed = grouped(observed, (o) => o.hash);
      this.byService = grouped(endpoints, (x) => x.serviceId);
      this.endpoints = new Map(endpoints.map((x) => [`${x.serviceId} ${x.host} ${x.path} ${x.kind} ${x.method}`, x]));
    }
  }
  private beyond(rows: Map<string, Asset>, more: string[]): string[] {
    return [...new Set([...more, ...[...rows.values()].flatMap((a) => a.mergedIntoId ?? [])])].filter((id) => !rows.has(id));
  }

  private space(name: string | null): Space & { isNew?: boolean } {
    const key = spaceKey(this.d.customerId, name);
    let s = this.spaces.get(key);
    if (!s) {
      s = { id: newId(), customerId: this.d.customerId, key, name: name ?? "Public", kind: name === null ? "public" : "internal", note: "", order: name === null ? 0 : this.spaces.size, createdAt: this.receivedAt, isNew: true } as Space;
      this.spaces.set(key, s);
    }
    return s;
  }

  // ── One asset ──

  private one(w: Wanted): () => IntakeResult {
    const what = w.key;
    const asked: Chunk["asked"] = [];
    this.asked = asked;
    this.as = undefined;
    const say = (result: IntakeResult["result"]) => () => ({ at: w.at, what, result, why: w.why });
    // What was decided before is only known once all questions are.
    const wait = () => {
      const open = asked.filter((q) => this.asks(q.key));
      w.why.push(...new Set(open.map((q) => q.why)));
      return open.some((q) => !q.aside);
    };
    const found = this.find(w);
    if ("spaces" in found) {
      // Which of them it is can't be told, and guessing would mix two offices up.
      w.why.push(`The same address can be in ${found.spaces.length} networks here: ${found.spaces.map((s) => s.name).join(", ")}`);
      this.propose("new", "ambiguous", { what, suggested: this.bare(w), current: { networks: found.spaces.map((s) => ({ id: s.id, name: s.name })) }, observedAt: w.observedAt, about: `${w.type} ${what}` }, "Somebody has to say which one");
      return () => say(wait() ? "review" : "unchanged")();
    }
    let draft = found.id ? this.drafts.get(found.id) : undefined;
    if (!draft) {
      if (w.report.retired) return w.why.push("It isn't in the inventory"), say("unchanged");
      const mode = this.mode(this.source.may.creates);
      if (mode === "never") return w.why.push(`${this.source.name} may only add to assets that are here already`), say("rejected");
      if (mode === "review") {
        this.propose("new", "not_trusted", { what, suggested: this.bare(w), spaceId: found.space.isNew ? undefined : found.space.id, observedAt: w.observedAt, about: `${found.space.key} ${w.type} ${what}` }, "New assets from this source wait for approval");
        return () => (wait() ? say("review")() : (w.why.push("Somebody dismissed this one before"), say("unchanged")()));
      }
      draft = this.create(w.type, w.key, w.report.name || w.report.value.trim(), found.space, w.ip, w.observedAt);
    }
    this.said.add(draft);
    this.as = found.as;
    this.answered.keys.push(this.question("new", `${found.space.key} ${w.type} ${w.key}`, null));
    const { id } = draft.row;
    const again = this.d.preview && this.made.has(`${found.space.key} ${w.type} ${w.key}`);
    if (draft.isNew) this.made.add(`${found.space.key} ${w.type} ${w.key}`);
    if (w.report.externalId) this.out.externals.set(w.report.externalId, { id: newId(), assetId: found.as ?? id, sourceId: this.source.id, scope: this.d.customerId ?? "own", externalId: w.report.externalId });
    if (!draft.row.sources.includes(this.source.id)) (draft.row = { ...draft.row, sources: [...draft.row.sources, this.source.id] }), (draft.seen = true);
    this.retire(draft, w);
    const record = this.record(draft, w);
    this.values(draft, w, record);
    this.services(draft, w, record);
    this.exposure(draft, w);
    this.names(draft, w);
    this.relate(draft, w);
    if (this.sees(w) || draft.isNew) this.sight(draft, w.observedAt);
    return () => {
      const waits = wait();
      return { at: w.at, what, assetId: id, why: w.why, result: draft.isNew && !again ? "created" : waits ? "review" : draft.touched ? "enriched" : "unchanged" };
    };
  }

  /** Writing about something isn't seeing it. Neither is finding it in a register, or hearing that it is gone. */
  private sees = (w: Wanted) => !this.d.held && w.report.seen !== false && !w.report.retired;
  private sight(draft: Draft, at: Date) {
    const { row } = draft;
    const [first, last] = [earlier(row.firstSeenAt, at), later(row.lastSeenAt, at)];
    if (first === row.firstSeenAt && last === row.lastSeenAt) return;
    draft.row = { ...row, firstSeenAt: first, lastSeenAt: last };
    draft.seen = true;
  }

  private find(w: Wanted): { space: Space & { isNew?: boolean }; id?: string; as?: string } | { spaces: Space[] } {
    const byName = w.report.externalId ? this.externals.get(w.report.externalId) : undefined;
    // An address is what it is. What has a name can get another one, and stays the same machine.
    const called = byName && NAMED.includes(w.type) ? this.drafts.get(this.final.get(byName) ?? byName) : undefined;
    const name = (space: Space) => `${space.id} ${w.type} ${w.key}`;
    if (called && (called.row.type === w.type || byName !== called.row.id)) {
      const space = [...this.spaces.values()].find((s) => s.id === called.row.spaceId)!;
      return { space, id: called.row.id, as: byName !== called.row.id ? byName : this.ids.get(name(space)) === called.row.id ? this.merged.get(name(space)) : undefined };
    }
    const at = (space: Space) => this.ids.get(name(space));
    if (w.network !== undefined) {
      const space = this.space(w.network);
      return { space, id: at(space), as: this.merged.get(name(space)) };
    }
    const inside = [...this.spaces.values()].filter((s) => s.kind === "internal");
    if (!inside.length) return { space: this.space(DEFAULT_NETWORK) };
    const there = inside.filter((s) => at(s));
    if (there.length === 1) return { space: there[0]!, id: at(there[0]!), as: this.merged.get(name(there[0]!)) };
    // Two networks that were found to have the same machine there.
    if (there.length && new Set(there.map(at)).size === 1) return { space: there[0]!, id: at(there[0]!), as: this.merged.get(name(there[0]!)) };
    if (inside.length === 1) return { space: inside[0]! };
    const chosen = (there.length ? there : inside).find((s) => s.id === this.chosen.get(`${w.type} ${w.key}`));
    if (chosen) return { space: chosen, id: at(chosen), as: this.merged.get(name(chosen)) };
    return { spaces: there.length ? there : inside };
  }

  private create(type: AssetType, key: string, name: string, space: Space, ip: Wanted["ip"], at: Date): Draft {
    const row: Asset = {
      id: newId(), spaceId: space.id, customerId: this.d.customerId, type, key, name: name.slice(0, 300), hostname: "", names: "", ipKey: ip?.key ?? null, ipLast: ip?.last ?? null, prefix: ip?.prefix ?? null,
      registered: type === "domain" ? registeredDomain(key) : "", exposure: "unknown", exposedVia: "", environment: "", systemId: null, provider: "", region: "", asn: null, asnName: "", country: "", os: "",
      tags: [], inheritedTags: [], fields: {}, winners: {}, sources: [], firstSeenAt: null, lastSeenAt: null, state: "active", retiredAt: null, retiredBy: null, mergedIntoId: null, revision: 1, createdById: this.d.byId ?? null, createdAt: this.receivedAt, updatedAt: this.receivedAt,
    };
    const draft: Draft = { row, isNew: true, touched: true, seen: true, facts: [], was: [], services: new Map(), exposures: [], relink: true };
    this.drafts.set(row.id, draft);
    this.ids.set(`${space.id} ${type} ${key}`, row.id);
    if (type === "domain") this.registered.add(row.registered), this.answered.domains.push(key);
    this.changed(draft, "created", "", null, { name: row.name }, at);
    // What a field starts with loses against whatever anybody says about it.
    for (const f of this.known.defs.values()) {
      if (f.preset !== undefined && f.preset !== null && appliesTo(f, type)) this.fact(draft, f.key, f.preset, { sourceId: this.known.manual.id, held: false, at: new Date(0) });
    }
    return draft;
  }

  private changed(draft: Draft, kind: ChangeKind, what: string, before: unknown, after: unknown, at: Date, sourceId: string | null = this.source.id) {
    draft.touched = true;
    this.out.changes.push({ id: newId(), assetId: draft.row.id, customerId: this.d.customerId, kind: kind === "changed" && isNothing(before) ? "filled" : kind, what, before: before ?? null, after: after ?? null, sourceId, byId: this.d.byId ?? null, runId: this.d.runId ?? null, observedAt: iso(at), at: iso(this.receivedAt) });
  }

  /** The questions that the asset at hand leads to. `aside`: it is about something else, so this one doesn't wait for the answer. */
  private asked: { key: string; why: string; aside?: true }[] = [];
  /** Decided against: it doesn't come back. Decided for, and different again since: then it is a new question. */
  private asks(key: string): boolean {
    return !["dismissed", "kept", "corrected"].includes(this.proposals.get(key)?.state ?? "open");
  }
  private question = (kind: ProposalKind, about: string, suggested: unknown) => sha(canonical([kind, this.source.id, this.d.customerId, about, suggested])).slice(0, 40);
  /** Puts it before somebody. */
  private propose(kind: ProposalKind, reason: ProposalReason, p: { what: string; suggested: unknown; current?: unknown; assetId?: string; spaceId?: string; observedAt: Date; about: string }, why: string) {
    // A new asset is one question, whatever else the source says about it by then.
    const key = this.question(kind, p.about, kind === "new" ? null : p.suggested);
    this.out.proposals.set(key, {
      id: newId(), key, sourceId: this.source.id, runId: this.d.runId ?? null, customerId: this.d.customerId, spaceId: p.spaceId ?? null, assetId: p.assetId ?? null, kind, what: p.what, current: p.current ?? null, suggested: p.suggested, reason,
      state: "open", findingId: this.d.origin?.findingId ?? null, engagementId: this.d.origin?.engagementId ?? null, observedAt: iso(p.observedAt), createdAt: iso(this.receivedAt),
    });
    this.asked.push({ key, why });
  }
  /** The report without its raw part: that is kept once there is an asset. */
  private bare(w: Wanted) {
    const { record: _, ...rest } = w.report;
    const network = w.report.network ?? this.d.network;
    return clean({ ...rest, observedAt: w.exactAt, ...(network && { network }) }).value;
  }

  private retire(draft: Draft, w: Wanted) {
    const { row } = draft;
    if (w.report.retired) {
      // Only its other name or address is gone.
      if (this.as) return void w.why.push(`It is part of ${row.key} here, which stays`);
      if (row.state !== "active" || (row.lastSeenAt && row.lastSeenAt > w.observedAt)) return;
      // It said so before, and was wrong: it was seen after that. A register that isn't kept up doesn't put it away every day.
      if (row.retiredBy === this.source.id && w.report.seen === false && !this.d.held) return void w.why.push(`${row.key} was seen after ${this.source.name} first said that it is gone, so it stays`);
      const mode = this.mode(this.source.may.creates);
      if (mode === "review") this.propose("retire", "retired", { what: row.key, suggested: { state: "retired" }, current: { state: row.state }, assetId: row.id, observedAt: w.observedAt, about: `${row.id} ${row.revision}` }, "That it is gone waits for approval");
      if (mode === "auto") this.changed(draft, "state", "state", row.state, "retired", w.observedAt), (draft.row = { ...row, state: "retired", retiredAt: w.observedAt, retiredBy: this.source.id });
      return;
    }
    if (this.sees(w)) this.back(draft, w.observedAt);
    // The one that said it is gone says that it is there.
    else if (!this.d.held && row.retiredBy === this.source.id && w.observedAt > row.retiredAt!) {
      this.back(draft, w.observedAt);
      draft.row = { ...draft.row, retiredAt: null, retiredBy: null };
      draft.seen = true;
    }
  }
  /** Somebody put it away on purpose; what only went by itself comes back when it is seen again. */
  private back(draft: Draft, at: Date) {
    const { row } = draft;
    if (row.state === "active" || (row.winners as Record<string, unknown> | null)?.["@state"] || at <= later(row.lastSeenAt, row.retiredAt ?? new Date(0))) return;
    this.changed(draft, "state", "state", row.state, "active", at);
    draft.row = { ...row, state: "active" };
  }

  /** What the source sent, as it sent it. */
  private record(draft: Draft, w: Wanted): string | null {
    const { records } = this.known.policy;
    if (!w.report.record || !records.keep) return null;
    const { value, removed, cut } = clean(w.report.record.data, { bytes: records.maxKb * 1024, text: Math.min(records.maxKb * 1024, 64 * 1024) });
    const body = JSON.stringify(value);
    const id = newId();
    const hash = sha(`${this.d.customerId ?? "own"} ${draft.row.id} ${body}`);
    this.out.records.push({ id, assetId: draft.row.id, sourceId: this.source.id, runId: this.d.runId ?? null, externalId: w.report.externalId ?? "", format: w.report.record.format, hash, body, size: Buffer.byteLength(body), removed: removed.slice(0, 500), cut: cut.slice(0, 500), observedAt: iso(w.observedAt), receivedAt: iso(this.receivedAt) });
    return hash;
  }

  // ── Values ──

  private values(draft: Draft, w: Wanted, record: string | null) {
    const r = w.report;
    const { finder, defs, mapping } = this.known;
    const host = r.hosting;
    // Only for one that is new, when a person writes it: what they change by hand is what they say, and no more.
    const guess = w.type === "ip" && !host?.provider && (!this.d.held || draft.isNew) ? [r.hostname, ...(r.names ?? [])].map((n) => (n ? hostingOf(n.toLowerCase()) : null)).find(Boolean) : null;
    const given: Record<string, unknown> = {
      // What another one was called before it became part of this one isn't what this one is called.
      ...(!this.as && { name: r.name ?? (!NAMED.includes(w.type) || draft.isNew || w.key === draft.row.key ? undefined : r.value.trim()) }),
      hostname: r.hostname && (hostKey(r.hostname) ? r.hostname.trim().replace(/\.$/, "") : r.hostname.trim()),
      os: r.os,
      provider: host?.provider !== undefined && (host.provider || this.d.held) ? providerKey(host.provider) : guess?.provider,
      region: host?.region ?? guess?.region,
      asn: host?.asn, asnName: host?.asnName, country: host?.country,
      ...(r.system !== undefined && { system: r.system }),
      ...(r.environment !== undefined && { [ENVIRONMENT_FIELD]: r.environment }),
      ...(r.owner !== undefined && { [OWNER_FIELD]: r.owner }),
      ...(r.team !== undefined && { [TEAM_FIELD]: r.team }),
    };
    // Without what is secret: a field isn't a way around that.
    const { fields: own } = applyMapping(r.fields ?? {}, mapping.fields.length && r.record ? clean(r.record.data).value : null, mapping);
    if (typeof own.provider === "string") own.provider = providerKey(own.provider);
    Object.assign(given, own);

    for (const [field, raw] of Object.entries(given)) {
      // Not said, or empty: not knowing something is no reason to forget it. A person empties a field on purpose.
      if (raw === undefined || (isNothing(raw) && !this.d.held)) continue;
      const def = defs.get(field);
      const column = COLUMN_FACTS.includes(field);
      if (!def && !column) {
        w.why.push(`There is no field called ${field} here`);
        continue;
      }
      if (def && !this.d.held && !mayFill(def, this.source.kind as never)) continue;
      if (def && !appliesTo(def, draft.row.type as AssetType)) continue;
      let read: FieldRead;
      if (field === "system") {
        const id = typeof raw === "string" ? finder.system(raw) : null;
        read = raw === null ? { value: null } : id ? { value: id } : { error: `There is no system called ${String(raw).slice(0, 100)} for this customer` };
      } else read = def ? readField(def, raw, finder) : { value: typeof raw === "string" ? short(raw, 300) : raw };
      if ("error" in read) w.why.push(read.error);
      else this.value(draft, w, field, read.value, record, read.warning);
    }
    // It comes in without it, and whoever looks at the delivery sees what is missing.
    if (draft.isNew) for (const def of defs.values()) if (def.required && appliesTo(def, w.type) && !draft.facts.some((f) => f.field === def.key && !isNothing(f.value))) w.why.push(`${def.label} has to be filled in`);
    if (r.tags) {
      const tags = [...new Set(r.tags)];
      const mode = this.mode(this.source.may.tags);
      const have = new Set([...draft.row.tags, ...draft.row.inheritedTags].map((t) => t.toLowerCase()));
      const news = tags.filter((t) => !have.has(t.toLowerCase()));
      if (mode === "auto") this.fact(draft, "tags", tags, { at: w.observedAt, record });
      else if (mode === "review" && news.length) this.propose("value", "not_trusted", { what: "tags", suggested: news, current: draft.row.tags, assetId: draft.row.id, observedAt: w.observedAt, about: draft.row.id }, "Tags wait for approval");
    }
  }

  private value(draft: Draft, w: Wanted, field: string, value: unknown, record: string | null, warning?: string) {
    const mode = this.mode(modeOf(this.source.may, field));
    if (mode === "never") return;
    this.answered.fields.push({ asset: draft.row.id, field, at: iso(w.observedAt)! });
    const now = this.current(draft, field);
    const label = this.known.defs.get(field)?.label ?? field;
    const ask = (reason: ProposalReason) =>
      this.propose("value", reason, { what: field, suggested: value, current: now, assetId: draft.row.id, observedAt: w.observedAt, about: `${draft.row.id} ${field}` }, warning ?? (reason === "conflict" ? `${label} is something else here` : `${label} waits for approval`));
    if (mode === "review") {
      if (sameValue(now, value)) return;
      // The other answer is newer than this one: nobody needs to look at old news.
      const newest = draft.facts.filter((f) => f.field === field).reduce((n, f) => Math.max(n, f.observedAt.getTime()), 0);
      if (newest <= w.observedAt.getTime()) ask(warning ? "person_unknown" : "not_trusted");
      return;
    }
    const isLater = this.fact(draft, field, value, { at: w.observedAt, record });
    if (!isLater || this.d.held) return;
    if (warning) ask("person_unknown");
    else if (draft.facts.some((f) => f.field === field && f.held && !sameValue(f.value, value))) ask("conflict");
  }

  /** What counts for a field right now, in this delivery. */
  private current(draft: { row: Asset; facts: readonly Fact[] }, field: string): unknown {
    const { is, contacts } = settle(draft.row, draft.facts, this.known.leads, this.known.kept);
    if (contacts.has(field)) return contacts.get(field)!.value;
    return field === "system" ? is.systemId : field === "tags" ? is.tags : COLUMN_FACTS.includes(field) ? is[field as "hostname"] : is.fields[field];
  }

  /** What this source says about a field. False: it said something newer already. */
  private fact(draft: Draft, field: string, value: unknown, o: { at: Date; record?: string | null; sourceId?: string; held?: boolean }): boolean {
    const sourceId = o.sourceId ?? this.source.id;
    const held = o.held ?? this.d.held ?? false;
    const before = draft.facts.find((f) => f.field === field && f.sourceId === sourceId);
    // Two that were merged both go on being seen. What the source says about the one that stayed counts, and not each of them by turns.
    const as = o.sourceId ? undefined : this.as;
    if (before && as && field !== "names" && !held && (before.origin as { as?: string } | null)?.as !== as) return false;
    if (before && !held && (before.observedAt > o.at || (before.observedAt.getTime() === o.at.getTime() && !sameValue(before.value, value) && canonical(before.value) > canonical(value)))) return false;
    if (before && before.held === held && before.observedAt.getTime() === o.at.getTime() && sameValue(before.value, value)) return true;
    const next = { id: before?.id ?? newId(), field, sourceId, value, held, observedAt: o.at, origin: as ? { ...this.d.origin, as } : (this.d.origin ?? null), byId: this.d.byId ?? null, recordId: null, dirty: true };
    draft.facts = [...draft.facts.filter((f) => f !== before), next];
    return true;
  }

  // ── Services ──

  private services(draft: Draft, w: Wanted, record: string | null) {
    const r = w.report;
    const list = r.services ?? [];
    const mode = this.mode(this.source.may.sees);
    if (mode === "never") return;
    if (mode === "review") {
      if (r.names?.length || r.dns?.length || r.relations?.length || r.certificates?.length) w.why.push(`Names, DNS records, certificates and links from ${this.source.name} are left out as long as what it sees waits for approval`);
      for (const s of list) {
        const there = draft.services.get(portName(s));
        if (there && !s.completeRoutesFor && !s.endpoints?.some(e => e.method) && there.state === s.state && (!s.product || there.product === s.product) && (!s.version || there.version === s.version)) {
          // It says what is known already: nothing to ask, and one more who saw it.
          const at = s.observedAt ? instantOf(s.observedAt) : w.observedAt;
          if (this.sees(w) && s.state === "open" && at > there.lastSeenAt) draft.services.set(portName(s), { ...there, lastSeenAt: at, dirty: true });
          continue;
        }
        this.propose("service", "not_trusted", { what: portName(s), suggested: clean({ ...s, observedAt: undefined }).value, current: there ? { state: there.state, name: there.name, product: there.product, version: there.version } : null, assetId: draft.row.id, observedAt: w.observedAt, about: `${draft.row.id} ${portName(s)}` }, `${portName(s)} waits for approval`);
      }
      return;
    }
    for (const s of list) this.service(draft, w, s, record);
    for (const c of w.report.certificates ?? []) this.certificate(draft, null, c, w.observedAt);
    for (const transport of ["tcp", "udp"] as const) {
      const here = new Set(list.filter((s) => s.transport === transport).map((s) => s.port));
      // A scan of one of its addresses says nothing about what is open on the other.
      if (this.as || ![...draft.services.values()].some((s) => s.transport === transport && s.state === "open" && !here.has(s.port))) continue;
      // Read only now: a scan says the same thousand ports again for each address.
      const ranges = portRanges(w.report.scanned?.[transport] ?? "");
      if (!ranges) continue;
      for (const s of draft.services.values()) {
        if (s.transport !== transport || s.state !== "open" || here.has(s.port) || s.lastSeenAt >= w.observedAt || !ranges.some(([a, b]) => s.port >= a && s.port <= b)) continue;
        this.changed(draft, "service", portName(s), { state: s.state }, { state: "missing" }, w.observedAt);
        draft.services.set(portName(s), { ...s, state: "missing", goneAt: w.observedAt, dirty: true });
      }
    }
  }

  private service(draft: Draft, w: Wanted, s: ServiceReport, record: string | null) {
    const at = s.observedAt ? instantOf(s.observedAt) : w.observedAt;
    const exactAt = s.observedAt ?? w.exactAt;
    const name = portName(s);
    const before = draft.services.get(name);
    // That nothing is where nobody knew of anything is no news.
    if (!before && (s.state === "closed" || s.state === "missing")) return;
    const software = s.software?.map((x) => clean(x).value as NonNullable<ServiceReport["software"]>[number]);
    const main = software?.find((x) => x.part !== "o" && x.product) ?? software?.find((x) => x.product);
    const said = {
      name: short(s.name, 100).toLowerCase(),
      product: short(s.product ?? main?.product, 200),
      version: short(s.version ?? (s.product && s.product !== main?.product ? undefined : main?.version), 100),
    };
    const data: ServiceData = {
      ...(s.protocols?.length && { protocols: s.protocols }),
      ...(s.banner && { banner: short(s.banner, 2000) }),
      ...(software?.length && { software }),
      ...(s.fingerprints?.length && { fingerprints: s.fingerprints.map(({ kind, value }) => ({ kind, value })) }),
    };
    // Older than the scan that didn't find it any more: that one knows better.
    const isLater = !before || at >= later(before.goneAt, before.lastSeenAt);
    // A port scan without a name, or with only a guess, doesn't take away the name that a better one found. A person empties it on purpose.
    const pick = (k: "name" | "product" | "version") => (before && (!isLater || before.held || (!said[k] && !(this.d.held && s[k] === "")) || (k === "name" && s.guessed && before.name)) ? (k === "version" && isLater && !before.held && said.product && said.product !== before.product ? "" : before[k]) : said[k]);
    const next = {
      id: before?.id ?? newId(), assetId: draft.row.id, transport: s.transport, port: s.port,
      state: isLater ? s.state : before.state, name: pick("name"), product: pick("product"), version: pick("version"),
      tls: isLater ? (s.tls ?? (s.certificate ? true : (before?.tls ?? false))) : before.tls,
      data: (isLater ? { ...(before?.data as object), ...data } : { ...data, ...(before.data as object) }) as Row<"InventoryService">["data"],
      held: before?.held ?? !!this.d.held, sourceId: isLater ? this.source.id : before.sourceId, firstSeenAt: earlier(before?.firstSeenAt ?? null, at), lastSeenAt: later(before?.lastSeenAt ?? null, at), goneAt: isLater ? null : before.goneAt,
      // Of two that were merged: found at the one that went, and at that one only.
      asId: before && (!before.asId || before.asId !== this.as) ? null : (this.as ?? null), isNew: !before || !!before.isNew,
    };
    const facts = (x: { state: string; name: string; product: string; version: string }) => ({ state: x.state, name: x.name, product: x.product, version: x.version });
    if (!before || canonical(facts(before)) !== canonical(facts(next))) this.changed(draft, "service", name, before ? facts(before) : null, facts(next), at);
    const same = before && canonical({ ...before, dirty: 0, isNew: 0 }) === canonical({ ...next, dirty: 0, isNew: 0 });
    if (!same) draft.services.set(name, { ...next, dirty: true });

    // What was seen, whole: the page shows it, and a later delivery is compared with it.
    const { observedAt: _, endpoints, certificate, ...seen } = s;
    const whole = clean({ ...seen, ...(software && { software }), ...(s.fingerprints && { fingerprints: s.fingerprints.map(({ observedAt: _at, ...f }) => f) }), ...(endpoints && { endpoints: endpoints.map(({ observedAt: _at, openapi: _spec, responseSample: _sample, ...e }) => e) }), ...(certificate && { certificate: certificate.sha256 }) }).value;
    this.observe(draft.row.id, next.id, "service", `${draft.row.id} ${name} ${canonical(whole)}`, whole as object, at, exactAt, record);

    const routes = [...(endpoints ?? [])];
    if (s.completeRoutesFor) {
      const host = domainKey(s.completeRoutesFor) ?? s.completeRoutesFor.toLowerCase();
      const listed = new Set(routes.map(e => e.method + " " + e.path));
      // A full list speaks only for this source, service and host. A missing item is not a confirmed removal.
      for (const old of this.byService.get(next.id) ?? []) {
        if (old.method && old.host === host && old.sourceId === this.source.id &&
            !listed.has(old.method + " " + old.path) && (old.data as EndpointData).routeState !== "removed") {
          routes.push({ host, path: old.path, method: old.method as HttpMethod, kind: "http", routeState: "missing" });
        }
      }
    }
    for (const e of routes) {
      const [host, path, kind] = [e.host ? (domainKey(e.host) ?? short(e.host, 253).toLowerCase()) : "", short(e.path || "/", 1000), (e.kind || "http").toLowerCase()];
      const when = e.observedAt ? instantOf(e.observedAt) : at;
      const method = e.method ?? "";
      const key = `${next.id} ${host} ${path} ${kind} ${method}`;
      const old = this.out.endpoints.get(key) ?? this.endpoints.get(key);
      const last = old ? new Date(old.lastSeenAt as string | Date) : null;
      const first = old ? new Date(old.firstSeenAt as string | Date) : null;
      const state = e.routeState ?? "observed";
      if (!old && state !== "observed") continue;
      const previous = (old?.data ?? {}) as EndpointData;
      const facts: EndpointData = clean({ responses: e.responses ?? (method && previous.routeState === state ? previous.responses : []) ?? [], technologies: e.technologies ?? (method ? previous.technologies : []) ?? [] }).value as EndpointData;
      const newer = !last || when >= new Date(previous.reportedAt ?? last);
      const id = old?.id ?? newId();
      if (method && newer) {
        facts.summary = e.summary ?? previous.summary;
        facts.auth = e.auth ?? previous.auth;
        facts.apiVersion = e.apiVersion ?? previous.apiVersion;
        facts.routeState = state;
        facts.reportedAt = when.toISOString();
        const beforeHash = previous.schemaHash ?? (previous.openapi ? sha(canonical(previous.openapi)) : undefined);
        const hash = e.openapi === null ? undefined : e.openapi ? sha(canonical(e.openapi)) : beforeHash;
        const changed = hash !== beforeHash;
        const changes: string[] = [];
        if (!old) changes.push("added");
        else {
          if (state !== previous.routeState) changes.push(state === "observed" ? "restored" : state);
          if (facts.responses?.at(-1)?.status !== previous.responses?.at(-1)?.status) changes.push("status");
          if (facts.auth !== previous.auth || facts.summary !== previous.summary || facts.apiVersion !== previous.apiVersion) changes.push("details");
        }
        if (changed) changes.push(hash ? "schema" : "cleared");
        facts.revision = (previous.revision ?? 0) + (changes.length ? 1 : 0);
        if (hash) {
          facts.schemaHash = hash;
          facts.schemaVersion = changed ? facts.revision : previous.schemaVersion;
          facts.schemaAt = changed ? when.toISOString() : previous.schemaAt;
        }
        if (changes.length) {
          this.out.revisions.push({
            id: newId(), endpointId: id, version: facts.revision, observedAt: facts.reportedAt, sourceId: this.source.id,
            state, status: facts.responses?.at(-1)?.status ?? null, changes, schemaVersion: facts.schemaVersion ?? null,
            operation: changed ? e.openapi ?? null : null,
          });
        }
        // Samples are current-only. Never copy their content into the journal.
        if (e.responseSample !== null && (e.responseSample || previous.responseSample)) {
          facts.responseSample = e.responseSample ?? previous.responseSample;
          facts.sampleAt = e.responseSample ? when.toISOString() : previous.sampleAt;
        }
      }
      if (last && first && when.getTime() === last.getTime() && canonical(old!.data) === canonical(facts)) continue;
      const seen = state === "observed";
      this.out.endpoints.set(key, { id, serviceId: next.id, host, path, kind, method, data: newer ? facts : old!.data, sourceId: newer ? this.source.id : old!.sourceId, firstSeenAt: iso(seen ? earlier(first, when) : first!), lastSeenAt: iso(seen ? later(last, when) : last!) });
    }
    if (certificate) this.certificate(draft, next.id, certificate, at);
  }

  private observe(assetId: string, serviceId: string | null, kind: string, content: string, data: object, at: Date, exactAt: string, record: string | null) {
    const hash = sha(content);
    const list = this.observed.get(hash) ?? [];
    // The same as before: the row goes on, unless it was seen within that time already.
    const within = list.find((o) => at >= o.firstAt && at <= o.lastAt);
    if (within) return;
    const last = list.reduce<Seen | null>((a, b) => (a && a.lastAt > b.lastAt ? a : b), null);
    if (last && at > last.lastAt) {
      this.out.seenAgain.push({ id: last.id, lastAt: iso(at), exactAt, times: last.times + 1, runId: this.d.runId ?? last.runId });
      this.observed.set(hash, list.map((o) => (o === last ? { ...o, lastAt: at, times: o.times + 1 } : o)));
      return;
    }
    const row = { id: newId(), assetId, serviceId, sourceId: this.source.id, runId: this.d.runId ?? null, recordHash: record, kind, hash, data, firstAt: iso(at), lastAt: iso(at), exactAt, times: 1, receivedAt: iso(this.receivedAt) };
    this.out.observations.push(row);
    this.observed.set(hash, [...list, { ...row, firstAt: at, lastAt: at }]);
  }

  private certificate(draft: Draft, serviceId: string | null, c: CertificateReport, at: Date) {
    const key = `${this.d.customerId ?? "own"}:${c.sha256}`;
    this.out.certificates.set(key, {
      id: newId(), key, customerId: this.d.customerId, sha256: c.sha256, subject: c.subject ?? "", issuer: c.issuer ?? "", names: [...new Set((c.names ?? []).map((n) => domainKey(n) ?? n.toLowerCase()))], serial: c.serial ?? "",
      notBefore: c.notBefore ? iso(instantOf(c.notBefore)) : null, notAfter: c.notAfter ? iso(instantOf(c.notAfter)) : null, chain: c.chain ?? [], data: {}, createdAt: iso(this.receivedAt),
    });
    const use = `${c.sha256}:${draft.row.id}:${serviceId ?? ""}`;
    const all = this.uses.get(draft.row.id) ?? [];
    const old = all.find((u) => u.key === use);
    // Of the same place, from the same source.
    const others = serviceId ? all.filter((u) => u.serviceId === serviceId && u.key !== use && u.sourceId === this.source.id) : [];
    const endedAt = overSince(old, others, at);
    if ((!old || old.endedAt) && !endedAt) this.changed(draft, "certificate", c.names?.[0] ?? c.subject ?? c.sha256.slice(0, 16), null, { sha256: c.sha256, notAfter: c.notAfter ?? null }, at);
    if (!old || at > old.lastSeenAt || at < old.firstSeenAt) this.out.uses.set(use, { id: old?.id ?? newId(), certificateKey: key, assetId: draft.row.id, serviceId, key: use, sourceId: this.source.id, firstSeenAt: iso(earlier(old?.firstSeenAt ?? null, at)), lastSeenAt: iso(later(old?.lastSeenAt ?? null, at)), endedAt: iso(endedAt) });
    // Another one in its place, and the source that showed the old one says so.
    for (const u of others) if (!u.endedAt && at > u.lastSeenAt) this.out.usesEnded.push({ id: u.id, endedAt: iso(at) });
  }

  private exposure(draft: Draft, w: Wanted) {
    const mode = this.mode(this.source.may.exposure);
    for (const e of w.report.exposure ?? []) {
      const at = e.observedAt ? instantOf(e.observedAt) : w.observedAt;
      const via = e.via ? (domainKey(e.via) ?? short(e.via, 253)) : "";
      const service = e.port === undefined ? null : draft.services.get(`${e.port}/${e.transport ?? "tcp"}`);
      if (mode === "never") continue;
      if (mode === "review") {
        const same = draft.exposures.filter((x) => x.level === e.level && x.via === via);
        // One more who says what is known already: it doesn't get old then.
        if (same.length) draft.exposures = draft.exposures.map((x) => (same.includes(x) && !x.held && at > x.observedAt ? { ...x, observedAt: at, dirty: true } : x));
        else this.propose("exposure", "not_trusted", { what: via || e.level, suggested: { ...e, via, observedAt: undefined }, current: { level: draft.row.exposure, via: draft.row.exposedVia }, assetId: draft.row.id, observedAt: at, about: draft.row.id }, "From where it can be reached waits for approval");
        continue;
      }
      const key = `${draft.row.id}:${this.source.id}:${service?.id ?? ""}:${via}${this.as ? `|${this.as}` : ""}`;
      const old = draft.exposures.find((x) => x.key === key);
      if (old && old.observedAt >= at && !this.d.held) continue;
      draft.exposures = [...draft.exposures.filter((x) => x !== old), { id: old?.id ?? newId(), assetId: draft.row.id, serviceId: service?.id ?? null, sourceId: this.source.id, key, level: e.level, how: e.how ?? (via ? "gateway" : "direct"), via, note: short(e.note, 500), held: !!this.d.held, observedAt: at, byId: this.d.byId ?? null, dirty: true }];
    }
  }

  // ── Names, and what belongs together ──

  private names(draft: Draft, w: Wanted) {
    const r = w.report;
    if (this.mode(this.source.may.sees) !== "auto") return;
    const names = [...new Set([...(r.names ?? []), r.hostname ?? ""].map((n) => domainKey(n) ?? "").filter((n) => n && n !== w.key))];
    if (names.length) {
      const old = draft.facts.find((f) => f.field === "names" && f.sourceId === this.source.id);
      // One source can see a name today and another one tomorrow, with the address at both.
      const all = [...new Set([...((old?.value as string[] | undefined) ?? []), ...names])].slice(-200);
      const news = names.filter((n) => !(old?.value as string[] | undefined)?.includes(n));
      if (news.length || !old) {
        this.fact(draft, "names", all, { at: later(old?.observedAt ?? null, w.observedAt) });
        if (!draft.isNew) for (const n of news) this.changed(draft, "name", n, null, n, w.observedAt);
        else draft.touched = true;
      }
    }
    if (w.type === "ip") for (const n of names) if (n.includes(".")) this.domain(n, draft, w);

    if (w.type !== "domain") return;
    const mine = this.dns.get(draft.row.id) ?? [];
    for (const [type, list] of grouped(r.dns ?? [], (x) => x.type)) {
      const said = list.map((x) => ({ ...x, value: ["A", "AAAA"].includes(type) ? assetKeyOf(x.value) : ["CNAME", "NS", "PTR"].includes(type) ? (domainKey(x.value) ?? x.value) : short(x.value, 4000) }));
      const others = mine.filter((y) => y.type === type && y.sourceId === this.source.id && !said.some((x) => x.value === y.value));
      for (const x of said) {
        const { value } = x;
        const at = x.observedAt ? instantOf(x.observedAt) : w.observedAt;
        const key = `${draft.row.id} ${type} ${value}`;
        const old = mine.find((y) => y.type === type && y.value === value);
        const endedAt = x.endedAt ? instantOf(x.endedAt) : overSince(old, others, at);
        if ((!old || old.endedAt) && !endedAt) this.changed(draft, "relation", type, null, value, at);
        if (old && !old.endedAt && endedAt) this.changed(draft, "relation", type, value, null, endedAt), this.left.push({ from: draft.row.id, ip: value, at: endedAt });
        if (!old || at > old.lastSeenAt || at < old.firstSeenAt || (endedAt && !old.endedAt)) this.out.dns.set(key, { id: old?.id ?? newId(), assetId: draft.row.id, type, value, ttl: x.ttl ?? null, sourceId: this.source.id, firstSeenAt: iso(earlier(old?.firstSeenAt ?? null, at)), lastSeenAt: iso(later(old?.lastSeenAt ?? null, at)), endedAt: iso(endedAt) });
        const ip = ["A", "AAAA"].includes(type) && !endedAt ? parseIp(value) : null;
        if (ip) this.pointsAt.push({ draft, kind: "resolves_to", type: "ip", key: value, network: isPrivate(ip.key) ? undefined : null, at, quiet: true });
      }
      // The other records of this kind that the same source showed are gone.
      for (const y of others) {
        if (y.endedAt || w.observedAt <= y.lastSeenAt) continue;
        this.out.dnsEnded.push({ id: y.id, endedAt: iso(w.observedAt) });
        this.changed(draft, "relation", type, y.value, null, w.observedAt);
        if (type === "A" || type === "AAAA") this.left.push({ from: draft.row.id, ip: y.value, at: w.observedAt });
      }
    }
  }

  /** Names that don't lead to an address any more. */
  private readonly left: { from: string; ip: string; at: Date }[] = [];

  /** A name that leads to an address. It becomes an asset where the domain above it is one; otherwise somebody is asked about that domain. */
  private domain(name: string, to: Draft, w: Wanted) {
    const pub = this.space(null);
    const id = this.ids.get(`${pub.id} domain ${name}`);
    const above = registeredDomain(name);
    if (!id && !this.registered.has(above)) {
      if (hostingOf(name) || isCounted(name, to.row.key) || INSIDE.test(name) || this.source.may.creates === "never" || (this.source.may.types.length && !this.source.may.types.includes("domain"))) return;
      this.propose("new", "incomplete", { what: above, suggested: { type: "domain", value: above, observedAt: w.exactAt }, current: { seenAs: name, on: to.row.key }, spaceId: pub.isNew ? undefined : pub.id, observedAt: w.observedAt, about: `${pub.key} domain ${above}` }, `Is ${above} a domain of this customer?`);
      // One question, however many addresses lead to it: only the first of them mentions it.
      const question = `question ${above}`;
      if (this.made.has(question)) this.asked.pop();
      else this.asked.at(-1)!.aside = true;
      this.made.add(question);
      return;
    }
    const mode = this.mode(this.source.may.creates);
    if (!id && mode !== "auto") return;
    const from = id ? this.drafts.get(id)! : this.create("domain", name, name, pub, undefined, w.observedAt);
    if (this.sees(w)) this.back(from, w.observedAt);
    if (this.sees(w) || !id) this.sight(from, w.observedAt);
    this.relation(from, to.row.id, "resolves_to", w.observedAt);
  }

  private readonly pointsAt: { draft: Draft; kind: RelationKind; type: AssetType; key: string; network: string | null | undefined; at: Date; quiet?: boolean; w?: Wanted }[] = [];
  private relate(draft: Draft, w: Wanted) {
    if (this.mode(this.source.may.sees) !== "auto") return;
    for (const r of w.report.relations ?? []) {
      if (this.source.may.types.length && !this.source.may.types.includes(r.to.type)) {
        w.why.push(`${this.source.name} may not link to this kind of asset`);
        continue;
      }
      const id = identify(r.to.type, r.to.value);
      if ("error" in id) w.why.push(id.error);
      else this.pointsAt.push({ draft, kind: r.kind, type: id.type, key: id.key, network: id.isPublic ? null : (w.report.network ?? this.d.network), at: r.observedAt ? instantOf(r.observedAt) : w.observedAt, w });
    }
  }
  /** Once all assets of this part are there, because they can point at each other. */
  private link() {
    for (const p of this.pointsAt) {
      const spaces = p.network === undefined ? [...this.spaces.values()].filter((s) => s.kind === "internal") : [this.space(p.network)];
      const ids = spaces.flatMap((s) => this.ids.get(`${s.id} ${p.type} ${p.key}`) ?? []);
      if (ids.length === 1) this.relation(p.draft, ids[0]!, p.kind, p.at, !!p.w);
      else if (!p.quiet) p.w!.why.push(ids.length ? `${p.key} is in more than one network` : `${p.key} isn't in the inventory, so it can't be tied to it`);
    }
  }
  private relation(from: Draft, toId: string, kind: RelationKind, at: Date, explicit = false) {
    if (from.row.id === toId) return;
    const key = `${from.row.id} ${toId} ${kind}`;
    const old = this.relations.get(key);
    // An explicitly maintained link, including a deliberate end, wins over automatic observations.
    if (old?.held) return;
    const planned = this.out.relations.get(key);
    // It was over after that.
    const endedAt = old?.endedAt && at <= old.endedAt ? old.endedAt : null;
    if (explicit && !endedAt) this.linked?.add(key);
    if ((!old || old.endedAt) && !planned && !endedAt) this.changed(from, "relation", kind, null, this.drafts.get(toId)?.row.key ?? toId, at);
    if (old && (!old.endedAt || endedAt) && at <= old.lastSeenAt && at >= old.firstSeenAt) return;
    const previous = (old?.data ?? {}) as { inactive?: { start: string; end: string }[] };
    const data = old?.endedAt && !endedAt
      ? { ...previous, inactive: [...(previous.inactive ?? []), { start: old.endedAt.toISOString(), end: at.toISOString() }] }
      : previous;
    this.out.relations.set(key, { id: old?.id ?? planned?.id ?? newId(), fromId: from.row.id, toId, kind, data, sourceId: this.source.id, held: old?.held ?? !!this.d.held, firstSeenAt: iso(earlier(old?.firstSeenAt ?? null, at)), lastSeenAt: iso(later(old?.lastSeenAt ?? null, at)), endedAt: iso(endedAt) });
  }

  // ── What it comes to ──

  private settleAll() {
    for (const draft of this.drafts.values()) {
      const { row } = draft;
      if (draft.facts.some((f) => f.dirty) || draft.isNew) {
        const { is, contacts } = settle(row, draft.facts, this.known.leads, this.known.kept);
        if (!draft.isNew) for (const c of valueChanges(row as unknown as Settled, is)) this.changed(draft, c.what === "tags" ? "tag" : "changed", c.what, c.before, c.after, c.observedAt, c.sourceId);
        for (const [field, c] of contacts) {
          if (!draft.facts.some((f) => f.field === field && f.dirty)) continue;
          const old = this.contactsNow(draft, field);
          if (!sameValue(old, c.value)) this.changed(draft, "changed", field, old, c.value, draft.facts.find((f) => f.field === field && f.sourceId === c.sourceId)?.observedAt ?? this.receivedAt, c.sourceId);
          this.out.contacts.set(`${row.id} ${field}`, { assetId: row.id, field, rows: contactRows(row.id, field, c.value, c.sourceId).map((x) => ({ id: newId(), ...x })) });
        }
        draft.row = { ...row, ...is, fields: is.fields as Asset["fields"], winners: is.winners as unknown as Asset["winners"] };
        draft.seen = true;
      }
      // A name that nobody said anything about follows its addresses (domainsFollow).
      const follows = row.type === "domain" && !draft.exposures.length;
      if (!follows && (draft.exposures.some((e) => e.dirty) || [...draft.services.values()].some((s) => s.dirty))) {
        const now = exposureNow(draft.row, draft.exposures, draft.services.values(), this.known.policy, this.receivedAt);
        if (now.level !== draft.row.exposure || now.via !== draft.row.exposedVia) {
          this.changed(draft, "exposure", "exposure", { level: draft.row.exposure, via: draft.row.exposedVia }, now, draft.row.lastSeenAt ?? this.receivedAt);
          draft.row = { ...draft.row, exposure: now.level, exposedVia: now.via };
        }
      }
      if (draft.touched && !draft.isNew) draft.row = { ...draft.row, revision: draft.row.revision + 1 };
    }
  }
  /**
   * What goes in the history. All that is known of something new was found together with it, so that is one line: a first
   * scan of a large network would otherwise have a line for each port, and all of it would count as changed.
   */
  private history(): Record<string, unknown>[] {
    const found = new Set(["service", "exposure", "certificate", "relation", "name", "tag", "changed", "filled"]);
    return this.out.changes.flatMap((c) => {
      const draft = this.drafts.get(c.assetId as string);
      if (!draft?.isNew) return [c];
      if (c.kind !== "created") return found.has(c.kind as string) ? [] : [c];
      const ports = [...draft.services.values()].filter((s) => s.state === "open").sort((a, b) => a.port - b.port).map(portName);
      return [ports.length ? { ...c, after: { ...(c.after as object), ports: ports.slice(0, 10), more: Math.max(0, ports.length - 10) } } : c];
    });
  }
  /** Who was in the field before this delivery. */
  private contactsNow(draft: Draft, field: string): Who[] {
    const w = settle(draft.row, draft.was, this.known.leads, this.known.kept).contacts.get(field);
    return isWho(this.known.kept.get(field)?.type ?? "") ? (w?.value ?? []) : [];
  }

  // ── Writing ──

  async write(): Promise<void> {
    const { db, out } = this;
    const drafts = [...this.drafts.values()];
    const touched = drafts.filter((d) => d.touched);
    const newSpaces = [...this.spaces.values()].filter((s) => s.isNew);
    // The internet is only worth a row once something is on it.
    await put(db, "InventorySpace", { id: "text", customerId: "text", key: "text", name: "text", kind: "text", note: "text", order: "integer" }, newSpaces.filter((s) => drafts.some((d) => d.isNew && d.row.spaceId === s.id)) as never, ["key"]);
    const rows = (list: Draft[]) => list.map((d) => ({ ...d.row, firstSeenAt: iso(d.row.firstSeenAt), lastSeenAt: iso(d.row.lastSeenAt), retiredAt: iso(d.row.retiredAt), createdAt: iso(d.row.createdAt), updatedAt: iso(d.touched ? this.receivedAt : d.row.updatedAt) }));
    await put(db, "InventoryAsset", ASSET, rows(drafts.filter((d) => d.isNew)), ["spaceId", "type", "key"]);
    const { id: _id, spaceId: _s, customerId: _c, type: _t, key: _k, ipKey: _i, ipLast: _l, prefix: _p, registered: _r, createdById: _b, createdAt: _a, ...changing } = ASSET;
    await change(db, "InventoryAsset", changing, rows(drafts.filter((d) => !d.isNew && (d.touched || d.seen))));

    await put(db, "InventoryExternal", { id: "text", assetId: "text", sourceId: "text", scope: "text", externalId: "text" }, [...out.externals.values()], ["sourceId", "scope", "externalId"], ["assetId"]);
    await put(db, "InventoryRecord", { id: "text", assetId: "text", sourceId: "text", runId: "text", externalId: "text", format: "text", hash: "text", body: "text", size: "integer", removed: "text[]", cut: "text[]", observedAt: "timestamp", receivedAt: "timestamp" }, out.records, ["sourceId", "hash"]);
    await put(
      db, "InventoryFact", { id: "text", assetId: "text", sourceId: "text", field: "text", value: "jsonb", held: "boolean", origin: "jsonb", observedAt: "timestamp", receivedAt: "timestamp", byId: "text", recordId: "text" },
      drafts.flatMap((d) => d.facts.filter((f) => f.dirty).map((f) => ({ ...f, assetId: d.row.id, observedAt: iso(f.observedAt), receivedAt: iso(this.receivedAt) }))),
      ["assetId", "field", "sourceId"], ["value", "held", "origin", "observedAt", "receivedAt", "byId", "recordId"], ["origin"],
    );
    const contacts = [...out.contacts.values()];
    if (contacts.length) {
      await db.run(sql`DELETE FROM "InventoryContact" c USING unnest(${contacts.map((c) => c.assetId)}::text[], ${contacts.map((c) => c.field)}::text[]) AS x(asset, field) WHERE c."assetId" = x.asset AND c."field" = x.field`);
      await put(db, "InventoryContact", { id: "text", assetId: "text", field: "text", userId: "text", groupId: "text", name: "text", sourceId: "text", order: "integer" }, contacts.flatMap((c) => c.rows), ["id"]);
    }
    await put(
      db, "InventoryService", { id: "text", assetId: "text", transport: "text", port: "integer", state: "text", name: "text", product: "text", version: "text", tls: "boolean", data: "jsonb", held: "boolean", sourceId: "text", firstSeenAt: "timestamp", lastSeenAt: "timestamp", goneAt: "timestamp", asId: "text" },
      drafts.flatMap((d) => [...d.services.values()].filter((s) => s.dirty).map((s) => ({ ...s, firstSeenAt: iso(s.firstSeenAt), lastSeenAt: iso(s.lastSeenAt), goneAt: iso(s.goneAt) }))),
      ["assetId", "transport", "port"], ["state", "name", "product", "version", "tls", "data", "held", "sourceId", "firstSeenAt", "lastSeenAt", "goneAt", "asId"],
    );
    await put(db, "InventoryEndpoint", { id: "text", serviceId: "text", host: "text", path: "text", kind: "text", method: "text", data: "jsonb", sourceId: "text", firstSeenAt: "timestamp", lastSeenAt: "timestamp" }, [...out.endpoints.values()], ["serviceId", "host", "path", "kind", "method"], ["data", "sourceId", "firstSeenAt", "lastSeenAt"]);
    if (out.revisions.length) {
      await put(db, "InventoryRouteRevision", {
        id: "text", endpointId: "text", version: "integer", observedAt: "timestamp", sourceId: "text", state: "text",
        status: "integer", changes: "text[]", schemaVersion: "integer", operation: "jsonb",
      }, out.revisions, ["endpointId", "version"], [], ["operation"]);
      // Trim only changed routes. Keep the schema that the oldest remaining version still references.
      const { keep, months, changes } = this.known.policy.history;
      const retained = keep === "months"
        ? sql`used."observedAt" >= (now() AT TIME ZONE 'UTC') - make_interval(months => ${months}::int)`
        : sql`used.version > (e.data->>'revision')::int - ${changes}::int`;
      const ids = out.revisions.filter(r => Number(r.version) > (keep === "changes" ? changes : 1)).map(r => String(r.endpointId));
      if (keep !== "all" && ids.length) {
        const cutoff = keep === "months"
          ? sql`r."observedAt" < (now() AT TIME ZONE 'UTC') - make_interval(months => ${months}::int)`
          : sql`r.version <= (e.data->>'revision')::int - ${changes}::int`;
        await db.run(sql`
          DELETE FROM "InventoryRouteRevision" r USING "InventoryEndpoint" e
          WHERE r."endpointId" = ANY(${ids}::text[]) AND r."endpointId" = e.id AND ${cutoff}
            AND r.version < (e.data->>'revision')::int
            AND (r.operation IS NULL OR NOT EXISTS (
              SELECT 1 FROM "InventoryRouteRevision" used WHERE used."endpointId" = r."endpointId"
                AND used."schemaVersion" = r.version AND used.version > r.version
                AND (used.version = (e.data->>'revision')::int OR ${retained})))`);
      }
    }
    // The same record from before keeps its id, so which one it is, is only known now.
    const hashes = [...new Set(out.observations.flatMap((o) => (o.recordHash as string | null) ?? []))];
    const kept = new Map(hashes.length ? (await db.InventoryRecord.where((r) => and(r.sourceId.eq(this.source.id), r.hash.in(hashes))).select("id", "hash").all()).map((r) => [r.hash, r.id]) : []);
    await put(
      db, "InventoryObservation", { id: "text", assetId: "text", serviceId: "text", sourceId: "text", runId: "text", recordId: "text", kind: "text", hash: "text", data: "jsonb", firstAt: "timestamp", lastAt: "timestamp", exactAt: "text", times: "integer", receivedAt: "timestamp" },
      out.observations.map(({ recordHash, ...o }) => ({ ...o, recordId: kept.get(recordHash as string) ?? null })), ["sourceId", "hash", "firstAt"],
    );
    await change(db, "InventoryObservation", { lastAt: "timestamp", exactAt: "text", times: "integer", runId: "text" }, [...new Map(out.seenAgain.map((o) => [o.id, o])).values()]);

    await put(db, "InventoryCertificate", { id: "text", key: "text", customerId: "text", sha256: "text", subject: "text", issuer: "text", names: "text[]", serial: "text", notBefore: "timestamp", notAfter: "timestamp", chain: "text[]", data: "jsonb", createdAt: "timestamp" }, [...out.certificates.values()], ["key"]);
    const uses = [...out.uses.values()];
    if (uses.length) {
      const ids = new Map((await db.InventoryCertificate.where((c) => c.key.in([...new Set(uses.map((u) => u.certificateKey as string))])).select("id", "key").all()).map((c) => [c.key, c.id]));
      await put(db, "InventoryCertificateUse", { id: "text", certificateId: "text", assetId: "text", serviceId: "text", key: "text", sourceId: "text", firstSeenAt: "timestamp", lastSeenAt: "timestamp", endedAt: "timestamp" }, uses.map((u) => ({ ...u, certificateId: ids.get(u.certificateKey as string) })), ["key"], ["firstSeenAt", "lastSeenAt", "endedAt"]);
    }
    await change(db, "InventoryCertificateUse", { endedAt: "timestamp" }, out.usesEnded);
    await put(db, "InventoryDns", { id: "text", assetId: "text", type: "text", value: "text", ttl: "integer", sourceId: "text", firstSeenAt: "timestamp", lastSeenAt: "timestamp", endedAt: "timestamp" }, [...out.dns.values()], ["assetId", "type", "value"], ["ttl", "sourceId", "firstSeenAt", "lastSeenAt", "endedAt"]);
    await change(db, "InventoryDns", { endedAt: "timestamp" }, out.dnsEnded);
    // Unless somebody saw it there later than that.
    if (this.left.length) {
      await db.run(sql`
        UPDATE "InventoryRelation" r SET "endedAt" = x.at
        FROM unnest(${this.left.map((l) => l.from)}::text[], ${this.left.map((l) => l.ip)}::text[], ${this.left.map((l) => iso(l.at))}::timestamp[]) AS x(name, ip, at)
        JOIN "InventoryAsset" a ON a.key = x.ip AND a.type = 'ip' AND a."customerId" IS NOT DISTINCT FROM ${this.d.customerId}
        WHERE r."fromId" = x.name AND r."toId" IN (a.id, a."mergedIntoId") AND r.kind = 'resolves_to' AND r."endedAt" IS NULL AND NOT r.held AND r."lastSeenAt" <= x.at`);
    }
    await put(db, "InventoryRelation", { id: "text", fromId: "text", toId: "text", kind: "text", data: "jsonb", sourceId: "text", held: "boolean", firstSeenAt: "timestamp", lastSeenAt: "timestamp", endedAt: "timestamp" }, [...out.relations.values()], ["fromId", "toId", "kind"], ["firstSeenAt", "lastSeenAt", "endedAt", "data"]);
    await put(
      db, "InventoryExposure", { id: "text", assetId: "text", serviceId: "text", sourceId: "text", key: "text", level: "text", how: "text", via: "text", note: "text", held: "boolean", observedAt: "timestamp", byId: "text" },
      drafts.flatMap((d) => d.exposures.filter((e) => e.dirty).map((e) => ({ ...e, observedAt: iso(e.observedAt) }))), ["key"], ["level", "how", "note", "held", "observedAt", "byId"],
    );
    await put(db, "InventoryChange", { id: "text", assetId: "text", customerId: "text", kind: "text", what: "text", before: "jsonb", after: "jsonb", sourceId: "text", byId: "text", runId: "text", observedAt: "timestamp", at: "timestamp" }, this.history(), ["id"], [], ["before", "after"]);
    await this.writeProposals();
    await this.afterwards(drafts.filter((d) => d.isNew), touched);
  }

  private async writeProposals() {
    // Whether it should be here isn't a question once it is. What this source says about it comes in on its own from now on.
    const { keys, domains, fields } = this.answered;
    if (keys.length) await this.db.run(sql`UPDATE "InventoryProposal" SET state = 'outdated' WHERE state = 'open' AND key = ANY(${keys}::text[]) AND reason = 'not_trusted'`);
    if (domains.length) await this.db.run(sql`UPDATE "InventoryProposal" SET state = 'outdated' WHERE state = 'open' AND kind = 'new' AND reason = 'incomplete' AND "customerId" IS NOT DISTINCT FROM ${this.d.customerId} AND what = ANY(${domains}::text[])`);
    const all = [...this.out.proposals.values()];
    // What a source says now about a field takes the place of what it said before, whether that has to be asked or not.
    if (fields.length) {
      await this.db.run(sql`UPDATE "InventoryProposal" p SET state = 'outdated' FROM unnest(${fields.map((f) => f.asset)}::text[], ${fields.map((f) => f.field)}::text[], ${fields.map((f) => f.at)}::timestamp[]) AS x(asset, field, at)
        WHERE p.state = 'open' AND p.kind = 'value' AND p."sourceId" = ${this.source.id} AND p."assetId" = x.asset AND p.what = x.field AND p."observedAt" <= x.at AND p.key <> ALL(${all.map((q) => q.key as string)}::text[])`);
    }
    if (!all.length) return;
    const again = all.filter((p) => this.asks(p.key as string));
    if (!again.length) return;
    await put(
      this.db, "InventoryProposal",
      { id: "text", key: "text", sourceId: "text", runId: "text", customerId: "text", spaceId: "text", assetId: "text", kind: "text", what: "text", current: "jsonb", suggested: "jsonb", reason: "text", state: "text", findingId: "text", engagementId: "text", observedAt: "timestamp", createdAt: "timestamp" },
      again, ["key"], ["runId", "spaceId", "current", "suggested", "reason", "state", "observedAt"], ["current"],
    );
    // The same for tags, ports and ways to reach it, which are asked about by what they are.
    const others = again.filter((p) => p.assetId && ["value", "exposure", "service"].includes(p.kind as string));
    if (others.length) {
      await this.db.run(sql`UPDATE "InventoryProposal" p SET state = 'outdated' FROM unnest(${others.map((v) => v.assetId as string)}::text[], ${others.map((v) => v.what as string)}::text[], ${others.map((v) => v.kind as string)}::text[], ${others.map((v) => v.observedAt as string)}::timestamp[]) AS x(asset, what, kind, at)
        WHERE p.state = 'open' AND p."sourceId" = ${this.source.id} AND p."assetId" = x.asset AND p.what = x.what AND p.kind = x.kind AND p."observedAt" <= x.at AND p.key <> ALL(${others.map((v) => v.key as string)}::text[])`);
    }
  }

  private async afterwards(news: Draft[], touched: Draft[]) {
    const { db, d } = this;
    // Those whose relations are new too: they aren't always touched themselves.
    const about = [...touched.map((n) => n.row.id), ...[...this.out.relations.values()].map((r) => r.fromId as string)];
    // A name that already pointed at an address which only now is an asset.
    const ips = news.filter((n) => n.row.type === "ip" && [...this.spaces.values()].some((s) => s.id === n.row.spaceId && s.kind === "public"));
    if (ips.length && this.registered.size) {
      await db.run(sql`
        INSERT INTO "InventoryRelation" (id, "fromId", "toId", kind, "sourceId", "firstSeenAt", "lastSeenAt")
        SELECT 'c' || substr(md5(r.id || x.id), 1, 24), r."assetId", x.id, 'resolves_to', r."sourceId", r."firstSeenAt", r."lastSeenAt"
        FROM "InventoryDns" r JOIN "InventoryAsset" a ON a.id = r."assetId" AND a."customerId" IS NOT DISTINCT FROM ${d.customerId}
        JOIN unnest(${ips.map((n) => n.row.id)}::text[], ${ips.map((n) => n.row.key)}::text[]) AS x(id, key) ON x.key = r.value
        WHERE r.type IN ('A', 'AAAA') AND r."endedAt" IS NULL ON CONFLICT DO NOTHING`);
    }
    if (about.length) await domainsFollow(db, about);
    if (this.known.policy.tags.inherit) {
      const inside = news.filter((n) => n.row.ipKey).map((n) => n.row.id);
      if (inside.length) await inheritTags(db, { spaces: [...new Set(news.map((n) => n.row.spaceId))], ids: inside });
      for (const n of touched) if (n.row.type === "network" && (n.row.tags.length || !n.isNew)) await inheritTags(db, { spaces: [n.row.spaceId], range: n.row });
    }
    await tidyHistory(db, touched.filter((t) => !t.isNew).map((t) => t.row.id), this.known.policy);
  }
}

const ASSET = {
  id: "text", spaceId: "text", customerId: "text", type: "text", key: "text", name: "text", hostname: "text", names: "text", ipKey: "text", ipLast: "text", prefix: "integer", registered: "text", exposure: "text", exposedVia: "text", environment: "text", systemId: "text",
  provider: "text", region: "text", asn: "float8", asnName: "text", country: "text", os: "text", tags: "text[]", inheritedTags: "text[]", fields: "jsonb", winners: "jsonb", sources: "text[]", firstSeenAt: "timestamp", lastSeenAt: "timestamp", state: "text", retiredAt: "timestamp", retiredBy: "text", revision: "integer", createdById: "text", createdAt: "timestamp", updatedAt: "timestamp",
} as const;

/**
 * A name is as reachable as the addresses it points to, as long as nobody said anything about the name itself. Works that out
 * again for these domains, and for those that point to these addresses.
 */
export const domainsFollow = (tx: Db, ids: readonly string[]) =>
  tx.run(sql`
    WITH names AS (
      SELECT id FROM "InventoryAsset" WHERE id = ANY(${[...new Set(ids)]}::text[]) AND type = 'domain'
      UNION SELECT "fromId" FROM "InventoryRelation" WHERE "toId" = ANY(${[...new Set(ids)]}::text[]) AND kind = 'resolves_to'
    ), found AS (
      SELECT s.id, (
        SELECT ip.key FROM "InventoryRelation" r JOIN "InventoryAsset" ip ON ip.id = r."toId"
        WHERE r."fromId" = s.id AND r.kind = 'resolves_to' AND r."endedAt" IS NULL AND ip.exposure = 'exposed' AND ip.state = 'active' ORDER BY ip.key LIMIT 1
      ) AS via FROM names s WHERE NOT EXISTS (SELECT 1 FROM "InventoryExposure" e WHERE e."assetId" = s.id)
    )
    UPDATE "InventoryAsset" a SET exposure = CASE WHEN f.via IS NULL THEN 'unknown' ELSE 'exposed' END, "exposedVia" = COALESCE(f.via, '')
    FROM found f WHERE a.id = f.id AND a.type = 'domain' AND a."exposedVia" <> COALESCE(f.via, '')`);

/** From where it can be reached. An address on the internet that answers is exposed without anybody having to say so. */
export function exposureNow(asset: Pick<Asset, "type" | "ipKey">, seen: readonly Row<"InventoryExposure">[], services: Iterable<Pick<Row<"InventoryService">, "state">>, policy: Policy, now: Date) {
  const is = exposureOf(seen.map((e) => ({ ...e, level: e.level as "exposed" })), now, policy.exposure.staleDays);
  if (is.level !== "unknown" || !policy.exposure.publicIsExposed || asset.type !== "ip" || !asset.ipKey || isPrivate(asset.ipKey)) return is;
  return [...services].some((s) => s.state === "open") ? { level: "exposed" as const, via: "" } : is;
}

/** Which addresses and networks: these, or those in a range, or all that is in these internal networks. */
export interface Tagging {
  spaces: readonly string[];
  ids?: readonly string[];
  range?: { ipKey: string | null; ipLast: string | null };
}
/** What stands on the networks around them. It goes out from the networks that have tags: there are few of those, and up to hundreds of thousands of addresses. */
export async function inheritTags(db: Db, { spaces, ids, range }: Tagging): Promise<void> {
  // Keys are 0-9 and a-f, so all of them come before a g, however the database sorts.
  const [from, to] = [range?.ipKey ?? "", range?.ipLast ?? "g"];
  const inRange = sql`a."spaceId" = ANY(${[...spaces]}::text[]) AND a.type IN ('ip', 'network') AND a."ipKey" >= ${from} AND a."ipKey" <= ${to} AND a."ipLast" <= ${to}`;
  // OFFSET 0: once for each network, by the index on addresses. The planner would rather compare each address with each network.
  const inside = ids
    ? sql`JOIN these a ON a."spaceId" = n."spaceId" AND a."ipKey" >= n."ipKey" AND a."ipLast" <= n."ipLast"`
    : sql`CROSS JOIN LATERAL (SELECT a.id FROM "InventoryAsset" a WHERE a."spaceId" = n."spaceId" AND a.type IN ('ip', 'network') AND a."ipKey" >= greatest(n."ipKey", ${from}) AND a."ipKey" <= least(n."ipLast", ${to}) AND a."ipLast" <= n."ipLast" OFFSET 0) a`;
  await db.run(sql`
    WITH tagged AS MATERIALIZED (
      SELECT id, "spaceId", "ipKey", "ipLast", tags FROM "InventoryAsset"
      WHERE "spaceId" = ANY(${[...spaces]}::text[]) AND type = 'network' AND state = 'active' AND "mergedIntoId" IS NULL AND cardinality(tags) > 0
    ), these AS ${asIs(ids ? "MATERIALIZED" : "NOT MATERIALIZED")} (
      SELECT a.id, a."spaceId", a."ipKey", a."ipLast", a."inheritedTags" FROM "InventoryAsset" a WHERE ${ids ? sql`a.id = ANY(${[...ids]}::text[]) AND a."ipKey" IS NOT NULL` : inRange}
    ), wanted AS (
      SELECT a.id, array_agg(DISTINCT tag ORDER BY tag) AS tags FROM tagged n ${inside} CROSS JOIN unnest(n.tags) AS tag WHERE a.id <> n.id GROUP BY a.id
    )
    UPDATE "InventoryAsset" t SET "inheritedTags" = x.tags
    FROM (SELECT a.id, COALESCE(w.tags, '{}') AS tags FROM these a LEFT JOIN wanted w ON w.id = a.id WHERE a."inheritedTags" <> COALESCE(w.tags, '{}')) x WHERE t.id = x.id`);
}

export type { AssetField };
