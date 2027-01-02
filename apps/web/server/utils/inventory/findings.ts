import { findingRef } from "@flawtrail/core";
import { placesIn, type AssetType } from "@flawtrail/core/inventory";
import { always, and, contains, hasSome, isTaken, or, type Row, type Where } from "@flawtrail/db";
import { findingHolds, givingOf, suggestedBy } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import type { SessionUser } from "../auth";
import { assertPlace } from "./images";

// Findings and the assets they affect. A link says only that: it opens neither of the two for anybody. An asset can be
// seen by people who may not know of every finding on it, and a finding by people who don't see the inventory.

export interface SeenFinding {
  id: string;
  ref: string | null;
  title: string;
  severity: string;
  state: string;
  status: string | null;
  /** How the last retest went: pending, passed or failed. */
  retest: { result: string; at: string } | null;
  updatedAt: string;
  engagement: { id: string; code: string; title: string };
  /** Whether this person may link it to more, and take links away. */
  mayChange: boolean;
}
/** The findings behind these links that this person may see. */
export async function findingsOf(user: SessionUser, ids: string[]): Promise<Map<string, SeenFinding>> {
  if (!ids.length) return new Map();
  const rows = await db.Finding.where((f) => f.id.in(ids))
    .where(await findingScope(user))
    .include("engagement", (e) => always(e.select("id", "code", "title", "lock")))
    .include("retests", (r) => r.where((x) => x.result.neq("cancelled")).orderBy((x) => x.requestedAt.desc()).select("result", "requestedAt", "performedAt"))
    .all();
  return new Map(
    await Promise.all(
      rows.map(async ({ engagement: { lock, ...engagement }, retests, ...f }) => {
        const last = f.releasedAt ? retests[0] : undefined;
        const seen: SeenFinding = {
          id: f.id,
          ref: f.number ? findingRef(f.number, engagement.code) : null,
          title: f.title,
          severity: f.severity,
          state: f.state,
          status: f.releasedAt ? f.status : null,
          retest: last ? { result: last.result, at: (last.performedAt ?? last.requestedAt).toISOString() } : null,
          updatedAt: f.updatedAt.toISOString(),
          engagement,
          mayChange: !lock && !!(await findingAccessFor(user, f))?.canEdit,
        };
        return [f.id, seen] as const;
      }),
    ),
  );
}

// ── From the finding ──

export interface AffectedAsset {
  link: string;
  service: { id: string; port: number; transport: string; name: string } | null;
  endpoint: { id: string; host: string; path: string } | null;
  /** The product and version that it was then, when it is another one now. */
  was: string;
  /** The parts to choose from. */
  services: { id: string; port: number; transport: string; name: string; endpoints: { id: string; host: string; path: string }[] }[];
  asset: { id: string; type: AssetType; key: string; name: string; hostname: string; exposure: string; state: string };
}
/** The assets a finding affects that this person sees. */
export async function assetsOf(user: SessionUser, findingId: string): Promise<AffectedAsset[]> {
  if (!seesInventory(user)) return [];
  const rows = await db.InventoryFinding.where({ findingId })
    .where((l) => l.asset.some(inventoryScope(user)))
    .orderBy((l) => l.createdAt.asc())
    .include("asset", (a) => always(a.select("id", "type", "key", "name", "hostname", "exposure", "state")))
    .include("service", (s) => s.select("id", "port", "transport", "name", "product", "version"))
    .include("endpoint", (e) => e.select("id", "host", "path"))
    .all();
  if (!rows.length) return [];
  const [services, seen] = await Promise.all([
    db.InventoryService.where((s) => s.assetId.in(rows.map((l) => l.asset.id))).orderBy([(s) => s.port.asc(), (s) => s.transport.asc()]).limit(2000).select("id", "assetId", "port", "transport", "name").include("endpoints", (e) => e.orderBy([(x) => x.host.asc(), (x) => x.path.asc()]).select("id", "host", "path")).all(),
    db.InventoryObservation.where((o) => o.id.in(rows.flatMap((l) => l.observationId ?? []))).select("id", "data").all(),
  ]);
  const product = (s: { product?: string | null; version?: string | null } | undefined | null) => [s?.product, s?.version].filter(Boolean).join(" ");
  return rows.map(({ service, ...l }) => {
    const was = product(seen.find((o) => o.id === l.observationId)?.data as { product?: string } | undefined);
    return {
      link: l.id,
      service: service ? { id: service.id, port: service.port, transport: service.transport, name: service.name } : null,
      endpoint: l.endpoint ?? null,
      was: service && was !== product(service) ? was : "",
      services: services.filter((s) => s.assetId === l.asset.id).map(({ assetId: _, ...s }) => s),
      asset: { ...l.asset, type: l.asset.type as AssetType },
    };
  });
}

/** A finding this person may change, in an engagement whose customer has an inventory they see. */
export async function requireLinking(event: H3Event, findingId: string) {
  const a = await requireFinding(event, findingId);
  if (!a.canEdit) throw sayError(403, "inventory.linkNotYours");
  await requireInventory(event);
  const { customerId } = a.engagement.engagement;
  if (!inInventory(a.user, customerId)) throw sayError(404, "missing.inventory");
  return { ...a, customerId };
}

/** Which of the customer's assets somebody means: part of an address, a name or a tag. With nothing typed, those that the finding names. */
export async function assetsLike(user: SessionUser, customerId: string | null, q: string, named: readonly string[], limit = 12) {
  const words = q.trim();
  const said = words ? [] : [...new Set(named.flatMap((line) => placesIn(line).map((p) => p.key)))].slice(0, 50);
  if (!words && !said.length) return db.InventoryAsset.where({ customerId, state: "active", mergedIntoId: null }).where(inventoryScope(user)).where((a) => a.type.neq("network")).orderBy((a) => a.lastSeenAt.desc()).limit(limit).include("services", (s) => s.where({ state: "open" }).orderBy((x) => x.port.asc())).all();
  const like: Where<"InventoryAsset"> = words ? (a) => or(contains(a.key, words), contains(a.hostname, words), contains(a.name, words)) : (a) => or(a.key.in(said), a.hostname.in(said));
  return db.InventoryAsset.where({ customerId, mergedIntoId: null })
    .where(inventoryScope(user))
    .where((a) => and(like(a), a.state.neq("archived")))
    .orderBy([(a) => a.key.asc()])
    .limit(limit)
    .include("services", (s) => s.where({ state: "open" }).orderBy((x) => x.port.asc()))
    .all();
}
export interface AssetPlace { serviceId?: string | null; endpointId?: string | null }
export const linkKey = (findingId: string, assetId: string, p: AssetPlace) => `${findingId}:${assetId}:${p.serviceId ?? ""}:${p.endpointId ?? ""}`;

/** What the service was when somebody said so: it can be another version by the time anybody reads it. */
export const lastSeen = async (p: AssetPlace): Promise<string | null> => (p.serviceId ? ((await db.InventoryObservation.where({ serviceId: p.serviceId }).orderBy((o) => o.lastAt.desc()).select("id").first())?.id ?? null) : null);

/** Links them, or answers with the link that is there. The caller has asked whether this person may. */
export async function linkFinding(event: H3Event, user: SessionUser, finding: Pick<Row<"Finding">, "id" | "engagementId" | "systemId">, asset: Pick<Row<"InventoryAsset">, "id">, place: AssetPlace): Promise<{ link: string; already: boolean }> {
  await assertPlace(asset.id, place);
  const key = linkKey(finding.id, asset.id, place);
  const known = () => db.InventoryFinding.where({ key }).select("id").first();
  const there = await known();
  if (there) return { link: there.id, already: true };
  const row = { findingId: finding.id, assetId: asset.id, serviceId: place.serviceId ?? null, endpointId: place.endpointId ?? null, observationId: await lastSeen(place), key, createdById: user.id };
  const made = await db.InventoryFinding.select("id").create(row).catch((e) => {
    if (isTaken(e)) return null;
    throw e;
  });
  if (!made) return { link: (await known())!.id, already: true };
  await recordActivity(event, { actor: user, action: "linked_asset", entityType: "finding", entityId: finding.id, engagementId: finding.engagementId, findingId: finding.id, systemId: finding.systemId, metadata: { asset: asset.id } });
  return { link: made.id, already: false };
}

// ── What it can tell the inventory ──

/** The finding, when what it says may go to the inventory. Asked for the page and again when somebody sends it. */
export async function requireGiving(event: H3Event, findingId: string) {
  const a = await requireLinking(event, findingId);
  const giving = await givingOf(db, "finding", a.engagement.engagement);
  if (!findingHolds(a.finding, giving)) throw sayError(409, giving.mode === "off" ? `inventory.gives.${giving.why || "off"}` : "inventory.gives.notApproved");
  const { assets, fresh } = await suggestedBy(db, a.finding, giving, a.customerId);
  // Only what this person sees there: the suggestion says what is there now.
  const seen = new Set((await db.InventoryAsset.where((x) => x.id.in(assets.map((s) => s.asset.id))).where(inventoryScope(a.user)).select("id").all()).map((x) => x.id));
  // What isn't there yet is only told to who sees all of it: of the others, it would say whether something they don't see is there.
  return { ...a, giving, assets: assets.filter((s) => seen.has(s.asset.id)), fresh: seesAllAssets(a.user) ? fresh : [] };
}

/** Which roles read what goes in. */
export async function readersOf(): Promise<string[]> {
  const roles = await db.Role.where((r) => hasSome(r.permissions, ["inventory.view", "inventory.view_all"])).orderBy((r) => r.name.asc()).select("name").all();
  return roles.map((r) => r.name);
}
