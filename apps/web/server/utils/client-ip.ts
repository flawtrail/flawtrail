import type { H3Event } from "h3";
import { isIP } from "node:net";
import { demoOn } from "@flawtrail/db";

/** How many reverse proxies stand in front, as TRUST_PROXY says: true for one, or a number. */
export function proxiesInFront(): number {
  const set = process.env.TRUST_PROXY?.trim();
  if (set === "true") return 1;
  const n = Number(set);
  return Number.isInteger(n) && n > 0 && n <= 10 ? n : 0;
}

/** An address from X-Forwarded-For, where some proxies write the port too. */
const withoutPort = (address: string) => /^\[(.+)\](?::\d+)?$/.exec(address)?.[1] ?? /^([\d.]+):\d+$/.exec(address)?.[1] ?? address;

let warned = false;

/**
 * Who asks. Each proxy adds the address it was called from at the end of
 * X-Forwarded-For. What stands before those of our own proxies comes from the
 * caller, who can write anything there.
 */
export function clientIp(event: H3Event): string | null {
  const proxies = proxiesInFront();
  const forwarded = getHeader(event, "x-forwarded-for");
  if (forwarded && !proxies && !warned && !import.meta.dev) {
    warned = true;
    console.warn("[proxy] Requests come through a reverse proxy, but TRUST_PROXY isn't set. Everyone then looks like one address, and a few wrong passwords can lock all of them out for a while. See docs/OPERATIONS.md.");
  }
  const named = proxies && forwarded ? forwarded.split(",").at(-proxies)?.trim() : undefined;
  const ip = named ? withoutPort(named) : (getRequestIP(event) ?? (import.meta.dev ? getHeader(event, "x-flawtrail-dev-peer") : undefined));
  if (!ip || !isIP(ip)) return null;
  return ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
}

/** The address to keep beside what somebody did. A demo doesn't keep who came by. */
export const keptIp = (event: H3Event): string | null => (demoOn() ? null : (clientIp(event)?.slice(0, 100) ?? null));

/** The address to count attempts by. With IPv6 everyone has a whole /64 to choose from, so that counts as one. */
export function countedAddress(ip: string | null): string {
  if (!ip || isIP(ip) !== 6) return ip ?? "?";
  const [start = "", end] = ip.split("%")[0]!.toLowerCase().split("::");
  const groups = start.split(":").filter(Boolean);
  if (end !== undefined) groups.push(...Array<string>(Math.max(0, 8 - groups.length - end.split(":").filter(Boolean).length)).fill("0"), ...end.split(":").filter(Boolean));
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
