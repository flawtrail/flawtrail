import type { APIRequestContext, PlaywrightWorkerArgs } from "@playwright/test";
import { storageFor } from "./env";

// API access as one of the seeded people, for setting up and cleaning up
// around what a test does in the browser.
export async function apiAs(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string, who: Parameters<typeof storageFor>[0]): Promise<APIRequestContext> {
  return playwright.request.newContext({ baseURL, storageState: storageFor(who), extraHTTPHeaders: { origin: baseURL } });
}

/** The seeded engagements by code (PT-26-011 …) → id. */
export async function engagementIds(api: APIRequestContext): Promise<Record<string, string>> {
  const res = await api.get("/api/engagements?status=all");
  if (!res.ok()) throw new Error(`Listing engagements failed (${res.status()})`);
  const { items } = (await res.json()) as { items: { id: string; code: string }[] };
  return Object.fromEntries(items.map((e) => [e.code, e.id]));
}
