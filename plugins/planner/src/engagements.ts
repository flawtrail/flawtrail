import { type Span, toDay } from "./days.ts";

// An engagement as the screen needs it, and what counts as testing.

export interface Member {
  id: string;
  name: string;
  role: string;
}
export interface Engagement {
  id: string;
  code: string;
  title: string;
  type: string;
  status: string;
  /** Who it is for; null for the organisation's own. */
  customer: string | null;
  /** "2027-01-12", or null while nobody has set it. */
  start: string | null;
  end: string | null;
  team: Member[];
  /** Whoever is looking may change its team and dates. */
  canManage: boolean;
}

/** Their test windows are plans, so they can collide. */
export const OPEN = ["planned", "active", "reporting"];
/** The testing is over. They are there to remind people what somebody did. */
export const DONE = ["delivered", "closed"];

export const isOpen = (e: Engagement): boolean => OPEN.includes(e.status);
/** What is delivered is over, so there is nobody to assign any more. */
export const canAssign = (e: Engagement): boolean => e.canManage && isOpen(e);
/** Flawtrail lets leads and testers write findings. The other roles read, approve or run by themselves. */
export const tests = (m: Member): boolean => m.role === "lead" || m.role === "tester";

/** The test window; null when a day is missing or the last one is before the first. */
export function windowOf(e: Engagement): Span | null {
  const [from, to] = [toDay(e.start), toDay(e.end)];
  return from !== null && to !== null && from <= to ? { from, to } : null;
}
