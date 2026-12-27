import { ACTIVITY, ACTIVITY_ACTIONS, QUIET_ACTIONS, type ActivityAction } from "./activity";

// What webhooks can send. The full contract, for people who write receivers,
// is docs/WEBHOOKS.md: change the two together, and raise the version when an
// existing field changes meaning or goes away.

export const WEBHOOK_PAYLOAD_VERSION = 1;

/** The event of a test delivery. */
export const WEBHOOK_PING = "ping";

/**
 * Events a webhook can ask for. Sending an event again is left out: a webhook
 * that listened for it would hear about its own deliveries.
 */
export const WEBHOOK_EVENTS: readonly ActivityAction[] = ACTIVITY_ACTIONS.filter((a) => a !== "sent_webhook");

/**
 * "Every event" means what happens to the work. Sign-ins and administration
 * say who has access and when they were here, and a tool can write in the
 * activity log all day, so a webhook gets those only when it names them.
 */
export function inEveryEvent(action: ActivityAction): boolean {
  const { group } = ACTIVITY[action];
  return group !== "auth" && group !== "admin" && !QUIET_ACTIONS.includes(action);
}

/** The only details of an event that leave: states and numbers, never text people wrote. */
export const WEBHOOK_DETAILS: Partial<Record<ActivityAction, readonly string[]>> = {
  changed_engagement_status: ["from", "to"],
  changed_severity: ["from", "to"],
  changed_remediation: ["from", "to"],
  delivered_report: ["version"],
  announced_clean_up: ["due"],
};

export interface WebhookPayload {
  version: typeof WEBHOOK_PAYLOAD_VERSION;
  /** The delivery. The same on every attempt, so receivers can skip repeats. */
  id: string;
  event: string;
  /** When it happened (ISO 8601, UTC). */
  time: string;
  organisation: string;
  /** Who did it; null for something Flawtrail did by itself. */
  actor: { id: string; name: string; kind: string } | null;
  /** What it happened to. */
  subject: { type: string; id: string | null };
  engagement: { id: string; code: string; title: string; url: string | null } | null;
  /** Without its title: "SQL injection in /login" is itself an unfixed vulnerability. */
  finding: { id: string; ref: string | null; url: string | null } | null;
  system: { id: string; key: string; name: string; url: string | null } | null;
  details: Record<string, string | number>;
}
