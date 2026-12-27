import { z } from "zod";
import { hasPermission, type Permission } from "./permissions";

// The home page: widgets in two columns, a wide one and a narrow one beside
// it. Everybody starts with the standard view of their kind of work, and can
// make their own. What somebody may add is decided here from what they may do;
// what a widget then shows is read within their reach, like every other page
// (apps/web/server/utils/dashboard.ts).

/** Who looks, as far as it decides what there is for them. */
export interface DashboardReader {
  permissions: readonly string[];
  /** They work at a customer. */
  outside: boolean;
  /** Something is theirs to fix: a system they own, or a finding they were given. */
  fixes: boolean;
  /** The organisation keeps track of when people are away. */
  away: boolean;
  /** What plugins have for the home page, and for them. */
  plugins: readonly { id: PluginWidgetId; column: Column; /** Also there until somebody arranges their own page. */ standard: boolean }[];
  /** A demo: several visitors are the same person. */
  demo: boolean;
}

const may = (r: DashboardReader, ...any: Permission[]) => any.some((p) => hasPermission(r.permissions, p));
/** People who test, check, retest or sort what comes in. */
const team = (r: DashboardReader) => !r.outside && may(r, "findings.write", "findings.review", "retests.perform", "inbox.triage");
const fixer = (r: DashboardReader) => may(r, "remediation.manage");
const numbers = (r: DashboardReader) => may(r, "insights.view");

export const WIDGET_GROUPS = { work: "Your work", findings: "Findings", planning: "Planning", more: "More", plugins: "From plugins" } as const;

export interface Widget {
  group: keyof typeof WIDGET_GROUPS;
  label: string;
  about: string;
  icon: string;
  /** Where it goes when it is added. */
  column: Column;
  /** Only there while it has something to show. */
  quiet?: boolean;
  for: (r: DashboardReader) => boolean;
}

const all = {
  queue: { group: "work", label: "Waiting for you", about: "Findings to check or change, retests, triage and the inbox.", icon: "list-checks", column: "main", for: team },
  agents: { group: "work", label: "Reported by agents", about: "What AI agents and scanners sent in, waiting for a person.", icon: "bot", column: "main", for: (r) => !r.outside && may(r, "findings.write", "inbox.triage") },
  inbox: { group: "work", label: "Shared inbox", about: "Reports that have no engagement yet.", icon: "inbox", column: "main", for: (r) => !r.outside && may(r, "inbox.triage") },
  retests: { group: "work", label: "Retests waiting", about: "Fixes to try again, the longest wait first.", icon: "repeat", column: "main", for: (r) => !r.outside && may(r, "retests.perform") },
  asked: { group: "work", label: "Tests you asked for", about: "Where they stand, questions back, and the days once they are planned.", icon: "clipboard", column: "main", quiet: true, for: (r) => may(r, "remediation.manage", "engagements.manage") },
  numbers: { group: "work", label: "Your findings in numbers", about: "Open, overdue, due soon, and accepted for a while.", icon: "hash", column: "main", for: fixer },
  deadlines: { group: "work", label: "Your findings by deadline", about: "What is yours to fix, the next deadline first.", icon: "alarm-clock", column: "main", for: fixer },
  released: { group: "work", label: "Released to you", about: "Findings you got in the last 14 days.", icon: "send", column: "main", quiet: true, for: fixer },
  expiring: { group: "work", label: "Risk acceptances ending", about: "Yours that end within 30 days.", icon: "hourglass", column: "main", quiet: true, for: fixer },
  systems: { group: "work", label: "Your systems", about: "What is open on each system you own.", icon: "server", column: "side", quiet: true, for: fixer },

  posture: { group: "findings", label: "Open findings", about: "By severity, and how many are overdue.", icon: "chart-pie", column: "side", for: numbers },
  due: { group: "findings", label: "Overdue and due soon", about: "Past the deadline, or due within 14 days, on every system you see.", icon: "calendar-clock", column: "main", for: numbers },
  months: { group: "findings", label: "Findings per month", about: "Released in the last 12 months, by severity.", icon: "chart-column", column: "main", for: numbers },
  fixes: { group: "findings", label: "Time to fix", about: "How long fixes take, beside the deadline of each severity.", icon: "timer", column: "main", for: numbers },
  worst: { group: "findings", label: "Systems with the most open findings", about: "The eight with the most, and how serious they are.", icon: "chart-bar", column: "main", for: numbers },
  risks: { group: "findings", label: "Accepted risks", about: "How many there are, and which end within 90 days.", icon: "shield-check", column: "main", for: numbers },

  engagements: { group: "planning", label: "Your engagements", about: "The open ones you're on, or all of them when you're on none.", icon: "layers", column: "main", for: team },
  weeks: { group: "planning", label: "Coming weeks", about: "Which engagements run in the next six weeks.", icon: "calendar-days", column: "main", for: (r) => !r.outside && (team(r) || may(r, "engagements.view_all")) },
  workload: { group: "planning", label: "Team workload", about: "How much of the next four weeks each tester is booked.", icon: "users", column: "side", for: (r) => !r.outside && may(r, "engagements.manage") },
  away: { group: "planning", label: "Who is away", about: "Holidays, conferences and training in the next 30 days.", icon: "sun", column: "side", for: (r) => r.away && !r.outside && may(r, "engagements.view_all", "engagements.manage") },
  reports: { group: "planning", label: "Latest reports", about: "The reports delivered last.", icon: "file-check-2", column: "side", for: () => true },

  activity: { group: "more", label: "Latest activity", about: "What others did where you work.", icon: "activity", column: "side", for: () => true },
  note: { group: "more", label: "Note", about: "A place to write. Only you can read it.", icon: "notebook-pen", column: "side", for: (r) => !r.demo },
} satisfies Record<string, Widget>;

/** Flawtrail's own widgets. */
export type OwnWidgetId = keyof typeof all;
/** A widget of a plugin. What it is called and what it shows comes from the plugin. */
export type PluginWidgetId = `plugin:${string}/${string}`;
export type WidgetId = OwnWidgetId | PluginWidgetId;
export const WIDGETS: Record<OwnWidgetId, Widget> = all;
export const WIDGET_IDS = Object.keys(WIDGETS) as OwnWidgetId[];
export const pluginWidget = (plugin: string, widget: string): PluginWidgetId => `plugin:${plugin}/${widget}`;
export const isPluginWidget = (id: WidgetId): id is PluginWidgetId => id.startsWith("plugin:");
export const isOwnWidget = (id: WidgetId): id is OwnWidgetId => !isPluginWidget(id);
export const NOTE_MAX = 4000;

export type Column = "main" | "side";
export interface PlacedWidget {
  id: WidgetId;
  /** Half as wide as the wide column. */
  half?: true;
}
export type DashboardLayout = Record<Column, PlacedWidget[]>;

/** The widgets this person may have, in the order of the gallery. */
export const widgetsFor = (r: DashboardReader): WidgetId[] => [...WIDGET_IDS.filter((id) => WIDGETS[id].for(r)), ...r.plugins.map((p) => p.id)];

export const widgetsIn = (layout: DashboardLayout): WidgetId[] => [...layout.main, ...layout.side].map((w) => w.id);

/** What somebody sees until they make their own. */
export function standardLayout(r: DashboardReader): DashboardLayout {
  const fixes = r.fixes || !may(r, "findings.write");
  // What others wait for comes first. One's own fixes have a deadline that says when.
  const main: OwnWidgetId[] = ["queue", ...(fixes ? (["asked", "numbers", "deadlines", "released", "expiring"] as const) : []), ...(r.demo ? (["agents"] as const) : []), "engagements"];
  const side: OwnWidgetId[] = ["posture", ...(fixes ? (["systems"] as const) : []), "activity"];
  const placed = (ids: OwnWidgetId[], column: Column): PlacedWidget[] => [...ids.filter((id) => WIDGETS[id].for(r)), ...r.plugins.filter((p) => p.standard && p.column === column).map((p) => p.id)].map((id) => ({ id }));
  const layout = { main: placed(main, "main"), side: placed(side, "side") };
  if (layout.main.length) return layout;
  // Whoever only reads has nothing for the wide column: two of the same width then.
  return { main: layout.side.map((w) => (numbers(r) ? { ...w, half: true } : w)), side: [] };
}

// ---------------------------------------------------------------------------
// One's own

// Wider than what there is, so that a widget of a later version, or one that
// is gone, is left out and not an error.
const column = z.array(z.object({ id: z.string().max(100), half: z.boolean().optional() })).max(50);
export const layoutSchema = z.object({ main: column, side: column });

/**
 * A layout as it was kept or sent, with only what this person may have, each
 * of them once. Null when nothing is left: then the standard view is theirs.
 */
export function readLayout(raw: unknown, allowed: readonly WidgetId[]): DashboardLayout | null {
  const { success, data } = layoutSchema.safeParse(raw);
  if (!success) return null;
  const left = new Set<string>(allowed);
  const pick = (placed: (typeof data)["main"], wide: boolean) =>
    placed.flatMap(({ id, half }): PlacedWidget[] => (left.delete(id) ? [{ id: id as WidgetId, ...(wide && half && { half: true }) }] : []));
  const layout = { main: pick(data.main, true), side: pick(data.side, false) };
  return widgetsIn(layout).length ? layout : null;
}

export const sameLayout = (a: DashboardLayout, b: DashboardLayout): boolean => JSON.stringify([a.main, a.side]) === JSON.stringify([b.main, b.side]);

/** Where a demo keeps it: with the visitor, because the person is everybody's. */
export const layoutCookie = (userId: string): string => `sk-dashboard-${userId}`;
