import type { H3Event } from "h3";
import { FETCH_ACTIONS, type ActivityAction } from "@flawtrail/core";
import { demoOn, queueEmails, queuePluginEvents, queueWebhooks, json, type JsonValue, type New, type Where } from "@flawtrail/db";
import type { SessionUser } from "./auth";

export function userAgent(event: H3Event): string | null {
  return getHeader(event, "user-agent")?.slice(0, 300) ?? null;
}

// Only the audit log includes request context. Keep it out of shared feeds.
export function activityMetadata(value: JsonValue) {
  const { requestContext: _, ...details } = (value ?? {}) as Record<string, unknown>;
  return details;
}

/**
 * What the assets that these are about are called. Only their ids are kept: who reads what happened to a finding may not know of the
 * inventory. `may`: which of them this reader sees.
 */
export async function assetNames(rows: readonly { metadata: JsonValue }[], may: Where<"InventoryAsset">): Promise<(metadata: JsonValue) => { name?: string }> {
  const idIn = (m: JsonValue) => (m as { asset?: unknown } | null)?.asset;
  const ids = [...new Set(rows.map((r) => idIn(r.metadata)).filter((x): x is string => typeof x === "string"))];
  const names = new Map(ids.length ? (await db.InventoryAsset.where((a) => a.id.in(ids)).where(may).select("id", "key").all()).map((a) => [a.id, a.key]) : []);
  return (m) => { const name = names.get(idIn(m) as string); return name ? { name } : {}; };
}

export type EntityType =
  | "engagement"
  | "finding"
  | "inbox"
  | "test_request"
  | "system"
  | "customer"
  | "template"
  | "checklist"
  | "snippet"
  | "component"
  | "field"
  | "theme"
  | "user"
  | "group"
  | "role"
  | "vendor"
  | "token"
  | "connection"
  | "settings"
  | "asset"
  | "inventory"
  | "passkey"
  | "webhook"
  | "synonym"
  | "plugin"
  | "backup";

export interface ActivityInput {
  /** The person or agent; pass the SessionUser to record the API token too. */
  actor: SessionUser | string | null;
  action: ActivityAction;
  entityType: EntityType;
  entityId?: string | null;
  engagementId?: string | null;
  findingId?: string | null;
  systemId?: string | null;
  /** Never secrets, never comment or finding text. */
  metadata?: Record<string, unknown>;
}

/** Append to the audit log. Failure is logged, never thrown: the action itself already happened. */
export async function recordActivity(event: H3Event | null, a: ActivityInput): Promise<void> {
  const actor = typeof a.actor === "string" || a.actor === null ? { id: a.actor, tokenId: undefined } : a.actor;
  try {
    const data: New<"ActivityEvent"> = {
      actorId: actor.id,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId ?? null,
      engagementId: a.engagementId ?? null,
      findingId: a.findingId ?? null,
      systemId: a.systemId ?? null,
      metadata: json({
        ...a.metadata,
        ...(event && !demoOn() && { requestContext: { method: event.method, device: describeAgent(userAgent(event)) } }),
      }),
      ip: event ? keptIp(event) : null,
      tokenId: actor.tokenId ?? null,
    };
    const row = await db.ActivityEvent.create(data);
    // Not awaited: the person who did this doesn't wait for these to be queued.
    void queueWebhooks(db, row);
    void queuePluginEvents(db, row);
    void queueEmails(db, row);
  } catch (e) {
    console.error("[activity] could not record", a.action, e);
  }
  // Asking the assistant and fetching something change nothing by themselves.
  if (a.action !== "used_ai" && !FETCH_ACTIONS.includes(a.action)) collabRooms.changed({ findingId: a.findingId ?? (a.entityType === "finding" ? a.entityId : null), engagementId: a.engagementId });
}
