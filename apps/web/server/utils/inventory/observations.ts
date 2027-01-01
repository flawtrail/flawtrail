import { randomUUID } from "node:crypto";
import { hiddenTypes, typePolicy, type AssetType } from "@flawtrail/core/inventory";
import { json, only, sql, type Row } from "@flawtrail/db";
import { inventoryPolicy, lockInventory, put, type Source } from "@flawtrail/db/inventory";
import type { InventoryComparison } from "@flawtrail/plugin-kit";
import type { z } from "zod";
import type { SessionUser } from "../auth";
import type { observationQuery, reviewObservation } from "./observation-input";
import { relationshipScope } from "./relationships";

type Query = z.infer<typeof observationQuery>;
type Asset = Row<"InventoryAsset">;
const pageSize = 25;
const active = (status: string) => status === "open" || status === "acknowledged";

// The external mapping, never an asset ID supplied by a plugin, determines the
// source, customer and target. Batch both reads and writes, including history.
export function saveComparisons(source: Source, customerId: string | null, items: InventoryComparison[]) {
  return db.transaction(async tx => {
    await lockInventory(tx, customerId);
    const policy = await inventoryPolicy(tx, customerId);
    const services = typePolicy(policy, "service").shown;
    const mappings = await tx.rows(sql`
      SELECT e.id, e."externalId" FROM "InventoryExternal" e
      JOIN "InventoryAsset" a ON a.id = e."assetId"
      JOIN "InventorySource" s ON s.id = e."sourceId" AND s.state = 'active'
      WHERE e."sourceId" = ${source.id} AND e.scope = ${customerId ?? "own"}
        AND e."externalId" = ANY(${items.map(i => i.externalId)}::text[])
        AND a."customerId" IS NOT DISTINCT FROM ${customerId}::text AND a.state = 'active' AND a."mergedIntoId" IS NULL
        AND a.type <> ALL(${hiddenTypes(policy)}::text[])
        ${source.may.types.length ? sql`AND a.type = ANY(${source.may.types}::text[])` : sql``}
    `, { id: "text", externalId: "text" });
    const ids = new Map(mappings.map(m => [m.externalId, m.id]));
    const pending = new Map<string, InventoryComparison>();
    const keyOf = (external: string, key: string) => external + ":" + key;
    for (const item of items) {
      const ref = ids.get(item.externalId);
      if (!ref || (!services && item.port)) continue;
      pending.set(keyOf(ref, item.key), { ...item, externalId: ref });
    }
    if (!pending.size) return { accepted: 0 };
    const existing = await tx.rows(sql`
      SELECT s.* FROM jsonb_to_recordset(${JSON.stringify([...pending.values()])}::jsonb) AS x("externalId" text, key text)
      JOIN "InventorySignal" s ON s."externalId" = x."externalId" AND s.key = x.key
    `, { id: "text", externalId: "text", key: "text", kind: "text", title: "text", expected: "text", observed: "text",
      port: "int?", transport: "text?", status: "text", firstAt: "date", changedAt: "date", lastAt: "date", revision: "int" });
    const old = new Map(existing.map(r => [keyOf(r.externalId, r.key), r]));
    const updates = [], events = [];
    const at = new Date().toISOString();
    for (const [k, item] of pending) {
      const prev = old.get(k);
      // Only positive evidence of agreement closes an existing discrepancy.
      // An omitted port, lost mapping or interrupted run has no such meaning.
      if (item.status === "resolved" && (!prev || !active(prev.status))) continue;
      const identity = item.status === "resolved" && prev ? { kind: prev.kind, title: prev.title } : {};
      const payload = { ...item, ...identity, port: item.port ?? null, transport: item.transport ?? null };
      const same = prev && prev.kind === item.kind && prev.title === item.title && prev.expected === item.expected &&
        prev.observed === item.observed && prev.port === payload.port && prev.transport === payload.transport;
      const status = same && prev.status === "acknowledged" && item.status === "open" ? "acknowledged" : item.status;
      const changed = !same || prev.status !== status;
      const revision = (prev?.revision ?? 0) + Number(changed);
      const id = prev?.id ?? randomUUID();
      updates.push({ ...payload, id, status, firstAt: prev?.firstAt.toISOString() ?? at, lastAt: at,
        changedAt: changed ? at : prev!.changedAt.toISOString(), revision });
      if (changed) {
        const action = status === "recorded" || status === "resolved" ? status :
          !prev ? "detected" : prev.status === "resolved" || prev.status === "acknowledged" ? "reopened" : "changed";
        events.push({ id: randomUUID(), signalId: id, revision, at, action, byId: null,
          details: { kind: payload.kind, title: payload.title, expected: item.expected, observed: item.observed } });
      }
    }
    await put(tx, "InventorySignal", {
      id: "text", externalId: "text", key: "text", kind: "text", title: "text", expected: "text", observed: "text",
      port: "integer", transport: "text", status: "text", firstAt: "timestamp", lastAt: "timestamp", changedAt: "timestamp", revision: "integer",
    }, updates, ["id"], ["kind", "title", "expected", "observed", "port", "transport", "status", "lastAt", "changedAt", "revision"]);
    await put(tx, "InventorySignalEvent", { id: "text", signalId: "text", revision: "integer", at: "timestamp", action: "text", byId: "text", details: "jsonb" }, events, ["id"]);
    return { accepted: updates.length };
  });
}

const missing = () => sayError(404, "inventory.observations.missing");

export async function observations(user: SessionUser, customerId: string | null, query: Query, asset?: Asset) {
  if (user.outside) throw missing();
  const policy = await inventoryPolicy(db, customerId);
  const visible = only("InventoryAsset", relationshipScope(user, customerId, policy));
  const q = query;
  const rows = await db.rows(sql`
    SELECT s.id, s.kind, s.title, s.expected, s.observed, s.port, s.transport, s.status, s.revision,
      s."firstAt", s."lastAt", s."changedAt", p.name AS source, p.key AS "sourceKey",
      a.id AS "assetId", a.key AS asset, a.name, a.type
    FROM "InventorySignal" s
    JOIN "InventoryExternal" e ON e.id = s."externalId"
    JOIN "InventorySource" p ON p.id = e."sourceId"
    JOIN (SELECT id, key, name, type FROM ${visible}) a ON a.id = e."assetId"
    WHERE e.scope = ${customerId ?? "own"}
      ${asset ? sql`AND a.id = ${asset.id}` : sql``}
      ${typePolicy(policy, "service").shown ? sql`` : sql`AND s.port IS NULL`}
      ${q.source ? sql`AND p.key = ${"plugin:" + q.source}` : sql``}
      ${q.kind ? sql`AND s.kind = ${q.kind}` : sql``}
      ${q.observationId ? sql`AND s.id = ${q.observationId}` : q.status === "all" ? sql`` :
        q.status === "active" ? sql`AND s.status IN ('open','acknowledged')` : sql`AND s.status = ${q.status}`}
    ORDER BY s."changedAt" DESC, s.id DESC LIMIT ${pageSize + 1} OFFSET ${q.observationId ? 0 : (q.page - 1) * pageSize}
  `, { id: "text", kind: "text", title: "text", expected: "text", observed: "text", port: "int?", transport: "text?",
    revision: "int", status: "text", firstAt: "date", lastAt: "date", changedAt: "date", source: "text", sourceKey: "text",
    assetId: "text", asset: "text", name: "text", type: "text" });
  if (q.observationId && !rows.length) throw missing();
  const events = q.observationId ? await db.rows(sql`
    SELECT h.revision, h.at, h.action, h.details, u.name AS actor FROM "InventorySignalEvent" h
    LEFT JOIN "User" u ON u.id = h."byId"
    WHERE h."signalId" = ${q.observationId} ORDER BY h.revision DESC LIMIT ${pageSize + 1} OFFSET ${(q.historyPage - 1) * pageSize}
  `, { revision: "int", at: "date", action: "text", details: "json", actor: "text?" }) : [];
  return {
    items: rows.slice(0, pageSize).map(r => ({ ...r, sourceKey: r.sourceKey.replace(/^plugin:/, ""),
      firstAt: r.firstAt.toISOString(), lastAt: r.lastAt.toISOString(), changedAt: r.changedAt.toISOString(),
      url: "/inventory/" + r.assetId + "?tab=observations" })),
    nextPage: rows.length > pageSize ? q.page + 1 : null,
    history: events.slice(0, pageSize).map(e => ({ ...e, at: e.at.toISOString(),
      details: e.details as { title: string; expected: string; observed: string; kind: string } })),
    nextHistoryPage: events.length > pageSize ? q.historyPage + 1 : null,
  };
}

export async function review(user: SessionUser, asset: Asset, input: z.infer<typeof reviewObservation>) {
  if (user.outside || user.kind !== "human" || user.tokenId) throw sayError(403, "role");
  return db.transaction(async tx => {
    await lockInventory(tx, asset.customerId);
    const policy = await inventoryPolicy(tx, asset.customerId);
    const row = await tx.InventorySignal.where({ id: input.observationId })
      .where(s => s.external.some({ assetId: asset.id, scope: asset.customerId ?? "own" })).first();
    if (!row || hiddenTypes(policy).includes(asset.type as AssetType) || (row.port && !typePolicy(policy, "service").shown)) throw missing();
    const ack = input.action === "acknowledge";
    if (row.revision !== input.revision || row.status !== (ack ? "open" : "acknowledged"))
      throw sayError(409, "inventory.observations.stale");
    const revision = row.revision + 1, at = new Date();
    await tx.InventorySignal.where({ id: row.id }).updateFirst({ revision, status: ack ? "acknowledged" : "open", changedAt: at });
    await tx.InventorySignalEvent.create({ signalId: row.id, action: ack ? "acknowledged" : "reopened", byId: user.id, revision, at,
      details: json({ kind: row.kind, title: row.title, expected: row.expected, observed: row.observed }) });
    return { revision };
  });
}
