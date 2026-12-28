import { fileURLToPath } from "node:url";
import { makeKeys } from "@flawtrail/plugin-kit/keys";
import { closeSandboxes, testPlugin, type TestOptions } from "@flawtrail/plugin-kit/testing";
import { afterAll } from "vitest";
import type { Overview, Shown } from "../src/reports.ts";
import { ADDRESS, site } from "./site.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

export const TRIAGE = { id: "u1", name: "Ada Berg", canTriage: true };
export const TESTER = { id: "u2", name: "Noah Lind" };
export const ADMIN = { id: "u3", name: "Ingrid Vik", canTriage: true, managesPlugins: true };

/** A company with a page, and Letterbox in its Flawtrail. */
export async function set(more: TestOptions = {}) {
  const keys = await makeKeys();
  const page = await site(keys);
  const options: TestOptions = { settings: { address: ADDRESS, ...more.settings }, keys: { keys }, person: TRIAGE, fetch: page.fetch, ...more, ...(more.settings && { settings: { address: ADDRESS, ...more.settings } }) };
  const p = await testPlugin(folder, options);
  return {
    p,
    page,
    /** Whoever looks from now on. */
    be: (person: TestOptions["person"]) => void (options.person = person),
    fetch: () => p.schedule("fetch"),
    overview: () => p.call("overview") as Promise<Overview>,
    read: (box: string) => p.call("read", { box }) as Promise<Shown>,
    /** What accepting does in Flawtrail. */
    accept: (id: string, finding: string) => Object.assign(p.seen.inbox.find((r) => r.id === id)!, { state: "accepted", finding }),
  };
}
