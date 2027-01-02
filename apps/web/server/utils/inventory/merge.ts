import { isNothing, isWho, type AssetType, type Who } from "@flawtrail/core/inventory";
import { count, type Db, type Row } from "@flawtrail/db";
import { assetFields, canBeOne, mergeAssets, sameAnswer, tryOut, undoMerge, valueOf, type By, type Undone } from "@flawtrail/db/inventory";
import type { SessionUser } from "../auth";
import { reviewable } from "./review";
import { orSay } from "./settings";
import { whoIn } from "./who";

// What merging two assets will do, and what undoing it will. Both are worked out by doing it and taking it back
// (tryOut in packages/db/src/inventory/merge.ts), so what a page says is what happens.

type Asset = Row<"InventoryAsset">;
/** The columns that are facts, in the order in which a page has them. */
const COLUMNS = ["name", "hostname", "system", "environment", "os", "provider", "region", "asn", "country"];

/** The two of them: the one that they are on, and another that they can see too. */
export async function otherOf(user: SessionUser, asset: Asset, id: string): Promise<Asset> {
  const other = await db.InventoryAsset.where({ id, customerId: asset.customerId, mergedIntoId: null }).where(inventoryScope(user)).first();
  if (!other || other.id === asset.id) throw sayError(404, "missing.asset");
  if (!canBeOne(asset.type, other.type)) throw sayError(400, "inventory.merge.kinds");
  return other;
}

async function valuesOf(db: Db, assets: Asset[]) {
  const [defs, contacts] = await Promise.all([assetFields(db, { archived: true }), db.InventoryContact.where((c) => c.assetId.in(assets.map((a) => a.id))).all()]);
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const keys = [...COLUMNS, ...defs.filter((d) => !d.archivedAt && !COLUMNS.includes(d.key)).map((d) => d.key)];
    // What has no name of its own is called what it is: an address.
  const ownName = (a: Asset, k: string, v: unknown) => (k === "name" && v === a.key ? "" : v);
  return { defs: byKey, keys, of: (a: Asset) => new Map(keys.map((k) => [k, ownName(a, k, valueOf(a, k, contacts.filter((c) => c.assetId === a.id), byKey))])) };
}

/** How the two are now, and what will count when they are one. */
export async function mergePreview(user: SessionUser, kept: Asset, gone: Asset, by: By) {
  const before = await valuesOf(db, [kept, gone]);
  const [a, b] = [before.of(kept), before.of(gone)];
  // Of findings and questions only those that this person can open: a number tells about the others too.
  const [finding, question] = [await findingScope(user), await reviewable(user, kept.customerId, true)];
  const mine = async (tx: Db) => ({
    findings: await count(tx.InventoryFinding.where({ assetId: kept.id }).where((l) => l.finding.some(finding))),
    proposals: await count(tx.InventoryProposal.where({ assetId: kept.id }).where(question)),
  });
  const done = await orSay(tryOut(db, async (tx) => {
    const had = await mine(tx);
    const { asset, moved, samePorts } = await mergeAssets(tx, kept.id, gone.id, by);
    const has = await mine(tx);
    return { asset, moved, samePorts, findings: has.findings - had.findings, proposals: has.proposals - had.proposals, values: (await valuesOf(tx, [asset])).of(asset) };
  }));
  const who = await whoIn([...a.values(), ...b.values(), ...done.values.values()]);
  const systems = await db.System.where(systemScope(user)).where((s) => s.id.in([a.get("system"), b.get("system"), done.values.get("system")].filter((v): v is string => typeof v === "string"))).select("id", "name").all();
  const fields = before.keys.flatMap((key) => {
    const three = [a.get(key), b.get(key), done.values.get(key)];
    if (three.every(isNothing)) return [];
    const def = before.defs.get(key);
    const say = (v: unknown): unknown => (isNothing(v) ? null : key === "system" ? (systems.find((s) => s.id === v)?.name ?? "") : isWho(def?.type ?? "") ? (v as Who[]).map((w) => who(w).name) : v);
    return [{ key, label: def?.label ?? "", kept: say(three[0]), gone: say(three[1]), after: say(three[2]), differ: !isNothing(three[0]) && !isNothing(three[1]) && !sameAnswer(three[0], three[1]) }];
  });
  const n = (key: keyof typeof done.moved) => done.moved[key] ?? 0;
  return {
    fields,
    tags: done.asset.tags,
    news: { tags: done.asset.tags.filter((t) => !kept.tags.includes(t)) },
    /** What comes along from the one that goes, and ports that both have and that are one afterwards. */
    comes: { services: n("InventoryService"), findings: done.findings, images: n("InventoryImage"), notes: n("InventoryNote"), dns: n("InventoryDns"), relations: n("InventoryRelation"), certificates: n("InventoryCertificateUse"), snapshots: n("InventorySnapshot"), proposals: done.proposals },
    same: { services: done.samePorts },
    exposure: { kept: kept.exposure, gone: gone.exposure, after: done.asset.exposure, via: done.asset.exposedVia },
  };
}

/** A merge of assets that they can see. The one that is gone is part of the other one, so it is that one that counts. */
export async function mergeFor(user: SessionUser, id: string) {
  const merge = await db.InventoryMerge.where({ id }).select("id", "keptId", "goneId", "undoneAt", "customerId").first();
  const mine = (one: string) => db.InventoryAsset.where({ id: one }).where(inventoryScope(user)).first();
  const [kept, gone] = merge ? await Promise.all([mine(merge.keptId), mine(merge.goneId)]) : [null, null];
  if (!merge || !kept || !gone) throw sayError(404, "missing.merge");
  return { merge, kept, gone };
}
export const undoPreview = async (user: SessionUser, id: string, by: By) => undone(user, await orSay(tryOut(db, (tx) => undoMerge(tx, id, by))));
/** What can't be moved back, in what the fields are called. */
export async function undone(user: SessionUser, { stays, lost, unlinked }: Undone) {
  const [defs, finding] = [await assetFields(db, { archived: true }), await findingScope(user)];
  const findings = unlinked.length ? await count(db.Finding.where((f) => f.id.in(unlinked)).where(finding)) : 0;
  return { stays: stays.map((key) => ({ key, label: defs.find((d) => d.key === key)?.label ?? "" })), lost: { services: lost.InventoryService ?? 0, images: lost.InventoryImage ?? 0, notes: lost.InventoryNote ?? 0, findings } };
}
export const refShort = (a: Asset) => ({ id: a.id, type: a.type as AssetType, key: a.key, name: a.name, hostname: a.hostname });
