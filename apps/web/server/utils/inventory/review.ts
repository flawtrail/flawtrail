import { routeSummary, type EndpointReport, EXPOSURES, PROPOSALS, PROPOSAL_REASONS, isWho, type AssetReport, type AssetType, type Exposure, type ProposalKind, type ProposalReason, type Who } from "@flawtrail/core/inventory";
import { and, contains, count, everything, nothing, only, or, sql, type Row, type Where } from "@flawtrail/db";
import { answersTo, assetFields, outdate, standings, type DecisionKind, type Standing } from "@flawtrail/db/inventory";
import { z } from "zod";
import type { SessionUser } from "../auth";
import { sourceNames, type OwnerOf } from "./list";
import { whoIn } from "./who";

// What waits for somebody to decide, as the page Review shows it: by asset, each with what is there now, what was suggested,
// and who says so. What an answer does is in packages/db/src/inventory/review.ts.

export const reviewFilters = z.object({
  customer: z.string().min(1).max(64),
  kind: z.enum(PROPOSALS).optional(),
  reason: z.enum(PROPOSAL_REASONS).optional(),
  source: z.string().max(64).optional(),
  /** Of one asset. */
  asset: z.string().max(64).optional(),
  q: z.string().trim().max(200).optional(),
});
type Filters = z.output<typeof reviewFilters>;
const PER = 50;
/** So many can be answered at once. */
export const MOST = 5000;

/** The questions that somebody may answer: about assets they see, and from findings and engagements that they can open. With `answered` also those that somebody answered. Without a customer: in every inventory that they are let in to. */
export async function reviewable(user: SessionUser, customerId?: string | null, answered = false): Promise<Where<"InventoryProposal">> {
  const [engagements, findings] = await Promise.all([engagementScope(user), findingScope(user)]);
  // An asset that isn't there yet has no system, so only those who see all of them know about it.
  const news = seesAllAssets(user) ? everything : nothing;
  return (p) =>
    and(
      customerId === undefined ? wall(user)(p) : p.customerId.eq(customerId), answered ? everything() : p.state.eq("open"),
      or(and(p.assetId.isNull(), news()), p.asset.some(inventoryScope(user))),
      or(p.findingId.isNull(), p.finding.some(findings)), or(p.engagementId.isNull(), p.engagement.some(engagements)),
    );
}
const matching = (scope: Where<"InventoryProposal">, f: Filters): Where<"InventoryProposal"> => (p) =>
  and(
    scope(p),
    f.kind ? p.kind.eq(f.kind) : everything(), f.reason ? p.reason.eq(f.reason) : everything(), f.source ? p.sourceId.eq(f.source) : everything(), f.asset ? p.assetId.eq(f.asset) : everything(),
    f.q ? or(contains(p.what, f.q), p.asset.some((a) => or(contains(a.key, f.q!), contains(a.name, f.q!), contains(a.hostname, f.q!)))) : everything(),
  );

export async function reviewCount(user: SessionUser, customerId: string | null): Promise<number> {
  return count(db.InventoryProposal.where(await reviewable(user, customerId)));
}

export interface AssetRef {
  id: string;
  type: AssetType;
  key: string;
  name: string;
  hostname: string;
  exposure: Exposure;
}
const refOf = (a: Row<"InventoryAsset">): AssetRef => ({ id: a.id, type: a.type as AssetType, key: a.key, name: a.name, hostname: a.hostname, exposure: a.exposure as Exposure });

export interface QuestionOnPage {
  id: string;
  /** What they were looking at. It goes along with the answer. */
  mark: string;
  kind: ProposalKind;
  reason: ProposalReason;
  what: string;
  /** What the organisation calls the field. Empty for the ones that come with Flawtrail. */
  label: string;
  type: string;
  unit: string;
  source: { id: string; name: string; kind: string } | null;
  observedAt: string;
  createdAt: string;
  answers: DecisionKind[];
  /** What counts now, and what would. People in it are in `who`. */
  now: unknown;
  suggested: unknown;
  who: { now: OwnerOf[]; suggested: OwnerOf[] } | null;
  from: { source: string; held: boolean; by: string; at: string } | null;
  /** The asset that would be added, with all that was said about it. */
  report: ReportOnPage | null;
  networks: { id: string; name: string; asset: AssetRef | null }[];
  other: AssetRef | null;
  /** Names that nobody here has, and how many more of this source's questions are about the same ones. */
  unknown: string[];
  alike: number;
  finding: { id: string; title: string } | null;
  engagement: { id: string; code: string } | null;
}
interface ReportOnPage {
  type: AssetType;
  value: string;
  network: string;
  /** Text by field, as it was sent. */
  facts: { key: string; label: string; value: unknown }[];
  tags: string[];
  names: string[];
  services: { port: number; transport: string; state: string; name: string; product: string; version: string }[];
  exposure: { level: Exposure; via: string }[];
  /** A domain above names that were seen: one of those, and where. */
  seenAs: string;
  on: string;
}
export interface ReviewGroup {
  key: string;
  asset: AssetRef | null;
  items: QuestionOnPage[];
}

export async function listReview(user: SessionUser, customerId: string | null, f: Filters, page: number) {
  const scope = await reviewable(user, customerId);
  const where = matching(scope, f);
  const load = async () => {
    // Those of one asset together, and the newest first.
    const ids = await db.rows(
      sql`SELECT id FROM (SELECT id, kind, what, "assetId", max("createdAt") OVER (PARTITION BY COALESCE("assetId", id)) AS newest FROM ${only("InventoryProposal", where)}) p
        ORDER BY newest DESC, COALESCE("assetId", id), array_position(ARRAY['new','merge','retire','value','exposure','service','relation'], kind), what, id LIMIT ${PER} OFFSET ${(page - 1) * PER}`,
      { id: "text" },
    );
    const rows = await db.InventoryProposal.where((p) => p.id.in(ids.map((r) => r.id))).include("finding", (x) => x.select("id", "title")).include("engagement", (x) => x.select("id", "code")).all();
    const list = ids.flatMap(({ id }) => rows.filter((r) => r.id === id));
    return { list, is: await standings(db, list) };
  };
  let { list, is } = await load();
  // Some answered themselves since they were asked. Nobody has to look at those.
  for (let i = 0; i < 5; i++) {
    const over = list.filter((p) => is.get(p.id)!.over);
    if (!over.length) break;
    await outdate(db, over.map((p) => p.id));
    ({ list, is } = await load());
  }
  const facets = await db.rows(sql`SELECT kind, reason, "sourceId" AS source, count(*)::int AS n FROM ${only("InventoryProposal", scope)} GROUP BY 1, 2, 3`, { kind: "text", reason: "text", source: "text", n: "int" });
  const names = await sourceNames(user);
  const tally = (key: "kind" | "reason" | "source") => {
    const out = new Map<string, number>();
    for (const r of facets) if ((["kind", "reason", "source"] as const).every((k) => k === key || !f[k] || r[k] === f[k])) out.set(r[key], (out.get(r[key]) ?? 0) + r.n);
    return [...out].map(([value, n]) => ({ value, count: n })).sort((a, b) => b.count - a.count);
  };
  return {
    /** The asset that the list is narrowed to, also when nothing about it waits any more. */
    asset: f.asset ? ((await db.InventoryAsset.where({ id: f.asset, customerId }).where(inventoryScope(user)).select("id", "key").first()) ?? null) : null,
    groups: await groupsOf(user, scope, list, is, names),
    total: await count(db.InventoryProposal.where(where)),
    all: facets.reduce((n, r) => n + r.n, 0),
    per: PER,
    kinds: tally("kind") as { value: ProposalKind; count: number }[],
    reasons: tally("reason") as { value: ProposalReason; count: number }[],
    sources: tally("source").map((s) => ({ ...s, name: names.get(s.value)?.name ?? "" })),
  };
}

/** All that fit the filters, for answering them at once. As they stand now, so that an answer to one that changes meanwhile is refused. */
export async function reviewIds(user: SessionUser, customerId: string | null, f: Filters) {
  const where = matching(await reviewable(user, customerId), f);
  const all = await db.InventoryProposal.where(where).orderBy([(p) => p.createdAt.desc(), (p) => p.id.asc()]).limit(MOST).all();
  const is = await standings(db, all);
  return { items: all.filter((p) => !is.get(p.id)!.over).map((p) => ({ id: p.id, mark: is.get(p.id)!.mark, kind: p.kind, reason: p.reason, answers: answersTo(p) })) };
}

type Listed = Row<"InventoryProposal"> & { finding: { id: string; title: string } | null; engagement: { id: string; code: string } | null };
async function groupsOf(user: SessionUser, scope: Where<"InventoryProposal">, list: Listed[], is: Map<string, Standing>, sources: Map<string, { id: string; name: string; kind: string }>): Promise<ReviewGroup[]> {
  if (!list.length) return [];
  const said = list.flatMap((p) => [is.get(p.id)!.would, is.get(p.id)!.now]);
  const [who, defs, people, unknown, systems] = await Promise.all([
    whoIn(said),
    assetFields(db, { archived: true }),
    db.User.where((u) => u.id.in(list.flatMap((p) => is.get(p.id)!.from?.byId ?? []))).select("id", "name").all(),
    db.InventoryProposal.where(scope).where({ reason: "person_unknown" }).select("id", "sourceId", "suggested").limit(MOST).all(),
    db.System.where(systemScope(user)).where((s) => s.id.in(list.filter((p) => p.what === "system").flatMap((p) => [is.get(p.id)!.would, is.get(p.id)!.now]).filter((v): v is string => typeof v === "string"))).select("id", "name").all(),
  ]);
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const namesIn = (v: unknown) => (v as Who[]).flatMap((w) => ("name" in w ? [w.name] : []));
  const out: ReviewGroup[] = [];
  for (const p of list) {
    const s = is.get(p.id)!;
    const def = byKey.get(p.what);
    const isPeople = p.kind === "value" && isWho(def?.type ?? "");
    const nobody = isPeople && p.reason === "person_unknown" ? namesIn(p.suggested) : [];
    const words = (v: unknown) => (p.kind === "value" && p.what === "system" ? (systems.find((x) => x.id === v)?.name ?? "") : isPeople || p.kind === "new" ? null : v);
    const service = p.kind === "service" ? (s.would as { endpoints?: EndpointReport[] }) : null;
    const alike = nobody.length ? unknown.filter((u) => u.id !== p.id && u.sourceId === p.sourceId && Array.isArray(u.suggested) && namesIn(u.suggested).some((n) => nobody.includes(n))).length : 0;
    const item: QuestionOnPage = {
      id: p.id, mark: s.mark, kind: p.kind as ProposalKind, reason: p.reason as ProposalReason, what: p.what,
      label: p.kind === "value" ? (def?.label ?? "") : "", type: p.kind === "value" ? (def?.type ?? (p.what === "system" ? "system" : p.what === "asn" ? "asn" : "text")) : "", unit: def?.unit ?? "",
      source: (({ id, name, kind }) => ({ id, name, kind }))(sources.get(p.sourceId)!), observedAt: p.observedAt.toISOString(), createdAt: p.createdAt.toISOString(),
      // Numbers of networks aren't something people type.
      answers: answersTo(p).filter((a) => a !== "correct" || p.what !== "asn"),
      now: words(s.now), suggested: service?.endpoints ? { ...service, endpoints: service.endpoints.map((e) => routeSummary(e)) } : words(s.would),
      who: isPeople ? { now: ((s.now as Who[]) ?? []).map(who), suggested: ((s.would as Who[]) ?? []).map(who) } : null,
      from: s.from && { source: sources.get(s.from.sourceId)?.name ?? "", held: s.from.held, by: people.find((u) => u.id === s.from!.byId)?.name ?? "", at: s.from.at },
      report: p.kind === "new" ? reportOnPage(p, byKey) : null,
      networks: s.networks.map((n) => ({ id: n.id, name: n.name, asset: n.asset && refOf(n.asset) })),
      other: s.other && refOf(s.other),
      unknown: nobody, alike, finding: p.finding, engagement: p.engagement,
    };
    const key = p.assetId ?? p.id;
    if (out.at(-1)?.key === key) out.at(-1)!.items.push(item);
    else out.push({ key, asset: s.asset && refOf(s.asset), items: [item] });
  }
  return out;
}

/** What a source said about an asset that isn't here, in the words of the page. */
function reportOnPage(p: Row<"InventoryProposal">, defs: ReadonlyMap<string, { label: string }>): ReportOnPage {
  const r = p.suggested as unknown as AssetReport & { value: string };
  const current = (p.current ?? {}) as { seenAs?: string; on?: string };
  const text = (w: unknown): string => (w && typeof w === "object" ? String((w as { person?: string; group?: string }).person ?? (w as { group?: string }).group ?? "") : String(w ?? ""));
  const facts: ReportOnPage["facts"] = [
    ["name", r.name], ["hostname", r.hostname], ["system", r.system], ["environment", r.environment], ["owner", r.owner && text(r.owner)], ["support_team", r.team && text(r.team)], ["os", r.os],
    ["provider", r.hosting?.provider], ["region", r.hosting?.region], ["country", r.hosting?.country], ...Object.entries(r.fields ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.map(text) : text(v)] as const),
  ].flatMap(([key, value]) => (value && String(value) ? [{ key: key as string, label: defs.get(key as string)?.label ?? "", value }] : []));
  return {
    type: r.type, value: p.what, network: r.network ?? "", facts, tags: r.tags ?? [], names: (r.names ?? []).slice(0, 20),
    services: (r.services ?? []).slice(0, 50).map((s) => ({ port: s.port, transport: s.transport ?? "tcp", state: s.state ?? "open", name: s.name ?? "", product: s.product ?? "", version: s.version ?? "" })),
    exposure: (r.exposure ?? []).flatMap((e) => (EXPOSURES.includes(e.level as Exposure) ? [{ level: e.level as Exposure, via: e.via ?? "" }] : [])),
    seenAs: current.seenAs ?? "", on: current.on ?? "",
  };
}
