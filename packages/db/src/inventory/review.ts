import {
  EXPOSED_HOW, EXPOSURES, canonical, isNothing, isWho, mappingSchema, readField, sameValue, whoKey, winner,
  type AssetField, type AssetReport, type AssetType, type ProposalKind, type ProposalReason, type ServiceReport, type Who,
} from "@flawtrail/core/inventory";
import { isCounted, registeredDomain } from "@flawtrail/core/inventory/domains";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Db, Row } from "../client";
import { newId } from "../ids";
import { json } from "../query";
import { sql } from "../sql";
import { lockInventory, resettle, tagAssets, type By } from "./edit";
import { finderFor } from "./finder";
import { noLongerGiven } from "./gives";
import { InventoryError, portName, sha, takeIn, type Delivery } from "./intake";
import { keptOf, mergeAssets } from "./merge";
import { assetFields, byHand, withRules, type Source } from "./policy";
import { put } from "./put";
import { COLUMN_FACTS, grouped, leading, type Winner } from "./settle";

// What waits for somebody to decide (intake.ts makes it), and what each answer does. An answer is worked out like anything
// else that comes in: as a report of the source that said it, which somebody looked at. So history says who told us and who agreed.

type Asset = Row<"InventoryAsset">;
type Proposal = Row<"InventoryProposal">;

export type Decision =
  /** As it was suggested: the asset, the value, that the two are one, that it is gone, that nothing speaks for a value any more. */
  | { do: "accept" }
  /** What is here is right, or the two stay apart. */
  | { do: "keep" }
  /** Neither: it doesn't belong here. */
  | { do: "dismiss" }
  /** Something else than either of them. */
  | { do: "correct"; value: unknown }
  /** Who the names from elsewhere are. `remember`: the next time that source says one, it is known. */
  | { do: "match"; people: { name: string; user?: string; group?: string }[]; remember?: boolean }
  /** Which network an address is in that exists in several. */
  | { do: "network"; spaceId: string }
  /** It isn't a new one, but this one. */
  | { do: "asset"; assetId: string };
export type DecisionKind = Decision["do"];

const CAN: Record<ProposalKind, DecisionKind[]> = {
  new: ["accept", "asset", "dismiss"],
  value: ["accept", "keep", "correct", "dismiss"],
  service: ["accept", "keep", "correct", "dismiss"],
  relation: ["accept", "dismiss"],
  exposure: ["accept", "keep", "correct", "dismiss"],
  merge: ["accept", "keep"],
  retire: ["accept", "keep"],
};
/** What can be answered to a question. */
export function answersTo(p: Pick<Proposal, "kind" | "reason">): DecisionKind[] {
  const reason = p.reason as ProposalReason;
  if (p.kind === "new" && reason === "ambiguous") return ["network", "dismiss"];
  // A domain above names that were seen: there is nothing yet that it could be instead.
  if (p.kind === "new" && reason === "incomplete") return ["accept", "dismiss"];
  // It is about a value that is here, and that stays or goes.
  if (reason === "unsupported") return ["accept", "keep", "correct"];
  return [...(CAN[p.kind as ProposalKind] ?? ["dismiss"]), ...(reason === "person_unknown" ? (["match"] as const) : [])];
}

/** Why an answer isn't taken. */
export type Refusal = "gone" | "decided" | "changed" | "notThis" | "failed";
export class ReviewError extends InventoryError {
  constructor(
    readonly code: Refusal,
    message: string,
  ) {
    super(message);
  }
}

/** How things are right now, for one question. */
export interface Standing {
  /** What it is about. For a new one: the one that is here by now, if there is one. */
  asset: Asset | null;
  /** What counts there now, and who says so. */
  now: unknown;
  from: { sourceId: string; byId: string | null; at: string; held: boolean } | null;
  /** What would count after a yes. */
  would: unknown;
  /** An address in several networks: those, and what is there. */
  networks: { id: string; name: string; asset: Asset | null }[];
  /** The two that could be one: the other one. */
  other: Asset | null;
  /** Nobody has to answer any more: it is so already, or what it was about is gone. */
  over: boolean;
  /** Changes when any of this does. Whoever answers says which one they were looking at. */
  mark: string;
}

const PORT = ["state", "name", "product", "version"] as const;
const portOf = (s: Partial<Record<(typeof PORT)[number], unknown>>) => Object.fromEntries(PORT.map((k) => [k, s[k] ?? ""]));
/** A new asset as a question has it: a report. */
const reportOf = (p: Proposal) => p.suggested as unknown as AssetReport & { value: string };

/** What counts for a field of an asset. */
export function valueOf(asset: Asset, field: string, contacts: readonly Row<"InventoryContact">[], defs: ReadonlyMap<string, AssetField>): unknown {
  if (isWho(defs.get(field)?.type ?? "")) return contacts.filter((c) => c.field === field).sort((a, b) => a.order - b.order).map((c): Who => (c.userId ? { user: c.userId } : c.groupId ? { group: c.groupId } : { name: c.name }));
  if (field === "system") return asset.systemId;
  return COLUMN_FACTS.includes(field) || field === "tags" ? asset[field as "hostname"] : ((asset.fields as Record<string, unknown>)[field] ?? null);
}
/** Whether two answers for a field are the same one, whatever order its people are in. */
export const sameAnswer = (a: unknown, b: unknown) => (Array.isArray(a) && Array.isArray(b) ? sameValue(a.map(plain), b.map(plain)) : sameValue(a, b));
const plain = (v: unknown) => (v && typeof v === "object" ? whoKey(v as Who) : v);

/** How things are for each of these questions. All of one customer. */
export async function standings(db: Db, proposals: readonly Proposal[]): Promise<Map<string, Standing>> {
  const ids = proposals.flatMap((p) => [...(p.assetId ? [p.assetId] : []), ...(p.kind === "merge" ? [(p.suggested as { id?: string }).id ?? ""] : [])]);
  const customerId = proposals[0]?.customerId ?? null;
  const news = proposals.filter((p) => p.kind === "new");
  const services = proposals.filter((p) => p.kind === "service" && p.assetId);
  const [assets, contacts, facts, ports, there, spaces, exposures, relations, defs, sources, noMore] = await Promise.all([
    ids.length ? db.InventoryAsset.where((a) => a.id.in([...new Set(ids)])).all() : [],
    ids.length ? db.InventoryContact.where((c) => c.assetId.in([...new Set(ids)])).all() : [],
    ids.length ? db.InventoryFact.where((f) => and(f.assetId.in([...new Set(ids)]), f.field.in([...new Set(proposals.map((p) => p.what))]))).all() : [],
    services.length ? db.InventoryService.where((s) => s.assetId.in(services.map((p) => p.assetId!))).all() : [],
    news.length ? db.InventoryAsset.where({ customerId, mergedIntoId: null }).where((a) => a.key.in([...new Set(news.map((p) => p.what))])).all() : [],
    news.length ? db.InventorySpace.where({ customerId }).orderBy((s) => s.order.asc()).all() : [],
    ids.length ? db.InventoryExposure.where((e) => e.assetId.in([...new Set(ids)])).orderBy((e) => e.observedAt.desc()).all() : [],
    proposals.some((p) => p.kind === "relation") ? db.InventoryRelation.where((r) => and(r.fromId.in(ids), r.endedAt.isNull())).include("to", (a) => a.select("key")).all() : [],
    assetFields(db, { archived: true }),
    proposals.some((p) => p.reason === "unsupported") ? db.InventorySource.all() : [],
    noLongerGiven(db, proposals),
  ]);
  const leads = leading(sources.map(withRules));
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const byAsset = grouped(contacts, (c) => c.assetId);
  const out = new Map<string, Standing>();
  for (const p of proposals) {
    const s: Omit<Standing, "mark"> = { asset: assets.find((a) => a.id === p.assetId) ?? null, now: null, from: null, would: p.suggested, networks: [], other: null, over: false };
    const say = (sourceId: string, byId: string | null, at: Date | string, held: boolean) => (s.from = { sourceId, byId, at: new Date(at).toISOString(), held });
    const a = s.asset;
    if (p.kind === "new") {
      const r = reportOf(p);
      const here = there.filter((x) => x.type === r.type && x.key === p.what);
      if (p.reason === "ambiguous") {
        const those = new Set(((p.current as { networks?: { id: string }[] } | null)?.networks ?? []).map((n) => n.id));
        s.networks = spaces.filter((x) => x.kind === "internal").map((x) => ({ id: x.id, name: x.name, asset: here.find((y) => y.spaceId === x.id) ?? null })).filter((n) => those.has(n.id) || n.asset);
        s.over = !s.networks.length;
      } else {
        s.asset = here.find((x) => (p.spaceId ? x.spaceId === p.spaceId : r.network === undefined || spaces.some((y) => y.id === x.spaceId && (y.kind === "public" || y.name === r.network)))) ?? null;
        const seen = p.current as { seenAs?: string; on?: string } | null;
        s.over = p.reason === "incomplete" && (!!s.asset || isCounted(seen?.seenAs ?? "", seen?.on ?? ""));
      }
    } else if (!a || a.mergedIntoId) s.over = true;
    else if (p.reason === "unsupported") {
      const about = facts.filter((f) => f.assetId === a.id && f.field === p.what);
      const it = about.find((f) => f.sourceId === p.sourceId);
      const others = about.filter((f) => f !== it);
      s.now = p.current;
      if (it) say(it.sourceId, it.byId, it.observedAt, it.held);
      s.would = p.what === "tags" ? [...new Set(others.flatMap((f) => f.value as string[]))] : (winner(others, leads(p.what))?.value ?? null);
      // Taken away or changed meanwhile, or somebody else says the same now. The names that it is found under go with the hostname.
      s.over = p.what === "names" || !it || !sameAnswer(it.value, p.current) || others.some((f) => sameAnswer(f.value, p.current));
    }
    else if (p.kind === "value") {
      s.now = valueOf(a, p.what, byAsset.get(a.id) ?? [], byKey);
      const w = ((a.winners ?? {}) as unknown as Record<string, Winner>)[p.what];
      const f = facts.find((x) => x.assetId === a.id && x.field === p.what && (p.what === "tags" || x.sourceId === w?.source));
      if (f && !isNothing(s.now)) say(f.sourceId, f.byId, f.observedAt, f.held);
      const has = new Set(a.tags.map((t) => t.toLowerCase()));
      s.over = p.what === "tags" ? (p.suggested as string[]).every((t) => has.has(t.toLowerCase())) : p.reason !== "person_unknown" && sameAnswer(s.now, p.suggested);
    } else if (p.kind === "service") {
      const port = ports.find((x) => x.assetId === a.id && portName(x) === p.what);
      s.now = port ? portOf(port) : null;
      if (port?.sourceId) say(port.sourceId, null, port.lastSeenAt, port.held);
      const r = p.suggested as unknown as ServiceReport;
      s.over = !!port && port.state === r.state && (!r.name || port.name === r.name.toLowerCase()) && (!r.product || port.product === r.product) && (!r.version || port.version === r.version);
    } else if (p.kind === "exposure") {
      s.now = { level: a.exposure, via: a.exposedVia };
      const e = exposures.filter((x) => x.assetId === a.id && x.level === a.exposure).sort((x, y) => Number(y.held) - Number(x.held))[0];
      if (e) say(e.sourceId, e.byId, e.observedAt, e.held);
      const r = p.suggested as { level?: string; via?: string };
      s.over = a.exposure === r.level && a.exposedVia === (r.via ?? "");
    } else if (p.kind === "retire") {
      s.now = { state: a.state, lastSeenAt: a.lastSeenAt?.toISOString() ?? null };
      // Seen again since: then it isn't gone.
      s.over = a.state !== "active" || (!!a.lastSeenAt && a.lastSeenAt > p.observedAt);
    } else if (p.kind === "merge") {
      s.other = assets.find((x) => x.id === (p.suggested as { id?: string }).id) ?? null;
      s.over = !s.other || !!s.other.mergedIntoId;
    } else if (p.kind === "relation") {
      const r = p.suggested as { kind?: string; to?: { value?: string } };
      s.over = relations.some((x) => x.fromId === a.id && x.kind === r.kind && x.to?.key === r.to?.value?.toLowerCase());
    }
    // The finding was dismissed, the engagement is locked, or the settings changed.
    s.over ||= noMore.has(p.id);
    out.set(p.id, { ...s, mark: sha(canonical([s.would ?? null, s.now ?? null, s.asset?.id ?? "", s.other?.id ?? "", s.networks.map((n) => [n.id, n.asset?.id ?? ""])])).slice(0, 16) });
  }
  return out;
}

/** Puts away the questions that nobody has to answer any more. */
export const outdate = (db: Db, ids: readonly string[]) => (ids.length ? db.InventoryProposal.where((p) => and(p.id.in([...ids]), p.state.eq("open"))).updateAndCount({ state: "outdated" }) : Promise.resolve(0));

export interface Decided {
  id: string;
  /** outdated: nobody had to answer any more, and nothing was changed. */
  state: "accepted" | "kept" | "corrected" | "dismissed" | "outdated";
  /** The asset it was about, or that it became. */
  assetId: string | null;
}
const STATE: Record<DecisionKind, Exclude<Decided["state"], "outdated">> = { accept: "accepted", keep: "kept", dismiss: "dismissed", correct: "corrected", match: "accepted", network: "accepted", asset: "accepted" };

export interface Reviewer {
  byId: string | null;
}
/**
 * Answers one question. Throws a ReviewError when it was answered already, or when things aren't any more as they were for
 * whoever says so with a `mark` (standings()). Whether they may is for whoever calls this.
 */
export async function decide(db: Db, proposal: string | Pick<Proposal, "id">, decision: Decision, by: Reviewer, mark?: string): Promise<Decided> {
  const id = typeof proposal === "string" ? proposal : proposal.id;
  return db.transaction(async (tx) => {
    const p = await openOne(tx, id);
    if (!answersTo(p).includes(decision.do)) throw new ReviewError("notThis", "That isn't an answer to this question.");
    const is = (await standings(tx, [p])).get(p.id)!;
    if (is.over && decision.do !== "correct") {
      await outdate(tx, [id]);
      return { id, state: "outdated" as const, assetId: is.asset?.id ?? null };
    }
    if (mark !== undefined && mark !== is.mark) throw new ReviewError("changed", "It changed since you looked at it.");
    const state = STATE[decision.do];
    const person: By = { byId: by.byId, sourceId: (await byHand(tx)).id };
    const answer = new Answer(tx, p, is, person);
    const assetId = state === "kept" || state === "dismissed" ? (is.asset?.id ?? null) : await answer.give(decision);
    await close(tx, [id], state, by);
    return { id, state, assetId };
  }, LONG);
}
const LONG = { timeout: 120_000 };
const close = (tx: Db, ids: string[], state: string, by: Reviewer) => tx.InventoryProposal.where((p) => p.id.in(ids)).updateAndCount({ state, decidedAt: new Date(), decidedById: by.byId });

/** The question, with nobody else at this inventory until the end of the transaction. */
async function openOne(tx: Db, id: string): Promise<Proposal> {
  const first = await tx.InventoryProposal.where({ id }).select("customerId").first();
  if (!first) throw new ReviewError("gone", "This suggestion isn't there any more.");
  await lockInventory(tx, first.customerId);
  const p = await tx.InventoryProposal.first({ id });
  if (!p) throw new ReviewError("gone", "This suggestion isn't there any more.");
  if (p.state !== "open") throw new ReviewError("decided", "Somebody decided about this already.");
  return p;
}

/** What came from a source, for somebody who says yes to it: then it doesn't matter what the source may do by itself, or whether it is still there. */
async function sourceOf(tx: Db, p: Proposal): Promise<Source> {
  const s = withRules((await tx.InventorySource.first({ id: p.sourceId }))!);
  const mapping = mappingSchema.catch({ fields: [], people: [] }).parse(s.mapping ?? {});
  // Its fields were given their names here when the question was made.
  return { ...s, state: "active", mapping: json({ ...mapping, fields: [] }), may: { ...s.may, customers: ["*"], types: [] } };
}
/** People and groups as a report has them. */
const asReported = (value: unknown): unknown => (Array.isArray(value) ? value.map((v) => (v && typeof v === "object" ? ("user" in v ? { person: v.user as string } : "group" in v ? { group: v.group as string } : String((v as { name?: string }).name ?? "")) : v)) : value);

/** A value as it is kept, if it still can be: a person can have left since, or an option was deleted. */
async function fitting(tx: Db, customerId: string | null, field: string, value: unknown): Promise<unknown> {
  const [defs, finder] = await Promise.all([assetFields(tx), finderFor(tx, customerId)]);
  const def = defs.find((d) => d.key === field);
  const read = def ? readField(def, value, finder) : field === "system" && value !== null && !finder.system(String(value)) ? { error: "That system isn't there any more." } : COLUMN_FACTS.includes(field) ? { value } : { error: "That field isn't there any more." };
  if ("error" in read) throw new ReviewError("failed", read.error);
  return read.value;
}
/** Makes values count that are known already: what another source says, or what it was before. The person holds them from then on. */
export async function holdValues(tx: Db, asset: Pick<Asset, "id" | "customerId">, values: Record<string, unknown>, by: By): Promise<void> {
  const now = new Date();
  const rows = [];
  for (const [field, value] of Object.entries(values)) rows.push({ id: newId(), assetId: asset.id, sourceId: by.sourceId, field, value: await fitting(tx, asset.customerId, field, value), held: true, origin: null, observedAt: now, receivedAt: now, byId: by.byId });
  await put(tx, "InventoryFact", FACT, rows, ["assetId", "field", "sourceId"], CHANGES, ["origin"]);
  await resettle(tx, [asset.id], by);
}
const FACT = { id: "text", assetId: "text", sourceId: "text", field: "text", value: "jsonb", held: "boolean", origin: "jsonb", observedAt: "timestamp", receivedAt: "timestamp", byId: "text" } as const;
const CHANGES = ["value", "held", "origin", "observedAt", "receivedAt", "byId"] as const;

/** What one answer does. */
class Answer {
  constructor(
    private readonly tx: Db,
    private readonly p: Proposal,
    private readonly is: Standing,
    private readonly by: By,
  ) {}

  async give(d: Decision): Promise<string | null> {
    const { p, is } = this;
    if (d.do === "asset") return this.itIs(d.assetId);
    if (d.do === "network") return this.inNetwork(d.spaceId);
    if (d.do === "match") return this.match(d.people, !!d.remember);
    if (p.kind === "new") {
      const id = await this.add({ ...reportOf(p), ...(await this.place(p.spaceId)) });
      if (p.reason === "incomplete") await this.names(reportOf(p).value);
      return id;
    }
    const a = is.asset!;
    if (p.reason === "unsupported") {
      // Also when somebody writes another value: once they let go of theirs, this one shouldn't come back.
      await this.tx.InventoryFact.where({ assetId: a.id, field: p.what, sourceId: p.sourceId }).deleteAndCount();
      if (p.what === "hostname") {
        const names = await this.tx.InventoryFact.first({ assetId: a.id, field: "names", sourceId: p.sourceId });
        const left = ((names?.value as string[] | undefined) ?? []).filter((n) => n.toLowerCase() !== String(p.current).toLowerCase());
        if (names) await (left.length ? this.tx.InventoryFact.where({ id: names.id }).updateAndCount({ value: json(left) }) : this.tx.InventoryFact.where({ id: names.id }).deleteAndCount());
      }
      if (d.do === "accept") {
        await resettle(this.tx, [a.id], this.by);
        return a.id;
      }
    }
    if (d.do === "correct") return this.correct(a, d.value);
    if (p.kind === "value") await this.value(a, p.suggested);
    else if (p.kind === "service") await this.service(a, p.suggested as unknown as ServiceReport);
    else if (p.kind === "exposure") await this.exposure(a, p.suggested as { level: string; via?: string });
    else if (p.kind === "relation") await this.add({ relations: [p.suggested as never] }, a);
    else if (p.kind === "retire") await this.add({ retired: true }, a);
    else if (p.kind === "merge") await mergeAssets(this.tx, a.id, is.other!.id, this.by);
    return a.id;
  }

  /** Takes in what the source said. About an asset that is here, or a report as it is. */
  private async add(report: Partial<AssetReport>, a?: Asset): Promise<string | null> {
    const { p } = this;
    return this.take({ source: await sourceOf(this.tx, p), approved: true, runId: p.runId, origin: p.findingId || p.engagementId ? { ...(p.findingId && { findingId: p.findingId }), ...(p.engagementId && { engagementId: p.engagementId }) } : undefined }, { observedAt: p.observedAt.toISOString(), ...report, ...(a && (await this.about(a))) } as AssetReport);
  }
  /** What the person says instead, or on top of it. It counts until they let go of it. */
  private hand = async (report: Partial<AssetReport>, a: Asset) => this.take({ source: await byHand(this.tx), held: true }, { ...report, ...(await this.about(a)) } as AssetReport);
  private async take(d: Omit<Delivery, "customerId" | "assets">, report: AssetReport): Promise<string | null> {
    const { results } = await takeIn(this.tx, { ...d, customerId: this.p.customerId, assets: [report], byId: this.by.byId });
    if (results[0]!.result === "rejected") throw new ReviewError("failed", results[0]!.why[0] ?? "It can't be added like this.");
    this.why = results[0]!.why;
    return results[0]!.assetId ?? null;
  }
  private why: string[] = [];
  private about = async (a: Asset) => ({ type: a.type as AssetType, value: a.key, ...(await this.place(a.spaceId)) });
  /** Which network: said, so that it isn't asked again. */
  private async place(spaceId: string | null): Promise<{ network?: string }> {
    const space = spaceId ? await this.tx.InventorySpace.first({ id: spaceId }) : null;
    return space && space.kind !== "public" ? { network: space.name } : {};
  }
  /** What counts for the field in question, after what was done so far. */
  private async now(id: string): Promise<unknown> {
    const [asset, contacts, defs] = await Promise.all([this.tx.InventoryAsset.first({ id }), this.tx.InventoryContact.where({ assetId: id }).all(), assetFields(this.tx, { archived: true })]);
    return valueOf(asset!, this.p.what, contacts, new Map(defs.map((d) => [d.key, d])));
  }

  private async value(a: Asset, suggested: unknown): Promise<void> {
    const { tx, p, by } = this;
    if (p.what === "tags") {
      const old = await tx.InventoryFact.first({ assetId: a.id, field: "tags", sourceId: p.sourceId });
      // One that somebody took off comes back, now that somebody wants it.
      const off = new Set(((await tx.InventoryFact.where({ assetId: a.id, field: "tagsOff" }).all()).flatMap((f) => f.value as string[])).map((t) => t.toLowerCase()));
      const news = suggested as string[];
      if (news.some((t) => off.has(t.toLowerCase()))) await tagAssets(tx, [a.id], { add: news, remove: [] }, by);
      await this.add({ tags: [...new Set([...((old?.value as string[] | undefined) ?? []), ...news])].slice(0, 50) }, a);
      return;
    }
    const value = await fitting(tx, p.customerId, p.what, suggested);
    // What somebody held gives way; what this source says from now on counts by its own rules.
    await tx.InventoryFact.where({ assetId: a.id, field: p.what, held: true }).deleteAndCount();
    const old = await tx.InventoryFact.first({ assetId: a.id, field: p.what, sourceId: p.sourceId });
    if (!old || !sameAnswer(old.value, value)) {
      const origin = p.findingId || p.engagementId ? { ...(p.findingId && { findingId: p.findingId }), ...(p.engagementId && { engagementId: p.engagementId }) } : null;
      await put(tx, "InventoryFact", FACT, [{ id: newId(), assetId: a.id, sourceId: p.sourceId, field: p.what, value, held: false, origin, observedAt: p.observedAt, receivedAt: new Date(), byId: by.byId }], ["assetId", "field", "sourceId"], CHANGES, ["origin"]);
    }
    await resettle(tx, [a.id], by);
    // Another source would still win, and a person decided. So it is what the person says.
    if (!sameAnswer(await this.now(a.id), value)) await this.hand({ fields: { [p.what]: asReported(value) as never } }, a);
  }

  private async service(a: Asset, s: ServiceReport): Promise<void> {
    await this.tx.InventoryService.where({ assetId: a.id, port: s.port, transport: s.transport, held: true }).updateAndCount({ held: false });
    await this.add({ services: [s] }, a);
    const now = await this.tx.InventoryService.first({ assetId: a.id, port: s.port, transport: s.transport });
    const fits = now && now.state === s.state && (!s.product || now.product === s.product) && (!s.version || now.version === s.version);
    // Somebody saw something else there later.
    if (!fits) await this.byHandService(a, { ...s, name: s.name || undefined, product: s.product || undefined, version: s.version || undefined });
  }
  /** What is said about it counts, also that it has no name, product or version. What isn't said stays. */
  private async byHandService(a: Asset, s: Pick<ServiceReport, "port" | "transport" | "state" | "name" | "product" | "version">): Promise<void> {
    const { port, transport, state, name, product, version } = s;
    await this.tx.InventoryService.where({ assetId: a.id, port, transport }).updateAndCount({ held: false });
    await this.hand({ services: [{ port, transport, state, name, product, version }] }, a);
    await this.tx.InventoryService.where({ assetId: a.id, port, transport }).updateAndCount({ held: true });
  }

  private async exposure(a: Asset, e: { level: string; via?: string }): Promise<void> {
    const { tx, by } = this;
    await tx.InventoryExposure.where({ assetId: a.id, held: true }).deleteAndCount();
    await this.add({ exposure: [e as never] }, a);
    await resettle(tx, [a.id], by);
    // A more open way is known, and somebody decided that this is how it is.
    if ((await tx.InventoryAsset.where({ id: a.id }).select("exposure").first())!.exposure !== e.level) await this.hand({ exposure: [e as never] }, a);
  }

  private async correct(a: Asset, value: unknown): Promise<string> {
    const { p, tx, by } = this;
    const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    if (p.kind === "value" && p.what === "tags") await tagAssets(tx, [a.id], { add: (Array.isArray(value) ? value : [value]).map((t) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 50), remove: [] }, by);
    else if (p.kind === "value") {
      await this.hand({ fields: { [p.what]: value as never } }, a);
      if (this.why.length) throw new ReviewError("failed", this.why[0]!);
    } else if (p.kind === "exposure") {
      const level = EXPOSURES.find((x) => x === v.level);
      await tx.InventoryExposure.where({ assetId: a.id, held: true }).deleteAndCount();
      if (!level || level === "unknown") throw new ReviewError("failed", "Choose from where it can be reached.");
      await this.hand({ exposure: [{ level, via: String(v.via ?? ""), how: EXPOSED_HOW.find((h) => h === v.how) ?? (v.via ? "gateway" : "direct") }] }, a);
    } else if (p.kind === "service") {
      const s = p.suggested as unknown as ServiceReport;
      const word = (k: string, max: number) => String(v[k] ?? "").trim().slice(0, max);
      await this.byHandService(a, { ...s, name: word("name", 100), product: word("product", 200), version: word("version", 100) });
    }
    return a.id;
  }

  private async match(people: { name: string; user?: string; group?: string }[], remember: boolean): Promise<string> {
    const { tx, p, is } = this;
    const finder = await finderFor(tx, p.customerId);
    const known = new Map(people.map((x) => {
      const id = x.user ? finder.who(x.user, "person") : x.group ? finder.who(x.group, "group") : null;
      if (!id) throw new ReviewError("failed", `Choose who ${x.name} is.`);
      return [x.name, x.user ? { user: id } : { group: id }] as const;
    }));
    const value = (p.suggested as Who[]).map((w) => ("name" in w ? (known.get(w.name) ?? w) : w));
    if (!value.some((w, i) => !sameAnswer([w], [(p.suggested as Who[])[i]]))) throw new ReviewError("failed", "Choose who it is.");
    if (remember) {
      const s = (await tx.InventorySource.first({ id: p.sourceId }))!;
      const mapping = mappingSchema.catch({ fields: [], people: [] }).parse(s.mapping ?? {});
      const word = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");
      const now = [...known].map(([name, w]) => ({ name, ...("user" in w ? { userId: w.user } : { groupId: w.group }) }));
      // Who it was until now for this customer. At another one the same name can be somebody else.
      const others = mapping.people.filter((m) => !now.some((n) => word(n.name) === word(m.name) && finder.who(m.userId ?? m.groupId ?? "", m.userId ? "person" : "group")));
      await tx.InventorySource.where({ id: s.id }).updateFirst({ mapping: json({ ...mapping, people: [...others, ...now].slice(-5000) }) });
    }
    await this.value(is.asset!, value.filter((w, i) => value.findIndex((x) => whoKey(x) === whoKey(w)) === i));
    return is.asset!.id;
  }

  private async inNetwork(spaceId: string): Promise<string | null> {
    if (!this.is.networks.some((n) => n.id === spaceId)) throw new ReviewError("notThis", "That network isn't one of these.");
    // The next time this source means the same one (intake.ts reads it).
    await this.tx.InventoryProposal.where({ id: this.p.id }).updateFirst({ spaceId });
    return this.add({ ...reportOf(this.p), ...(await this.place(spaceId)) });
  }

  /** Not a new one. It is added and becomes part of that one, so it is found under this name from now on. */
  private async itIs(assetId: string): Promise<string> {
    const { p, tx, by } = this;
    if (this.is.asset) throw new ReviewError("changed", `${p.what} is here by now.`);
    const to = await tx.InventoryAsset.where({ id: await keptOf(tx, assetId), customerId: p.customerId }).first();
    if (!to) throw new ReviewError("notThis", "Choose an asset of the same customer.");
    const id = await this.add({ ...reportOf(p), ...(await this.place(p.spaceId)) });
    await mergeAssets(tx, to.id, id!, by);
    return to.id;
  }

  /** The names under a domain that were seen before anybody knew it was one of this customer's. */
  private async names(domain: string): Promise<void> {
    const { tx, p } = this;
    const found = await tx.rows(
      sql`SELECT DISTINCT n.name, a.key, s.name AS space, s.kind, f."observedAt" AS at FROM "InventoryFact" f JOIN "InventoryAsset" a ON a.id = f."assetId" JOIN "InventorySpace" s ON s.id = a."spaceId", jsonb_array_elements_text(f.value) AS n(name)
        WHERE f.field = 'names' AND a.type = 'ip' AND a."mergedIntoId" IS NULL AND a."customerId" IS NOT DISTINCT FROM ${p.customerId} AND (n.name = ${domain} OR right(n.name, ${domain.length + 1}) = ${`.${domain}`}) ORDER BY 1, 2 LIMIT 5000`,
      { name: "text", key: "text", space: "text", kind: "text", at: "date" },
    );
    const mine = found.filter((f) => registeredDomain(f.name) === domain);
    if (!mine.length) return;
    const assets = [...grouped(mine, (f) => `${f.name} ${f.kind === "public" ? "" : f.space}`).values()].map((list): AssetReport => ({
      type: "domain", value: list[0]!.name, observedAt: list.reduce((n, f) => (f.at > n ? f.at : n), list[0]!.at).toISOString(), ...(list[0]!.kind !== "public" && { network: list[0]!.space }),
      relations: list.map((f) => ({ kind: "resolves_to", to: { type: "ip", value: f.key }, observedAt: f.at.toISOString() })),
    }));
    await takeIn(tx, { source: await sourceOf(tx, p), customerId: p.customerId, assets, approved: true, runId: p.runId, byId: this.by.byId });
  }
}

export type Outcome = Decided | { id: string; error: Refusal; message: string };
/** The same answer to several questions, each on its own: one that can't be answered like that doesn't stop the others. All of one customer. */
export async function decideAll(db: Db, items: readonly { id: string; mark?: string }[], decision: Decision, by: Reviewer): Promise<Outcome[]> {
  const out = new Map<string, Outcome>();
  const together = items.length < 2 ? null : decision.do === "accept" ? addAllNew(db, items, by) : decision.do === "keep" || decision.do === "dismiss" ? refuseAll(db, items, decision.do, by) : null;
  for (const o of (await together?.catch(() => [])) ?? []) out.set(o.id, o);
  for (const { id, mark } of items) {
    if (out.has(id)) continue;
    try {
      out.set(id, await decide(db, id, decision, by, mark));
    } catch (e) {
      if (!(e instanceof InventoryError)) throw e;
      out.set(id, { id, error: e instanceof ReviewError ? e.code : "failed", message: e.message });
    }
  }
  return items.map((i) => out.get(i.id)!);
}
/** A no changes nothing but the suggestions, so those that can have it get it together. The others are asked one by one, which says why not. */
async function refuseAll(db: Db, items: readonly { id: string; mark?: string }[], what: "keep" | "dismiss", by: Reviewer): Promise<Outcome[]> {
  return db.transaction(async (tx) => {
    const [ids, marks] = [items.map((i) => i.id), new Map(items.map((i) => [i.id, i.mark]))];
    const first = await tx.InventoryProposal.where((p) => p.id.in(ids)).select("customerId").first();
    if (!first) return [];
    await lockInventory(tx, first.customerId);
    const all = (await tx.InventoryProposal.where((p) => p.id.in(ids)).where({ state: "open", customerId: first.customerId }).all()).filter((p) => answersTo(p).includes(what));
    const is = await standings(tx, all);
    const over = all.filter((p) => is.get(p.id)!.over);
    const fits = all.filter((p) => { const [now, mark] = [is.get(p.id)!, marks.get(p.id)]; return !now.over && (mark === undefined || mark === now.mark); });
    if (over.length) await outdate(tx, over.map((p) => p.id));
    await close(tx, fits.map((p) => p.id), STATE[what], by);
    const said = (list: Proposal[], state: Decided["state"]) => list.map((p): Outcome => ({ id: p.id, state, assetId: is.get(p.id)!.asset?.id ?? null }));
    return [...said(over, "outdated"), ...said(fits, STATE[what])];
  }, LONG);
}
/** A source that is new here can have thousands of new assets waiting: those go in together, like a delivery. */
async function addAllNew(db: Db, items: readonly { id: string; mark?: string }[], by: Reviewer): Promise<Outcome[]> {
  return db.transaction(async (tx) => {
    const ids = items.map((i) => i.id);
    const some = await tx.InventoryProposal.where((p) => p.id.in(ids)).where({ kind: "new", reason: "not_trusted", state: "open" }).all();
    if (some.length < 2) return [];
    await lockInventory(tx, some[0]!.customerId);
    const all = await tx.InventoryProposal.where((p) => p.id.in(some.map((x) => x.id))).where({ state: "open", customerId: some[0]!.customerId }).all();
    const is = await standings(tx, all);
    const marks = new Map(items.map((i) => [i.id, i.mark]));
    const fits = all.filter((p) => { const [now, mark] = [is.get(p.id)!, marks.get(p.id)]; return !now.over && (mark === undefined || mark === now.mark); });
    const spaces = new Map((await tx.InventorySpace.where({ customerId: some[0]!.customerId, kind: "internal" }).all()).map((s) => [s.id, s.name]));
    const out: Outcome[] = [];
    for (const list of grouped(fits, (p) => `${p.sourceId} ${p.runId ?? ""} ${p.findingId ?? ""} ${p.engagementId ?? ""}`).values()) {
      const p = list[0]!;
      const { results } = await takeIn(tx, {
        source: await sourceOf(tx, p), customerId: p.customerId, approved: true, runId: p.runId, byId: by.byId,
        origin: p.findingId || p.engagementId ? { ...(p.findingId && { findingId: p.findingId }), ...(p.engagementId && { engagementId: p.engagementId }) } : undefined,
        assets: list.map((x) => ({ ...reportOf(x), ...(x.spaceId && spaces.has(x.spaceId) && { network: spaces.get(x.spaceId) }) })),
      });
      const ok = results.filter((r) => r.result !== "rejected");
      await close(tx, ok.map((r) => list[r.at]!.id), "accepted", by);
      out.push(...results.map((r): Outcome => (r.result === "rejected" ? { id: list[r.at]!.id, error: "failed", message: r.why[0] ?? "" } : { id: list[r.at]!.id, state: "accepted", assetId: r.assetId ?? null })));
    }
    return out;
  }, LONG);
}
