import type { InventoryTarget } from "@flawtrail/plugin-kit";
import type { FakeRequest, FakeResponse, TestOptions, testPlugin } from "@flawtrail/plugin-kit/testing";
import type { Overview } from "../src/overview.ts";

// For the tests of the plugins that look addresses up. The addresses are for examples, and nobody has them.

export const ASTER = { id: "aster", name: "Aster AS" };
export const ORBIT = { id: "orbit", name: "Orbit AS" };
export const address = (n: number) => `203.0.113.${n}`;
export const target = (n: number, customer = ASTER.id): InventoryTarget => ({ id: `${customer}-${n}`, type: "ip", value: address(n), customer });
export const targets = (many: number, customer = ASTER.id) => Array.from({ length: many }, (_, i) => target(i + 1, customer));

export const DAY = 86_400_000;

export type Plugin = Awaited<ReturnType<typeof testPlugin>>;
/** Aster is approved, with this many addresses, and an administrator looks. */
export const setUp = (many: number, fetch: (r: FakeRequest) => FakeResponse, o: TestOptions = {}): TestOptions => ({
  secrets: { apiKey: "not-a-real-key" },
  person: { id: "ada", name: "Ada", managesPlugins: true },
  fetch,
  ...o,
  inventory: { customers: [ASTER], targets: targets(many), ...o.inventory },
});
export const overview = (p: Plugin) => p.call("overview") as Promise<Overview>;
export const start = (p: Plugin) => p.call("start");
/** The assets that it told of, with whose they are. */
export const told = (p: Plugin) => p.seen.inventory.flatMap((r) => r.assets.map((a) => [r.customer, a.value]));
/** As if everything had happened so many days earlier. */
export function later(p: Plugin, days: number): void {
  for (const [at, s] of [...p.seen.storage]) {
    if (s.key.startsWith("day:")) p.seen.storage.delete(at);
    if (s.key.startsWith("looked:")) s.value = Object.fromEntries(Object.entries(s.value as Record<string, number>).map(([id, when]) => [id, when - (days * DAY) / 1000]));
    if (s.key === "sync") s.value = Object.fromEntries(Object.entries(s.value as Record<string, unknown>).map(([k, v]) => [k, ["began", "ended", "rest"].includes(k) && typeof v === "number" ? v - days * DAY : v]));
  }
}
