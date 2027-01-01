import { hiddenTypes, type AssetType, type Policy, type RelationKind } from "@flawtrail/core/inventory";
import { and, everything, json, only, sql, type Row, type Where } from "@flawtrail/db";
import { byHand, domainsFollow, inventoryPolicy, lockInventory, logChange, reachesCustomer, tidyHistory, type Source } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import type { z } from "zod";
import type { SessionUser } from "../auth";
import { inventoryScope } from "../access";
import type { changeRelationship, relationshipQuery } from "./relationship-input";

type Asset = Row<"InventoryAsset">;
type Link = Row<"InventoryRelation">;
type Query = z.infer<typeof relationshipQuery>;
type Action = z.infer<typeof changeRelationship>;
type Event = { at: string; action: "add" | "edit" | "end"; by: string; note: string; source: string };
type Details = { note?: string; version?: string; events?: Event[]; inactive?: { start: string; end: string }[] };
const missing = () => sayError(404, "inventory.linkMissing");
const fields = (r: Pick<Link, "data">) => (r.data ?? {}) as Details;
const versionOf = (r: Link) => fields(r).version ?? (r.endedAt ?? r.lastSeenAt).toISOString();
const pageSize = 20;

export function relationshipScope(user: SessionUser, customerId: string | null, policy: Policy): Where<"InventoryAsset"> {
  const hidden = hiddenTypes(policy);
  return a => and(inventoryScope(user)(a), a.customerId.eq(customerId), a.mergedIntoId.isNull(),
    hidden.length ? a.type.notIn(hidden) : everything());
}

// Current views can filter by endedAt alone. Historical views also have to exclude
// the gaps between an end and a subsequent reactivation of the same directed link.
export const relationshipAt = (at: Date | null) => !at ? sql`r."endedAt" IS NULL` : sql`
  r."firstSeenAt" <= ${at} AND (r."endedAt" IS NULL OR r."endedAt" > ${at})
  AND NOT EXISTS (SELECT FROM jsonb_array_elements(r.data->'inactive') gap
    WHERE gap->>'start' <= ${at.toISOString()} AND gap->>'end' > ${at.toISOString()})`;

export async function relationships(user: SessionUser, asset: Asset, q: Query) {
  const { id, customerId } = asset;
  const policy = await inventoryPolicy(db, customerId);
  if (hiddenTypes(policy).includes(asset.type as AssetType)) throw missing();
  const visible = only("InventoryAsset", relationshipScope(user, customerId, policy));
  const detail = !!q.relationshipId;
  const inside = !user.outside;
  const status = !inside ? "active" : q.status;
  const start = (q.page - 1) * pageSize;
  const search = q.q?.toLowerCase();
  // Rank both directions separately after visibility filtering. Join metadata
  // only for the page being returned. The timeline is fetched for one link only.
  const rows = await db.rows(sql`
    WITH candidates AS (
      SELECT r.id, r."fromId", r."toId", r.kind, r."fromId" = ${id} AS outgoing,
        CASE WHEN r."fromId" = ${id} THEN r."toId" ELSE r."fromId" END AS peer
      FROM "InventoryRelation" r
      WHERE (r."fromId" = ${id} OR r."toId" = ${id})
        ${detail ? sql`AND r.id = ${q.relationshipId}` : sql``}
        ${inside && detail || status === "all" ? sql`` : status === "active" ? sql`AND r."endedAt" IS NULL` : sql`AND r."endedAt" IS NOT NULL`}
        ${detail || q.direction === "both" ? sql`` : q.direction === "incoming" ? sql`AND r."toId" = ${id}` : sql`AND r."fromId" = ${id}`}
    ), ranked AS (
      SELECT c.*, a.name, a.key, a.type,
        count(*) OVER (PARTITION BY c.outgoing)::int AS total,
        row_number() OVER (PARTITION BY c.outgoing ORDER BY lower(a.name), c.id) AS n
      FROM candidates c
      CROSS JOIN LATERAL (
        WITH "InventoryAsset" AS (SELECT * FROM "InventoryAsset" WHERE id = c.peer LIMIT 1)
        SELECT id, name, key, type FROM ${visible} OFFSET 0
      ) a
      WHERE ${search && !detail ? sql`strpos(lower(a.key || ' ' || a.name || ' ' || c.kind), ${search}) > 0` : sql`TRUE`}
    )
    SELECT x.id, x."fromId", x."toId", x.outgoing, x.kind, x.peer, x.key, x.name, x.type, x.total,
      r."firstSeenAt", r."lastSeenAt", r."endedAt", COALESCE(s.kind, 'import') AS source, s.name AS "sourceName",
      ${inside ? sql`r.data->>'note'` : sql`NULL::text`} AS note,
      r.data->>'version' AS version, ${inside && detail ? sql`r.data->'events'` : sql`NULL::jsonb`} AS events
    FROM ranked x JOIN "InventoryRelation" r ON r.id = x.id
      LEFT JOIN "InventorySource" s ON s.id = r."sourceId"
    WHERE x.n > ${detail ? 0 : start} AND x.n <= ${detail ? 1 : start + pageSize}
    ORDER BY x.outgoing DESC, x.n`, {
    id: "text", fromId: "text", toId: "text", outgoing: "bool", kind: "text", peer: "text", name: "text", key: "text", type: "text",
    total: "int", firstSeenAt: "date", lastSeenAt: "date", endedAt: "date?", source: "text", sourceName: "text?", note: "text?", version: "text?", events: "json?",
  });
  if (detail && !rows.length) throw missing();
  const outgoing = rows.find(r => r.outgoing)?.total ?? 0;
  const incoming = rows.find(r => !r.outgoing)?.total ?? 0;
  const items = rows.map(r => ({
    id: r.id, fromId: r.fromId, toId: r.toId, kind: r.kind as RelationKind, outgoing: r.outgoing,
    asset: { id: r.peer, name: r.name || r.key, key: r.key, type: r.type as AssetType },
    firstSeenAt: r.firstSeenAt.toISOString(), lastSeenAt: r.lastSeenAt.toISOString(), endedAt: r.endedAt?.toISOString() ?? null,
    source: inside ? r.source : "", sourceName: inside && r.source === "plugin" ? r.sourceName : null, note: r.note ?? "", version: r.version ?? (r.endedAt ?? r.lastSeenAt).toISOString(),
    history: (r.events ?? []) as Event[],
  }));
  return { items, outgoing, incoming, nextPage: !detail && Math.max(outgoing, incoming) > start + pageSize ? q.page + 1 : null };
}
export type RelationshipPage = Awaited<ReturnType<typeof relationships>>;

export function retainEvents(events: Event[], history: Policy["history"], now: Date) {
  if (history.keep === "all") return events;
  if (history.keep === "changes") return events.slice(-history.changes);
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - history.months);
  return events.filter(e => e.at >= cutoff.toISOString());
}

export async function writeRelationship(event: H3Event, user: SessionUser, asset: Asset, input: Action, agent?: Source) {
  await throttle(event, `inventory-link:${user.id}`, { limit: 90, windowMs: 60_000, lockMs: 60_000 });
  const customerId = asset.customerId;
  const source = agent ?? await byHand(db);
  if (agent && (!reachesCustomer(agent, customerId) || agent.may.sees !== "auto")) throw sayError(403, "role");
  const result = await db.transaction(async tx => {
    // Deliveries and merges take this same lock, including before a first insert.
    await lockInventory(tx, customerId);
    const policy = await inventoryPolicy(tx, customerId);
    const old = await tx.InventoryRelation.where(input.action === "add"
      ? { fromId: input.from, toId: input.to, kind: input.kind } : { id: input.relationshipId }).first();
    if (input.action !== "add" && !old) throw missing();
    const fromId = input.action === "add" ? input.from : old!.fromId;
    const toId = input.action === "add" ? input.to : old!.toId;
    if (asset.id !== fromId && asset.id !== toId) throw missing();
    if (fromId === toId) throw sayError(400, "inventory.linkSelf");
    const ids = [fromId, toId];
    const pair = await tx.InventoryAsset.where(relationshipScope(user, customerId, policy))
      .where(a => a.id.in(ids)).select("id", "type", "customerId").all();
    if (pair.length !== 2) throw missing();
    if (agent?.may.types.length && pair.some(a => !agent.may.types.includes(a.type as AssetType))) throw sayError(403, "role");
    // Agents can end or reopen only their own explicit links. They cannot take
    // over a manual decision or another source's discovery by naming its id.
    if (agent && old && (old.sourceId !== source.id || !fields(old).version)) throw sayError(403, "role");
    if (old && input.action !== "add" && input.version && versionOf(old) !== input.version) throw sayError(409, "inventory.linkStale");
    if (old && input.action === "edit" && old.endedAt) throw sayError(409, "inventory.linkStale");
    const meta = old ? fields(old) : {};
    if (old && ((input.action === "add" && !old.endedAt) || (input.action === "end" && old.endedAt) ||
        (input.action === "edit" && input.note === (meta.note ?? "")))) {
      return { relationshipId: old.id, version: versionOf(old), already: true, fromId, toId, kind: old.kind };
    }
    const now = new Date(Math.max(Date.now(), meta.version ? Date.parse(meta.version) + 1 : 0));
    const at = now.toISOString();
    const note = input.action === "end" ? meta.note ?? "" : input.note ?? "";
    const timeline = [...(meta.events ?? [])];
    if (old && !timeline.length) {
      const origin = old.sourceId ? await tx.InventorySource.where({ id: old.sourceId }).select("kind", "name").first() : null;
      timeline.push({ at: old.firstSeenAt.toISOString(), action: "add", by: origin?.kind === "plugin" ? origin.name : "", note: "", source: origin?.kind ?? "import" });
      if (old.endedAt) timeline.push({ at: old.endedAt.toISOString(), action: "end", by: "", note: "", source: "import" });
    }
    timeline.push({ at, action: input.action, by: user.name, source: source.kind, note });
    const inactive = [...(meta.inactive ?? [])];
    if (old?.endedAt) inactive.push({ start: old.endedAt.toISOString(), end: at });
    const data = json({ ...meta, version: at, note, inactive, events: retainEvents(timeline, policy.history, now) });
    const kind = input.action === "add" ? input.kind : old!.kind;
    const values = { held: true, data, sourceId: source.id, lastSeenAt: input.action === "add" ? now : old!.lastSeenAt,
      endedAt: input.action === "end" ? now : null };
    const row = old
      ? await tx.InventoryRelation.where({ id: old.id }).updateFirst(values)
      : await tx.InventoryRelation.create({ ...values, fromId, toId, kind, firstSeenAt: now });
    if (!row) throw missing();
    if (kind === "resolves_to") await domainsFollow(tx, [fromId]);
    for (const a of pair) {
      // The other endpoint may be private to a different team. Its name and the
      // note are available only through the two-sided permission check above.
      await logChange(tx, a, { sourceId: source.id, byId: user.id }, "relation", "link_" + input.action, null, null);
    }
    await tx.run(sql`UPDATE "InventoryAsset" SET revision = revision + 1, "updatedAt" = ${now} WHERE id = ANY(${ids}::text[])`);
    await tidyHistory(tx, ids, policy);
    return { relationshipId: row.id, version: at, already: false, fromId, toId, kind };
  });
  const audit = result.already ? null : { actor: user, action: "updated_asset", entityType: "inventory", entityId: asset.id,
    metadata: { name: asset.key, relationshipId: result.relationshipId, relationshipAction: input.action, kind: result.kind } } as const;
  return { ...result, audit };
}
