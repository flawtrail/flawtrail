import type { AgentChange } from "./finding-types";

// What agents, apps and API keys changed about something that a person decides about.

/** "Changed by Claude Code for Aisha Rahman 5 min ago" */
export const changedBy = (c: Pick<AgentChange, "by" | "via" | "at">): string =>
  $t(c.via ? "findings.changes.byApp" : "findings.changes.by", { app: c.via, who: c.by || $t("findings.changes.unknown"), when: timeAgo(c.at) });

/** The same for something that wasn't there before: "Added by …" */
export const addedBy = (c: Pick<AgentChange, "by" | "via" | "at">): string =>
  $t(c.via ? "findings.changes.addedByApp" : "findings.changes.added", { app: c.via, who: c.by || $t("findings.changes.unknown"), when: timeAgo(c.at) });

/** The server refuses a decision about a text that was changed after it was opened. This is the version to compare with then, and null for any other error. */
export function unreadSince(error: unknown): number | null {
  const e = error as { statusCode?: number; data?: { data?: { code?: string; since?: number } } };
  return e.statusCode === 409 && e.data?.data?.code === "changed" ? (e.data.data.since ?? 0) : null;
}
