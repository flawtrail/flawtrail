import type { Db } from "../client";

/** A demo, as DEMO=true says: anybody comes in without a password, and it starts over every night. */
export const demoOn = (env: Record<string, string | undefined> = process.env): boolean => env.DEMO?.trim() === "true";

/** The minute of the day at which it starts over (DEMO_RESET_AT). */
export function demoResetAt(env: Record<string, string | undefined> = process.env): number {
  const [, hours, minutes] = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(env.DEMO_RESET_AT?.trim() || "03:00") ?? [];
  if (!hours) throw new Error("DEMO_RESET_AT isn't a time like 03:00.");
  return Number(hours) * 60 + Number(minutes);
}

/** `none`: this database was never made a demo, so nobody is let in and nothing is emptied, whatever DEMO says. */
export type DemoState = "ready" | "filling" | "none";

export async function demoState(db: Db): Promise<DemoState> {
  const row = await db.Demo.first({ id: "demo" });
  return !row ? "none" : row.filledAt ? "ready" : "filling";
}
