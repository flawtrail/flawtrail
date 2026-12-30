import { isNothing, sameValue, whoKey, type Who } from "@flawtrail/core/inventory";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Db, Row } from "../client";
import { newId } from "../ids";
import { sql } from "../sql";
import { contactRows } from "./finder";
import { tidyHistory } from "./history";
import { domainsFollow, exposureNow, inheritTags } from "./intake";
import { assetFields, inventoryPolicy, withRules } from "./policy";
import { change, put } from "./put";
import { grouped, leading, settle, valueChanges, type Fact, type Settled } from "./settle";

// What people do to assets that are there, besides telling something new (that goes through takeIn): letting go of a
// value, putting tags on many at once, archiving. Afterwards it is worked out again what counts.

/** Who does it. */
export interface By {
  byId: string | null;
  sourceId: string;
}
/** One at a time per customer, like deliveries (intake.ts). Call it first in the transaction. */
export const lockInventory = (tx: Db, customerId: string | null) => tx.run(sql`SELECT pg_advisory_xact_lock(hashtext(${`inventory:${customerId ?? "own"}`}))`);

/** Works out again what counts for these assets, after facts of theirs were changed, moved or deleted. All of one customer. */
export async function resettle(tx: Db, assetIds: readonly string[], by: By): Promise<void> {
  const ids = [...new Set(assetIds)];
  if (!ids.length) return;
  const assets = await tx.InventoryAsset.where((a) => a.id.in(ids)).all();
  const [facts, contacts, exposures, services, defs, sources, policy] = await Promise.all([
    tx.InventoryFact.where((f) => f.assetId.in(ids)).all(),
    tx.InventoryContact.where((c) => c.assetId.in(ids)).orderBy((c) => c.order.asc()).all(),
    tx.InventoryExposure.where((e) => e.assetId.in(ids)).all(),
    tx.InventoryService.where((s) => s.assetId.in(ids)).select("assetId", "state").all(),
    assetFields(tx, { archived: true }),
    tx.InventorySource.all(),
    inventoryPolicy(tx, assets[0]?.customerId ?? null),
  ]);
  const [f, c, e, s] = [grouped(facts, (x) => x.assetId), grouped(contacts, (x) => x.assetId), grouped(exposures, (x) => x.assetId), grouped(services, (x) => x.assetId)];
  const known = new Map(defs.map((d) => [d.key, d]));
  const leads = leading(sources.map(withRules));
  const now = new Date();
  const changes: Record<string, unknown>[] = [];
  const rows: Record<string, unknown>[] = [];
  const people: Record<string, unknown>[] = [];
  const cleared: { asset: string; field: string }[] = [];
  for (const a of assets) {
    const { is, contacts: who } = settle(a, (f.get(a.id) ?? []) as Fact[], leads, known);
    const say = (kind: string, what: string, before: unknown, after: unknown, sourceId: string | null, at = now) =>
      changes.push({ id: newId(), assetId: a.id, customerId: a.customerId, kind: kind === "changed" && isNothing(before) ? "filled" : kind, what, before: before ?? null, after: after ?? null, sourceId: sourceId ?? by.sourceId, byId: by.byId, observedAt: at.toISOString(), at: now.toISOString() });
    for (const x of valueChanges(a as unknown as Settled, is)) say(x.what === "tags" ? "tag" : "changed", x.what, x.before, x.after, x.sourceId, x.observedAt);
    const had = grouped(c.get(a.id) ?? [], (x) => x.field);
    for (const field of new Set([...had.keys(), ...who.keys()])) {
      const before = (had.get(field) ?? []).map(whoOf);
      const after = who.get(field)?.value ?? [];
      if (sameValue(before.map(whoKey), after.map(whoKey))) continue;
      say("changed", field, before, after, who.get(field)?.sourceId ?? null);
      cleared.push({ asset: a.id, field });
      people.push(...contactRows(a.id, field, after, who.get(field)?.sourceId ?? null).map((x) => ({ id: newId(), ...x })));
    }
    // A name that nobody said anything about follows its addresses, below.
    const follows = a.type === "domain" && !e.get(a.id)?.length;
    const exposure = follows ? { level: a.exposure, via: a.exposedVia } : exposureNow(a, e.get(a.id) ?? [], s.get(a.id) ?? [], policy, now);
    if (exposure.level !== a.exposure || exposure.via !== a.exposedVia) say("exposure", "exposure", { level: a.exposure, via: a.exposedVia }, exposure, null);
    const touched = changes.some((x) => x.assetId === a.id);
    rows.push({ ...is, id: a.id, exposure: exposure.level, exposedVia: exposure.via, revision: a.revision + (touched ? 1 : 0), updatedAt: (touched ? now : a.updatedAt).toISOString() });
  }
  await change(tx, "InventoryAsset", {
    name: "text", hostname: "text", names: "text", environment: "text", systemId: "text", provider: "text", region: "text", asn: "float8", asnName: "text", country: "text", os: "text", tags: "text[]", fields: "jsonb", winners: "jsonb",
    exposure: "text", exposedVia: "text", revision: "integer", updatedAt: "timestamp",
  }, rows);
  if (cleared.length) {
    await tx.run(sql`DELETE FROM "InventoryContact" c USING unnest(${cleared.map((x) => x.asset)}::text[], ${cleared.map((x) => x.field)}::text[]) AS x(asset, field) WHERE c."assetId" = x.asset AND c."field" = x.field`);
    await put(tx, "InventoryContact", { id: "text", assetId: "text", field: "text", userId: "text", groupId: "text", name: "text", sourceId: "text", order: "integer" }, people, ["id"]);
  }
  await writeChanges(tx, changes);
  await domainsFollow(tx, ids);
  if (policy.tags.inherit) for (const a of assets) if (a.type === "network" && changes.some((x) => x.assetId === a.id && x.kind === "tag")) await inheritTags(tx, sql`a."spaceId" = ${a.spaceId} AND a."ipKey" >= ${a.ipKey} AND a."ipLast" <= ${a.ipLast}`);
  await tidyHistory(tx, [...new Set(changes.map((x) => x.assetId as string))], policy);
}
const whoOf = (c: Row<"InventoryContact">): Who => (c.userId ? { user: c.userId } : c.groupId ? { group: c.groupId } : { name: c.name });

export const writeChanges = (tx: Db, rows: Record<string, unknown>[]) =>
  put(tx, "InventoryChange", { id: "text", assetId: "text", customerId: "text", kind: "text", what: "text", before: "jsonb", after: "jsonb", sourceId: "text", byId: "text", runId: "text", observedAt: "timestamp", at: "timestamp" }, rows, ["id"], [], ["before", "after"]);
/** One line in the history of an asset, for what isn't a value: a note, a picture, a finding, being archived. */
export const logChange = (tx: Db, a: Pick<Row<"InventoryAsset">, "id" | "customerId">, by: By, kind: string, what: string, before: unknown, after: unknown) => {
  const now = new Date().toISOString();
  return writeChanges(tx, [{ id: newId(), assetId: a.id, customerId: a.customerId, kind, what, before: before ?? null, after: after ?? null, sourceId: by.sourceId, byId: by.byId, observedAt: now, at: now }]);
};

/** Lets go of what a person held, for these fields: what the sources say counts again. */
export async function release(tx: Db, assetId: string, fields: readonly string[], by: By): Promise<void> {
  await tx.InventoryFact.where((f) => and(f.assetId.eq(assetId), f.field.in([...fields]), f.held.eq(true))).deleteAndCount();
  if (fields.includes("exposure")) await tx.InventoryExposure.where({ assetId, held: true }).deleteAndCount();
  await resettle(tx, [assetId], by);
}

/**
 * Tags on many at once. What a person takes off stays off, whatever a source says later (`tagsOff`), until they put it back.
 * All of one customer, in chunks: a whole network can be 65,536 addresses.
 */
export async function tagAssets(tx: Db, assetIds: readonly string[], o: { add: string[]; remove: string[] }, by: By): Promise<void> {
  const now = new Date();
  for (let i = 0; i < assetIds.length; i += 1000) {
    const ids = assetIds.slice(i, i + 1000);
    const mine = new Map((await tx.InventoryFact.where((f) => and(f.assetId.in(ids), f.sourceId.eq(by.sourceId), f.field.in(["tags", "tagsOff"]))).all()).map((f) => [`${f.assetId} ${f.field}`, f.value as string[]]));
    const lower = (list: string[]) => new Set(list.map((t) => t.toLowerCase()));
    const [add, remove] = [lower(o.add), lower(o.remove)];
    const rows = ids.flatMap((assetId) => {
      const on = mine.get(`${assetId} tags`) ?? [];
      const off = mine.get(`${assetId} tagsOff`) ?? [];
      return [
        { field: "tags", value: [...on.filter((t) => !remove.has(t.toLowerCase()) && !add.has(t.toLowerCase())), ...o.add] },
        { field: "tagsOff", value: [...off.filter((t) => !add.has(t.toLowerCase()) && !remove.has(t.toLowerCase())), ...o.remove] },
      ].map((f) => ({ id: newId(), assetId, sourceId: by.sourceId, field: f.field, value: f.value, held: true, observedAt: now.toISOString(), receivedAt: now.toISOString(), byId: by.byId }));
    });
    await put(tx, "InventoryFact", { id: "text", assetId: "text", sourceId: "text", field: "text", value: "jsonb", held: "boolean", observedAt: "timestamp", receivedAt: "timestamp", byId: "text" }, rows, ["assetId", "field", "sourceId"], ["value", "held", "observedAt", "receivedAt", "byId"]);
    await resettle(tx, ids, by);
  }
}

/** Puts assets away, or takes them back. By hand that stays, also when a source sees them again. */
export async function setState(tx: Db, assets: readonly Pick<Row<"InventoryAsset">, "id" | "customerId" | "state" | "winners" | "revision">[], state: "active" | "archived" | "retired", by: By): Promise<void> {
  const now = new Date().toISOString();
  const these = assets.filter((a) => a.state !== state);
  if (!these.length) return;
  await change(tx, "InventoryAsset", { state: "text", winners: "jsonb", revision: "integer", updatedAt: "timestamp" }, these.map((a) => {
    const { "@state": _, ...rest } = (a.winners ?? {}) as Record<string, unknown>;
    return { id: a.id, state, winners: state === "active" ? rest : { ...rest, "@state": { source: by.sourceId, at: now, manual: true } }, revision: a.revision + 1, updatedAt: now };
  }));
  await domainsFollow(tx, these.map((a) => a.id));
  await networksCount(tx, these.map((a) => a.id));
  await writeChanges(tx, these.map((a) => ({ id: newId(), assetId: a.id, customerId: a.customerId, kind: "state", what: "state", before: a.state, after: state, sourceId: by.sourceId, byId: by.byId, observedAt: now, at: now })));
}

/** The tags of a network in the archive don't count for what is in it any more, and those of one that is back do. */
export async function networksCount(tx: Db, ids: readonly string[]): Promise<void> {
  const networks = await tx.InventoryAsset.where((a) => and(a.id.in([...ids]), a.type.eq("network"))).select("customerId", "spaceId", "ipKey", "ipLast").all();
  if (!networks.length || !(await inventoryPolicy(tx, networks[0]!.customerId)).tags.inherit) return;
  for (const n of networks) await inheritTags(tx, sql`a."spaceId" = ${n.spaceId} AND a."ipKey" >= ${n.ipKey} AND a."ipLast" <= ${n.ipLast}`);
}

/** These and all that became part of them, however long ago. */
export async function partsOf(db: Db, ids: readonly string[]): Promise<string[]> {
  const rows = await db.rows(sql`WITH RECURSIVE down AS (SELECT id FROM "InventoryAsset" WHERE id = ANY(${[...ids]}::text[]) UNION SELECT a.id FROM "InventoryAsset" a JOIN down ON a."mergedIntoId" = down.id) SELECT id FROM down`, { id: "text" });
  return rows.map((r) => r.id);
}
/** For good, with all that hangs on them and what was merged into them: that would be back otherwise. Files of pictures go with the next tidying up. */
export async function deleteAssets(tx: Db, ids: readonly string[]): Promise<number> {
  const all = await partsOf(tx, ids);
  await tx.InventoryMerge.where((m) => m.goneId.in(all)).deleteAndCount();
  await tx.InventoryAsset.where((a) => a.id.in(all)).deleteAndCount();
  return ids.length;
}
