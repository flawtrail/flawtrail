import type { RateLimit } from "../server/utils/rate-limit";

// The rules of utils/rate-limit.ts without a database, for tests about something else.
// servers.test.ts compares the two.

const counters = new Map<string, { count: number; until: number; lockedUntil: number }>();

export async function throttleKey(key: string, o: RateLimit): Promise<() => Promise<void>> {
  const now = Date.now();
  const refuse = () => createError({ statusCode: 429, statusMessage: "Too many attempts. Wait a few minutes and try again." });
  const c = counters.get(key) ?? { count: 0, until: now + o.windowMs, lockedUntil: 0 };
  if (c.lockedUntil > now) throw refuse();
  if (now > c.until) Object.assign(c, { count: 0, until: now + o.windowMs });
  c.count++;
  counters.set(key, c);
  if (c.count > o.limit) {
    c.lockedUntil = now + o.lockMs;
    throw refuse();
  }
  const { until } = c;
  return async () => {
    if (c.until === until) c.count = Math.max(0, c.count - 1);
  };
}

export async function resetThrottle(key: string): Promise<void> {
  counters.delete(key);
}
