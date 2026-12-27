import type { H3Event } from "h3";
import type { ActivityAction } from "@flawtrail/core";
import { demoOn, queueEmails, queuePluginEvents, queueWebhooks, type Prisma } from "@flawtrail/db";
import type { SessionUser } from "./auth";

export function userAgent(event: H3Event): string | null {
  return getHeader(event, "user-agent")?.slice(0, 300) ?? null;
}

// Only the audit log includes request context. Keep it out of shared feeds.
export function activityMetadata(value: Prisma.JsonValue) {
  const { requestContext: _, ...details } = (value ?? {}) as Record<string, unknown>;
  return details;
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
    const data: Prisma.ActivityEventUncheckedCreateInput = {
      actorId: actor.id,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId ?? null,
      engagementId: a.engagementId ?? null,
      findingId: a.findingId ?? null,
      systemId: a.systemId ?? null,
      metadata: {
        ...a.metadata,
        ...(event && !demoOn() && { requestContext: { method: event.method, device: describeAgent(userAgent(event)) } }),
      } as object,
      ip: event ? keptIp(event) : null,
      tokenId: actor.tokenId ?? null,
    };
    const row = await prisma.activityEvent.create({ data });
    // Not awaited: the person who did this doesn't wait for these to be queued.
    void queueWebhooks(prisma, row);
    void queuePluginEvents(prisma, row);
    void queueEmails(prisma, row);
  } catch (e) {
    console.error("[activity] could not record", a.action, e);
  }
  // Asking the assistant changes nothing by itself.
  if (a.action !== "used_ai") collabRooms.changed({ findingId: a.findingId ?? (a.entityType === "finding" ? a.entityId : null), engagementId: a.engagementId });
}
