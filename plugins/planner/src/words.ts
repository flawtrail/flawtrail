import { type Day, spanText } from "./days.ts";
import type { Engagement } from "./engagements.ts";
import type { Clash, Missed, Reason } from "./people.ts";

// What things are called. Flawtrail hands plugins its own short names, and a
// later version may have more of them.

const STATUS: Record<string, string> = { planned: "Planned", active: "Testing", reporting: "Reporting", delivered: "Delivered", closed: "Closed" };
const ROLE: Record<string, string> = { lead: "Lead", tester: "Tester", reviewer: "QA reviewer", agent: "AI agent", observer: "Observer" };
const TYPE: Record<string, string> = {
  web_app: "Web application", api: "API", mobile_app: "Mobile app", external_network: "External infrastructure", internal_network: "Internal network",
  cloud: "Cloud configuration", ot: "Industrial control systems", code_review: "Source code review", red_team: "Red team", retest: "Retest",
};
const AWAY: Record<string, string> = { holiday: "on holiday", conference: "at a conference", training: "in training" };
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plain = (name: string) => capital(name).replaceAll("_", " ");

export const statusText = (e: Engagement): string => STATUS[e.status] ?? plain(e.status);
export const roleText = (role: string): string => ROLE[role] ?? plain(role);
export const typeText = (e: Engagement): string => TYPE[e.type] ?? plain(e.type);

export const nameOf = (e: Engagement): string => `${e.code} ${e.title}`;

/** "A", "A and B", "A, B and C". */
export const listText = (all: string[]): string => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);

/** "Ingrid Solheim (lead), Jonas Berg": who tests is what people look for, so testers need no word. */
export const teamText = (e: Engagement): string => e.team.map((m) => (m.role === "tester" ? m.name : `${m.name} (${roleText(m.role).replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase())})`)).join(", ") || "Nobody yet";

/** "Booked twice 12–16 January: PT-26-014 and PT-26-017" */
export const clashText = (c: Clash, now: Day): string =>
  `Booked ${c.most === 2 ? "twice" : `up to ${c.most} times`} ${spanText(c, now)}: ${listText(c.spans.map((b) => b.engagement.code))}`;

/** On its bar: "Holiday", "DEF CON". */
export const awayTitle = (r: Reason): string => r.name || plain(r.kind);
/** After somebody's name: "is on holiday", "is at DEF CON". */
export const awayText = (r: Reason): string => (r.name ? `at ${r.name}` : (AWAY[r.kind] ?? "away"));
/** "On holiday 12–16 January, during PT-26-014" */
export const missedText = (m: Missed, now: Day): string => `${capital(awayText(m))} ${spanText(m, now)}, during ${listText(m.bookings.map((b) => b.engagement.code))}`;
