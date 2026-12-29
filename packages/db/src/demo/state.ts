import type { Db } from "../client";

/** A demo, as DEMO=true says: anybody comes in without a password, and it starts over every half hour. */
export const demoOn = (env: Record<string, string | undefined> = process.env): boolean => env.DEMO?.trim() === "true";

/** How many minutes it lasts before it starts over (DEMO_RESET_EVERY). */
export function demoResetEvery(env: Record<string, string | undefined> = process.env): number {
  const minutes = Number(env.DEMO_RESET_EVERY?.trim() || 30);
  if (!Number.isInteger(minutes) || minutes < 10 || minutes > 1440) throw new Error("DEMO_RESET_EVERY isn't a number of minutes from 10 to 1440.");
  return minutes;
}

/** When it was due last and when it is next. With 30 minutes that is at every whole and half hour. */
export function demoResets(now = Date.now()): { last: Date; next: Date } {
  const every = demoResetEvery() * 60_000;
  const last = now - (now % every);
  return { last: new Date(last), next: new Date(last + every) };
}

/** `none`: this database was never made a demo, so nobody is let in and nothing is emptied, whatever DEMO says. */
export type DemoState = "ready" | "filling" | "none";

export async function demoState(db: Db): Promise<DemoState> {
  const row = await db.Demo.first({ id: "demo" });
  return !row ? "none" : row.filledAt ? "ready" : "filling";
}
