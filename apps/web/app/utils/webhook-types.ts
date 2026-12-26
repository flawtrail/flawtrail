import type { ActivityAction } from "@flawtrail/core";

export interface WebhookItem {
  id: string;
  name: string;
  url: string;
  host: string;
  /** "all" is every event about the work; see inEveryEvent in core. */
  events: "all" | ActivityAction[];
  enabled: boolean;
  createdAt: string;
  last: { event: string; status: DeliveryItem["status"]; responseStatus: number | null; error: string | null; createdAt: string } | null;
}

export interface DeliveryItem {
  id: string;
  event: string;
  status: "queued" | "delivered" | "failed";
  attempts: number;
  responseStatus: number | null;
  error: string | null;
  durationMs: number | null;
  payload: unknown;
  createdAt: string;
  finishedAt: string | null;
}

/** "changed_severity" → "Changed severity": close to what the receiver sees. */
export function eventName(event: string): string {
  if (event === "ping") return "Test event";
  const words = event.replaceAll("_", " ").replace(/\b(ai|pdf|csv)\b/g, (w) => w.toUpperCase());
  return words[0]!.toUpperCase() + words.slice(1);
}

/** How a delivery stands. A failed attempt with more to come is a warning, not a failure. */
export function deliveryState(d: Pick<DeliveryItem, "status" | "error">): { label: string; tone: "success" | "danger" | "warning" | "neutral" } {
  if (d.status === "delivered") return { label: "Delivered", tone: "success" };
  if (d.status === "failed") return { label: "Failed", tone: "danger" };
  return d.error ? { label: "Will try again", tone: "warning" } : { label: "Waiting", tone: "neutral" };
}
