import { targetOf, ENRICHES, CORRECTED, USUALLY_TAKEN, engagementHolds, givingOf, inventoryPolicy, isNews, keptIn, keptOf, liveOf, matchTargets, saidInScope, stampOf, type Kept, type Live, type Match } from "@flawtrail/db/inventory";
import { OWNER_FIELD, TEAM_FIELD, isWho, sameValue, typePolicy, type AssetField, type AssetType, type Who } from "@flawtrail/core/inventory";
import { access as rules, and, sql, there, type Row } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { SessionUser } from "../auth";
import { isOld } from "./list";
import { whoIn } from "./who";

// What an engagement takes from the inventory about the targets in its scope, and gives back. The team sees what was
// taken. What the inventory says now is only for those who see that asset there.

type Engagement = Row<"Engagement">;
type Asset = Row<"InventoryAsset">;

export async function requireScope(event: H3Event, id: string, need: "full" | "write" | "manage" = "full") {
  const a = await requireEngagement(event, id, need);
  const closed = rules.isClosedEngagement(a.engagement.status);
  if (need !== "full") {
    if (closed) throw sayError(409, "inventory.scope.closed");
    await requireInventory(event);
    if (!inInventory(a.user, a.engagement.customerId)) throw sayError(404, "missing.inventory");
  }
  const sees = seesInventory(a.user) && inInventory(a.user, a.engagement.customerId);
  const scope = await db.ScopeItem.where({ engagementId: id }).orderBy((s) => s.order.asc()).all();
  return { ...a, scope, sees, open: !closed && !a.engagement.lock };
}

/** What they see of what these assets say: not a system they can't open, and from whom only when they work here. */
async function liveFor(user: SessionUser, assets: Asset[], fields: ReadonlyMap<string, AssetField>): Promise<Map<string, Live[]>> {
  const [live, systems] = await Promise.all([
    liveOf(db, assets, fields),
    db.System.where(systemScope(user.inventory?.through ?? user)).where((s) => s.id.in(assets.flatMap((a) => a.systemId ?? []))).select("id").all(),
  ]);
  const mine = new Set(systems.map((s) => s.id));
  const { inside } = inventoryMay(user);
  return new Map([...live].map(([id, list]) => [id, list.filter((l) => l.field !== "system" || mine.has(l.value as string)).map((l) => (inside ? l : { ...l, source: "" }))]));
}

const iso = (d: Date) => d.toISOString();
const namer = (fields: ReadonlyMap<string, AssetField>) => (field: string) => fields.get(field)?.label ?? "";
/** In the order of the page: what comes with Flawtrail, then the other fields as they are in the settings. */
function inOrder<T extends { field: string }>(list: T[], fields: ReadonlyMap<string, AssetField>): T[] {
  const order = [...new Set([...ENRICHES, ...fields.keys()])] as string[];
  const at = (f: string) => { const i = order.indexOf(f); return i < 0 ? order.length : i; };
  return [...list].sort((a, b) => at(a.field) - at(b.field));
}

/** The assets that something was taken from, as they are now, for those who see them. One that was merged is the one it became. */
async function takenFrom(user: SessionUser, kept: Iterable<Kept[]>): Promise<Map<string, Asset>> {
  const ids = [...new Set([...kept].flat().flatMap((k) => k.taken?.assetId ?? []))];
  if (!ids.length) return new Map();
  const mine = db.InventoryAsset.where(inventoryScope(user));
  const found = await mine.where((a) => a.id.in(ids)).all();
  return new Map((await Promise.all(found.map(async (a) => [a.id, a.mergedIntoId ? await mine.where({ id: await keptOf(db, a.id) }).first() : a] as const))).flatMap(([id, a]) => (a ? [[id, a] as const] : [])));
}

/** What the engagement has about its targets, and where the inventory says something else now. */
export async function enriched({ user, engagement, scope, sees, open, canManage, canWrite }: Awaited<ReturnType<typeof requireScope>>) {
  const inScope = new Set(scope.filter((t) => t.inScope).map(targetOf));
  const kept = new Map([...(await keptIn(db, engagement.id))].filter(([target]) => inScope.has(target)));
  const [{ fields }, giving, people] = await Promise.all([
    listRules(user, engagement.customerId),
    givingOf(db, "engagement", engagement),
    db.User.where((u) => u.id.in([...kept.values()].flat().flatMap((k) => [k.taken?.approvedById ?? [], k.written?.approvedById ?? []].flat()))).select("id", "name").all(),
  ]);
  const assets = sees && kept.size ? await takenFrom(user, kept.values()) : new Map<string, Asset>();
  const live = open ? await liveFor(user, [...new Map([...assets.values()].map((a) => [a.id, a])).values()], fields) : new Map<string, Live[]>();
  const by = (id: string | null) => people.find((p) => p.id === id)?.name ?? "";
  const isPeople = (field: string) => isWho(fields.get(field)?.type ?? "");
  const who = await whoIn([...kept.values()].flat().filter((k) => isPeople(k.field)).map((k) => (k.written ?? k.taken)!.value));
  const enrich = canManage && sees && open;
  const label = namer(fields);
  const targets = [...kept].map(([target, list]) => ({
    target,
    fields: inOrder(list, fields).map((k) => {
      const { taken, written } = k;
      const asset = taken?.assetId ? assets.get(taken.assetId) : undefined;
      const now = asset ? live.get(asset.id)?.find((l) => l.field === k.field) : undefined;
      return {
        field: k.field,
        label: label(k.field),
        /** What counts here: what somebody wrote for this engagement, or else what they took over. */
        value: (written ?? taken)!.value as unknown,
        text: (written ?? taken)!.text,
        who: isPeople(k.field) ? (((written ?? taken)!.value as Who[] | null) ?? []).map(who) : null,
        taken: taken && { value: taken.value as unknown, text: taken.text, asset: taken.assetName, assetId: asset?.id ?? null, revision: taken.revision, source: taken.sourceName, observedAt: iso(taken.observedAt), by: by(taken.approvedById), at: iso(taken.approvedAt) },
        written: written && { by: by(written.approvedById), at: iso(written.approvedAt) },
        news: isNews(k, now) ? { value: now.value, text: now.text, stamp: stampOf(now), source: now.source, observedAt: iso(now.observedAt) } : null,
        /** The inventory has nothing to say about it any more. What was taken stays. */
        gone: sees && open && !!taken && !now,
      };
    }),
  }));
  return {
    sees,
    may: { enrich, give: canWrite && sees && open && giving.mode !== "off" && engagementHolds(engagement) },
    /** What somebody can write for this engagement alone, besides its hostname and tags. */
    write: enrich ? [...fields.values()].map((d) => ({ key: d.key, label: d.label, type: d.type, options: d.options, unit: d.unit, help: d.help, multiple: d.multiple, required: false })) : [],
    targets,
    news: targets.reduce((n, t) => n + t.fields.filter((f) => f.news).length, 0),
  };
}

// ── What there is to take ──

/** The assets behind these targets, for whoever may take something from them, and those something was taken from before. */
export async function offered({ user, engagement, scope }: Awaited<ReturnType<typeof requireScope>>, only?: readonly string[]) {
  const targets = [...new Map(scope.filter((t) => t.inScope && (!only || only.includes(targetOf(t)))).map((t) => [targetOf(t), t])).values()];
  const { fields } = await listRules(user, engagement.customerId);
  const [matches, kept] = await Promise.all([matchTargets(db, { customerId: engagement.customerId, may: inventoryScope(user), scope, targets }), keptIn(db, engagement.id)]);
  // News is about the asset it was taken from, also when that one is archived, was merged or has another name by now.
  const before = await takenFrom(user, targets.map((t) => kept.get(targetOf(t)) ?? []));
  const answers = new Map(targets.map((t) => {
    const m = matches.get(targetOf(t));
    const taken = (kept.get(targetOf(t)) ?? []).flatMap((k) => k.taken?.assetId ?? []).flatMap((id) => { const a = before.get(id); return a ? [[id, a], [a.id, a]] as const : []; });
    return [targetOf(t), new Map([...(m && "assets" in m ? m.assets : []).map((a) => [a.id, a] as const), ...taken])];
  }));
  const assets = [...new Map([...answers.values()].flatMap((m) => [...m.values()]).map((a) => [a.id, a])).values()];
  return { targets, matches, kept, fields, /** By target: the assets whose word counts there, by their ids, also from before they were merged. */ answers, live: await liveFor(user, assets, fields) };
}

export async function offerOf(s: Awaited<ReturnType<typeof requireScope>>, only?: readonly string[]) {
  const [{ targets, matches, kept, fields, live }, policy] = await Promise.all([offered(s, only), inventoryPolicy(db, s.engagement.customerId)]);
  const spaces = new Map((await db.InventorySpace.where((x) => x.id.in([...matches.values()].flatMap((m) => ("assets" in m ? m.assets.map((a) => a.spaceId) : [])))).select("id", "name", "kind").all()).map((x) => [x.id, x]));
  const label = namer(fields);
  const systems = new Map((await db.System.where((x) => x.id.in(s.scope.flatMap((t) => t.systemId ?? []))).select("id", "name").all()).map((x) => [x.id, x.name]));
  return targets.map((t) => {
    const target = targetOf(t);
    const m: Match = matches.get(target) ?? { is: "none", why: "unknown" };
    const mine = kept.get(target) ?? [];
    return {
      target, kind: t.kind, value: t.value, is: m.is,
      why: m.is === "none" ? m.why : null,
      inside: m.is === "range" ? m.inside : null,
      assets: ("assets" in m ? m.assets : []).map((a) => ({
        id: a.id, key: a.key, type: a.type, hostname: a.hostname, lastSeenAt: a.lastSeenAt ? iso(a.lastSeenAt) : null,
        network: spaces.get(a.spaceId)?.kind === "public" ? "" : (spaces.get(a.spaceId)?.name ?? ""),
        stale: isOld(a.lastSeenAt, typePolicy(policy, a.type as AssetType).staleDays),
        fields: inOrder(live.get(a.id) ?? [], fields).map((l) => {
          const k = mine.find((x) => x.field === l.field);
          const here = k?.written ?? k?.taken;
          // The scope says which system a target is, before anybody took anything over.
          const now = here ? { value: here.value as unknown, text: here.text } : l.field === "system" && t.systemId ? { value: t.systemId as unknown, text: systems.get(t.systemId) ?? "" } : null;
          return {
            field: l.field, label: label(l.field), value: l.value, text: l.text, stamp: stampOf(l), source: l.source, observedAt: iso(l.observedAt), now,
            /** It says the same here already. */
            same: !!here && sameValue(here.value, l.value),
            /** Somebody wrote this here themselves, so nobody else's word takes its place unasked. */
            written: !!k?.written,
            usual: USUALLY_TAKEN.includes(l.field),
          };
        }),
      })),
    };
  });
}

/** What somebody may write for this engagement alone. */
export const mayWrite = (field: string, fields: ReadonlyMap<string, AssetField>): boolean => CORRECTED.includes(field) || field === "hostname" || fields.has(field);

// ── What it gives back ──

/** What the engagement says about assets that the inventory doesn't know yet, of the assets this person sees. */
export async function givenBack(s: Awaited<ReturnType<typeof requireScope>>) {
  const giving = await givingOf(db, "engagement", s.engagement);
  if (giving.mode === "off") throw sayError(409, `inventory.gives.scope.${giving.why || "off"}`);
  if (!engagementHolds(s.engagement)) throw sayError(409, "inventory.gives.scope.notStarted");
  const said = await saidInScope(db, s.engagement, giving);
  const mine = new Set((await db.InventoryAsset.where((a) => a.id.in(said.map((x) => x.asset.id))).where(inventoryScope(s.user)).select("id").all()).map((a) => a.id));
  return { giving, said: said.filter((x) => mine.has(x.asset.id)) };
}

/** Values of fields in words: names of people and groups, and of the systems that this person may know of. */
export async function inWords(user: SessionUser, values: { field: string; value: unknown }[], fields: ReadonlyMap<string, AssetField>): Promise<(field: string, value: unknown) => string> {
  const isPeople = (f: string) => f === OWNER_FIELD || f === TEAM_FIELD || isWho(fields.get(f)?.type ?? "");
  const [who, systems] = await Promise.all([
    whoIn(values.filter((v) => isPeople(v.field)).map((v) => v.value)),
    db.System.where(systemScope(user)).where((s) => s.id.in(values.flatMap((v) => (v.field === "system" && typeof v.value === "string" ? [v.value] : [])))).select("id", "name").all(),
  ]);
  return (field, value) => {
    if (field === "system") return systems.find((s) => s.id === value)?.name ?? "";
    if (isPeople(field)) return (Array.isArray(value) ? (value as Who[]) : []).map((w) => who(w).name).filter(Boolean).join(", ");
    return Array.isArray(value) ? value.join(", ") : value === null || value === undefined ? "" : String(value);
  };
}

/** One change at a time to what an engagement keeps about its targets. */
export const inEngagement = <T>(e: Pick<Engagement, "id">, work: Parameters<typeof db.transaction<T>>[0]): Promise<T> =>
  db.transaction(async (tx) => {
    there(await tx.Engagement.where({ id: e.id }).where((x) => and(x.lock.eq(""), x.status.notIn(["closed", "cancelled"]))).select("id").first());
    await tx.run(sql`SELECT 1 FROM "Engagement" WHERE id = ${e.id} FOR UPDATE`);
    return work(tx);
  });
