import type { InventorySource } from "@flawtrail/plugin-kit";

// What the screen of a plugin that brings assets in shows (views/sync.ts). The plugin writes the words, and the screen only
// draws them.

export interface Overview {
  /** never: nobody started it yet. waiting: it goes on later, at `again`. */
  status: "never" | "running" | "waiting" | "done";
  /** Of the sync that is under way, or of the last one. */
  results: string;
  ended: string | null;
  again: string | null;
  problem: string;
  /** Why it can't do anything, or "". */
  blocked: string;
  often: string;
  notes: string[];
  numbers: { label: string; value: string }[];
  table: { columns: string[]; rows: string[][] };
  /** What starting it now does and costs. */
  next: string;
  /** What the buttons say. "": there is none. */
  start: string;
  stop: string;
}

export const num = (n: number) => String(n).replace(/\B(?=(?:\d{3})+$)/g, ",");
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** Not before then, or 0. After trouble nobody waits any longer once somebody asked beside the source to try again. */
export const resting = (source: InventorySource, now: { rest?: number; problem?: string }) => (now.rest && now.rest > Date.now() && (!now.problem || source.problem) ? now.rest : 0);

/** What the source is set to, in words. */
export function howItRuns(source: InventorySource, on: boolean): Pick<Overview, "blocked" | "often"> {
  const every = source.everyMinutes;
  const [n, unit] = every % 1440 === 0 ? [every / 1440, "day"] : every % 60 === 0 ? [every / 60, "hour"] : [every, "minute"];
  const often = n === 1 ? unit : plural(n, unit);
  return {
    blocked: source.state !== "active" ? "This source is paused in the asset inventory, so nothing is asked." : source.customers.length + source.hidden === 0 ? "No customer has been chosen for it yet, so there is nothing it may ask about." : "",
    often: !every ? "It only runs when somebody starts it." : on ? `It runs by itself every ${often}.` : `After the first sync it runs by itself every ${often}.`,
  };
}
