import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { WEBHOOK_DETAILS, WEBHOOK_EVENTS, WEBHOOK_PAYLOAD_VERSION, WEBHOOK_PING, findingRef, inEveryEvent, isActivityAction, type WebhookPayload } from "@flawtrail/core";
import { or } from "@prisma/orm-postgres/orm-client";
import type { Db } from "./client";
import { publicOrigin } from "./origin";
import { addAll, always, has, isEmpty, nothing } from "./query";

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

const organisationName = async (db: Db) => (await db.OrgSettings.where({ id: "org" }).select("orgName").first())?.orgName ?? "";

const jobFor = (webhookId: string, deliveryId: string, attempts: number) => ({ type: "webhook", payload: { webhookId, deliveryId }, maxAttempts: attempts });

async function enqueue(db: Db, webhookIds: string[], payload: Omit<WebhookPayload, "id">, attempts: number): Promise<string[]> {
  const rows = webhookIds.map((webhookId) => ({ id: randomUUID(), webhookId, event: payload.event }));
  await db.transaction(async (tx) => {
    await addAll(tx, "WebhookDelivery", rows.map((r) => ({ ...r, payload: { ...payload, id: r.id } })));
    await addAll(tx, "Job", rows.map((r) => jobFor(r.webhookId, r.id, attempts)));
  });
  return rows.map((r) => r.id);
}

/**
 * Queue an activity event, just written, for the webhooks that want it. Never
 * throws: what happened has already happened. One small query when no webhook
 * wants it.
 */
export async function queueWebhooks(db: Db, event: { id: string; action: string }): Promise<void> {
  try {
    const { action } = event;
    if (!isActivityAction(action) || !WEBHOOK_EVENTS.includes(action)) return;
    const hooks = await db.Webhook.where({ enabled: true })
      .where((w) => or(has(w.events, action), inEveryEvent(action) ? isEmpty(w.events) : nothing()))
      .select("id")
      .all();
    if (!hooks.length) return;
    const [row, organisation] = await Promise.all([
      db.ActivityEvent.where({ id: event.id })
        .include("actor", (a) => a.select("id", "name", "kind"))
        .include("engagement", (e) => e.select("id", "code", "title"))
        .include("finding", (f) => f.select("id", "number").include("engagement", (e) => always(e.select("code"))))
        .include("system", (s) => s.select("id", "key", "name"))
        .first(),
      organisationName(db),
    ]);
    if (row) await enqueue(db, hooks.map((h) => h.id), webhookPayload(row, organisation), WEBHOOK_PAUSES.length + 1);
  } catch (e) {
    console.error("[webhooks] could not queue", event.action, e);
  }
}

/** A test event, tried once so the answer comes quickly. Returns the delivery. */
export async function queuePing(db: Db, webhookId: string, actor: { id: string; name: string; kind: string }): Promise<string> {
  const row = { action: WEBHOOK_PING, createdAt: new Date(), entityType: "webhook", entityId: webhookId, metadata: {}, actor, engagement: null, finding: null, system: null };
  const [id] = await enqueue(db, [webhookId], webhookPayload(row, await organisationName(db)), 1);
  return id!;
}

/** Send a finished delivery again, under the same id. False when it is still waiting to go out. */
export async function requeueDelivery(db: Db, webhookId: string, deliveryId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const reset = await tx.WebhookDelivery.where({ id: deliveryId, webhookId })
      .where((d) => d.status.neq("queued"))
      .updateAndCount({ status: "queued", attempts: 0, responseStatus: null, error: null, durationMs: null, finishedAt: null });
    if (reset) await tx.Job.create(jobFor(webhookId, deliveryId, WEBHOOK_PAUSES.length + 1));
    return reset > 0;
  });
}
