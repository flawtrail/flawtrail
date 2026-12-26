import { OutboundError, WEBHOOK_PAUSES, decryptSecret, postOutbound, signWebhook, type Job, type PrismaClient } from "@flawtrail/db";
import { log } from "./log";

// Delivers webhooks. What is sent and when is decided where the event is
// written (packages/db/src/webhooks.ts); docs/WEBHOOKS.md describes the
// request for people who write receivers.

const TIMEOUT_MS = 10_000;
/** Deliveries are a log for finding out what went wrong, not an archive. */
const KEEP_MS = 30 * 24 * 60 * 60_000;

/** The pause after a failed attempt. */
export const webhookPause = (attempt: number) => WEBHOOK_PAUSES[Math.min(attempt, WEBHOOK_PAUSES.length) - 1]!;

function explain(status: number): string {
  if (status >= 300 && status < 400) return "The receiver answered with a redirect, which isn't followed. Use the final address.";
  return `The receiver answered with status ${status}.`;
}

/** One attempt. Throws when it should be tried again. */
export async function deliverWebhook(prisma: PrismaClient, job: Job, timeoutMs = TIMEOUT_MS): Promise<object> {
  const { deliveryId } = job.payload as { deliveryId: string };
  // Read now, not when it was queued: the webhook may be off, gone or changed since.
  const delivery = await prisma.webhookDelivery.findUnique({ where: { id: deliveryId }, include: { webhook: true } });
  if (!delivery) return { skipped: "deleted" };
  const { webhook } = delivery;
  const finish = (data: { status: "delivered" | "failed" | "queued"; error: string | null; responseStatus?: number | null; durationMs?: number; attempts?: number }) =>
    prisma.webhookDelivery.updateMany({ where: { id: deliveryId }, data: { ...data, finishedAt: data.status === "queued" ? null : new Date() } });
  if (!webhook.enabled) {
    await finish({ status: "failed", error: "The webhook was turned off before this was sent." });
    return { skipped: "off" };
  }

  const started = Date.now();
  let responseStatus: number | null = null;
  let error: OutboundError | null = null;
  try {
    const body = JSON.stringify(delivery.payload);
    const timestamp = Math.floor(started / 1000);
    responseStatus = await postOutbound(webhook.url, {
      timeoutMs,
      body,
      headers: {
        "content-type": "application/json",
        "user-agent": "Flawtrail-Webhooks/1",
        "x-flawtrail-event": delivery.event,
        "x-flawtrail-delivery": delivery.id,
        "x-flawtrail-timestamp": String(timestamp),
        "x-flawtrail-signature": signWebhook(readSecret(webhook.secret), timestamp, body),
      },
    });
    if (responseStatus < 200 || responseStatus > 299) error = new OutboundError(explain(responseStatus));
  } catch (e) {
    error = e instanceof OutboundError ? e : new OutboundError("Something went wrong in Flawtrail. The worker's log has the details.");
    if (!(e instanceof OutboundError)) log.error("webhook error", { delivery: deliveryId, error: (e as Error).message });
  }

  const outcome = { responseStatus, durationMs: Date.now() - started, attempts: job.attempts, error: error?.message ?? null };
  const again = !!error && !error.permanent && job.attempts < job.maxAttempts;
  await finish({ ...outcome, status: !error ? "delivered" : again ? "queued" : "failed" });
  if (error && !error.permanent) throw error;
  return { status: responseStatus };
}

function readSecret(stored: string): string {
  try {
    const secret = decryptSecret(stored);
    if (secret) return secret;
  } catch {
    // SECRETS_KEY changed since it was stored.
  }
  throw new OutboundError("The signing secret can't be read. Make a new one.", true);
}

/** Drops old deliveries, and closes those whose job is gone (its worker died on the last attempt). */
export async function tidyWebhooks(prisma: PrismaClient): Promise<void> {
  const before = new Date(Date.now() - KEEP_MS);
  await prisma.webhookDelivery.deleteMany({ where: { createdAt: { lt: before } } });
  await prisma.job.deleteMany({ where: { type: "webhook", status: { in: ["done", "failed"] }, finishedAt: { lt: before } } });
  await prisma.$executeRaw`
    UPDATE "WebhookDelivery" d SET status = 'failed', error = 'The worker stopped while sending this.', "finishedAt" = now() AT TIME ZONE 'UTC'
    WHERE d.status = 'queued' AND NOT EXISTS (
      SELECT 1 FROM "Job" j WHERE j.type = 'webhook' AND j.status IN ('queued', 'running') AND j.payload->>'deliveryId' = d.id
    )`;
}
