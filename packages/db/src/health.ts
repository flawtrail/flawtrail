import { STATUS_DAYS, type ServiceKey } from "@flawtrail/core";
import { set } from "@flawtrail/telemetry";
import type { PrismaClient } from "./generated/client";

// Readings for the status page, taken by the web app and the worker.

/** What a check found wrong, in words that are safe to keep and show. */
export class CheckError extends Error {}

/** Run one check and store the reading. Never throws: a failed check is a reading too. */
export async function recordCheck(prisma: PrismaClient, service: ServiceKey, check: () => Promise<unknown>): Promise<void> {
  const t0 = performance.now();
  let error: string | null = null;
  try {
    await check();
  } catch (e) {
    // Other errors can carry addresses or tokens.
    error = e instanceof CheckError ? e.message.slice(0, 200) : "It didn't answer.";
  }
  const ms = Math.round(performance.now() - t0);
  set("app.check.up", error ? 0 : 1, { "check.name": service });
  await prisma.serviceCheck.create({ data: { service, ok: !error, ms, error } }).catch(() => undefined);
}

/** An HTTP address that should answer with a success status within a few seconds. */
export async function checkHttp(url: string | URL): Promise<void> {
  const r = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
  await r.body?.cancel();
  if (!r.ok) throw new CheckError(`It answered with status ${r.status}.`);
}

export async function pruneChecks(prisma: PrismaClient): Promise<void> {
  await prisma.serviceCheck.deleteMany({ where: { at: { lt: new Date(Date.now() - STATUS_DAYS * 86_400_000) } } });
}
