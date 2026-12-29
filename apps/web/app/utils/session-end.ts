// When to say that somebody will be signed out. The server is asked each time, since they may
// have done something in another tab.

/** How long a session still lasts, in milliseconds: when nothing is done, and at most. */
export interface SessionLeft {
  idle: number;
  all: number;
}

const MINUTE = 60_000;
const WARN_IDLE = 2 * MINUTE;
const WARN_END = 5 * MINUTE;
/** While it is said: what is done in another tab takes it away again. */
const LOOK_AGAIN = 10_000;

/** `says`: that nothing has happened for a while, or that it ends whatever they do. `again`: when to ask next. */
export function sessionNotice({ idle, all }: SessionLeft): { says: "idle" | "end" | null; left: number; again: number } {
  if (idle <= WARN_IDLE && idle < all) return { says: "idle", left: idle, again: Math.min(LOOK_AGAIN, idle) };
  if (all <= WARN_END) return { says: "end", left: all, again: Math.min(LOOK_AGAIN, all) };
  return { says: null, left: Math.min(idle, all), again: Math.min(idle - WARN_IDLE, all - WARN_END) };
}

/** As a clock says it: 1:05. */
export function minutesAndSeconds(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
