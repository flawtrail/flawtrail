import { OutboundError, parseOutboundUrl, resolveOutbound, type Webhook } from "@flawtrail/db";
import { WEBHOOK_EVENTS } from "@flawtrail/core";
import { z } from "zod";

// Webhooks in Settings: what a person may enter, and what the browser gets
// back. The signing secret is only in the answers that create one.

export const webhookBody = z.object({
  name: z.string().trim().min(1, "Give it a name.").max(80),
  url: z.string().trim().max(2000),
  // "all" is spelled out, so a list that ends up empty can't mean everything.
  events: z.union([z.literal("all"), z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Choose at least one event.").max(WEBHOOK_EVENTS.length)]),
  enabled: z.boolean(),
});

export const eventsColumn = (events: z.infer<typeof webhookBody>["events"]) => (events === "all" ? [] : [...new Set(events)]);

/**
 * Refuses addresses the worker would refuse, so people hear it while they
 * type. A name that doesn't resolve right now passes: the worker checks again
 * on every attempt, which is what keeps requests out of the internal network.
 */
export async function checkWebhookUrl(raw: string): Promise<string> {
  try {
    const url = parseOutboundUrl(raw);
    await resolveOutbound(url).catch((e) => {
      if (e instanceof OutboundError && e.permanent) throw e;
    });
    return url.href;
  } catch (e) {
    if (e instanceof OutboundError) throw createError({ statusCode: 400, statusMessage: e.message });
    throw e;
  }
}

/** For the audit log and lists: the path can hold a secret. */
export const webhookHost = (url: string) => URL.parse(url)?.host ?? "";

export function webhookRow(w: Webhook) {
  return { id: w.id, name: w.name, url: w.url, host: webhookHost(w.url), events: w.events.length ? w.events : ("all" as const), enabled: w.enabled, createdAt: w.createdAt.toISOString() };
}

const SEND_LIMIT = { limit: 30, windowMs: 60_000, lockMs: 60_000 };
/** The webhook to send something to now, for people who may; refused when it is off. */
export async function webhookToSend(event: Parameters<typeof requirePermission>[0]) {
  const actor = await requirePermission(event, "settings.manage");
  await throttle(event, `webhook-send:${actor.id}`, SEND_LIMIT);
  const webhook = await prisma.webhook.findUnique({ where: { id: param(event) } });
  if (!webhook) notFound("That webhook");
  if (!webhook.enabled) throw createError({ statusCode: 409, statusMessage: "Turn the webhook on first." });
  return { actor, webhook };
}
