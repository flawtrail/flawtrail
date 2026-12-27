import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { WEBHOOK_DETAILS, WEBHOOK_EVENTS, WEBHOOK_PAYLOAD_VERSION, WEBHOOK_PING, findingRef, inEveryEvent, isActivityAction, type WebhookPayload } from "@flawtrail/core";
import type { PrismaClient } from "./generated/client";
import { publicOrigin } from "./origin";

// Webhooks: which ones want an event, what they are told, and how it is
// signed. Shared by the web app and the worker, which both write activity.
// The worker delivers (apps/worker/src/webhooks.ts).

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
/** How long to wait after each failed attempt: eight attempts over about 21 hours. */
export const WEBHOOK_PAUSES = [30 * SECOND, 2 * MINUTE, 10 * MINUTE, 30 * MINUTE, 2 * HOUR, 6 * HOUR, 12 * HOUR];

export const newWebhookSecret = () => `whsec_${randomBytes(32).toString("base64url")}`;

/** The signature of one attempt. The timestamp is signed too, so an old request can't be replayed as new. */
export function signWebhook(secret: string, timestamp: number, body: string): string {
  return `v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

function link(path: string): string | null {
  const origin = publicOrigin();
  return origin && origin + path;
}

/** A state such as in_review, or a day or moment as it is stored. Never words that somebody wrote. */
const PLAIN = /^(?:[a-z_]{1,40}|\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?)$/;

/** Only fields on the list, and only when they look like a state, a date or a number. */
export function webhookDetails(action: string, metadata: unknown): WebhookPayload["details"] {
  const fields = isActivityAction(action) ? (WEBHOOK_DETAILS[action] ?? []) : [];
  const given = (metadata ?? {}) as Record<string, unknown>;
  return Object.fromEntries(fields.map((f) => [f, given[f]] as const).filter((x): x is [string, string | number] => typeof x[1] === "number" || (typeof x[1] === "string" && PLAIN.test(x[1]))));
}

const eventInclude = {
  actor: { select: { id: true, name: true, kind: true } },
  engagement: { select: { id: true, code: true, title: true } },
  finding: { select: { id: true, number: true, engagement: { select: { code: true } } } },
  system: { select: { id: true, key: true, name: true } },
} as const;

export interface WebhookEventRow {
  action: string;
  createdAt: Date;
  entityType: string;
  entityId: string | null;
  metadata: unknown;
  actor: { id: string; name: string; kind: string } | null;
  engagement: { id: string; code: string; title: string } | null;
  finding: { id: string; number: number | null; engagement: { code: string } } | null;
  system: { id: string; key: string; name: string } | null;
}

/** Built field by field: nothing leaves because someone added a column or a metadata key. */
export function webhookPayload(e: WebhookEventRow, organisation: string): Omit<WebhookPayload, "id"> {
  return {
    version: WEBHOOK_PAYLOAD_VERSION,
    event: e.action,
    time: e.createdAt.toISOString(),
    organisation,
    actor: e.actor && { id: e.actor.id, name: e.actor.name, kind: e.actor.kind },
    subject: { type: e.entityType, id: e.entityId },
    engagement: e.engagement && { id: e.engagement.id, code: e.engagement.code, title: e.engagement.title, url: link(`/engagements/${e.engagement.id}`) },
    finding: e.finding && { id: e.finding.id, ref: e.finding.number ? findingRef(e.finding.number, e.finding.engagement.code) : null, url: link(`/findings/${e.finding.id}`) },
    system: e.system && { id: e.system.id, key: e.system.key, name: e.system.name, url: link(`/systems/${e.system.id}`) },
    details: webhookDetails(e.action, e.metadata),
  };
}

const organisationName = async (prisma: PrismaClient) => (await prisma.orgSettings.findUnique({ where: { id: "org" }, select: { orgName: true } }))?.orgName ?? "";

const jobFor = (webhookId: string, deliveryId: string, attempts: number) => ({ type: "webhook", payload: { webhookId, deliveryId }, maxAttempts: attempts });

async function enqueue(prisma: PrismaClient, webhookIds: string[], payload: Omit<WebhookPayload, "id">, attempts: number): Promise<string[]> {
  const rows = webhookIds.map((webhookId) => ({ id: randomUUID(), webhookId, event: payload.event }));
  await prisma.$transaction([
    prisma.webhookDelivery.createMany({ data: rows.map((r) => ({ ...r, payload: { ...payload, id: r.id } })) }),
    prisma.job.createMany({ data: rows.map((r) => jobFor(r.webhookId, r.id, attempts)) }),
  ]);
  return rows.map((r) => r.id);
}

/**
 * Queue an activity event, just written, for the webhooks that want it. Never
 * throws: what happened has already happened. One small query when no webhook
 * wants it.
 */
export async function queueWebhooks(prisma: PrismaClient, event: { id: string; action: string }): Promise<void> {
  try {
    const { action } = event;
    if (!isActivityAction(action) || !WEBHOOK_EVENTS.includes(action)) return;
    const hooks = await prisma.webhook.findMany({
      where: { enabled: true, OR: [{ events: { has: action } }, ...(inEveryEvent(action) ? [{ events: { isEmpty: true } }] : [])] },
      select: { id: true },
    });
    if (!hooks.length) return;
    const [row, organisation] = await Promise.all([prisma.activityEvent.findUnique({ where: { id: event.id }, include: eventInclude }), organisationName(prisma)]);
    if (row) await enqueue(prisma, hooks.map((h) => h.id), webhookPayload(row, organisation), WEBHOOK_PAUSES.length + 1);
  } catch (e) {
    console.error("[webhooks] could not queue", event.action, e);
  }
}

/** A test event, tried once so the answer comes quickly. Returns the delivery. */
export async function queuePing(prisma: PrismaClient, webhookId: string, actor: { id: string; name: string; kind: string }): Promise<string> {
  const row = { action: WEBHOOK_PING, createdAt: new Date(), entityType: "webhook", entityId: webhookId, metadata: {}, actor, engagement: null, finding: null, system: null };
  const [id] = await enqueue(prisma, [webhookId], webhookPayload(row, await organisationName(prisma)), 1);
  return id!;
}

/** Send a finished delivery again, under the same id. False when it is still waiting to go out. */
export async function requeueDelivery(prisma: PrismaClient, webhookId: string, deliveryId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const reset = await tx.webhookDelivery.updateMany({
      where: { id: deliveryId, webhookId, status: { not: "queued" } },
      data: { status: "queued", attempts: 0, responseStatus: null, error: null, durationMs: null, finishedAt: null },
    });
    if (reset.count) await tx.job.create({ data: jobFor(webhookId, deliveryId, WEBHOOK_PAUSES.length + 1) });
    return reset.count > 0;
  });
}
