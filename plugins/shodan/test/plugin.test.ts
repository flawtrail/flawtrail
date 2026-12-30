import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeRequest, type FakeResponse } from "@flawtrail/plugin-kit/testing";
import { overview, setUp, start, told } from "../../shared/test/provider.ts";
import { banners, host } from "./fixtures.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

const shodan = (r: FakeRequest): FakeResponse => ({ body: host(new URL(r.url).pathname.split("/").at(-1)!) });
const plugin = (many = 2, fetch = shodan) => testPlugin(folder, setUp(many, fetch));

// How a sync goes is tested with Censys. This is what is Shodan's own.

it("leaves the key to Flawtrail, which puts it in the address", async () => {
  const p = await plugin(1);
  expect(await p.action("lookUp", { assetId: "aster-1" })).toEqual({ message: "Updated 203.0.113.1 with what Shodan has." });
  expect(p.seen.requests).toEqual([{ url: "https://api.shodan.io/shodan/host/203.0.113.1", method: "GET", headers: { accept: "application/json" }, body: null, secrets: ["apiKey"] }]);
});

it.each([
  [401, "Invalid API key", /doesn't accept the API key.*Shodan says: Invalid API key/],
  [402, "Payment required", /nothing left to pay for lookups/],
  [403, "Requires membership or higher", /plan or its role may not include it.*Requires membership/],
  [429, "Request rate limit reached (1/ second)", /too many requests/],
])("says what status %i means", async (status, error, words) => {
  const p = await plugin(1, () => ({ status, body: { error } }));
  await expect(p.action("lookUp", { assetId: "aster-1" })).rejects.toThrow(words);
});

it("asks once more when it was too fast, and knows an address that Shodan hasn't got", async () => {
  let first = true;
  const p = await plugin(1, (r) => (first ? ((first = false), { status: 429, body: { error: "Request rate limit reached" } }) : shodan(r)));
  await p.action("lookUp", { assetId: "aster-1" });
  expect(told(p)).toEqual([["aster", "203.0.113.1"]]);
  const none = await plugin(1, () => ({ status: 404, body: { error: "No information available for that IP." } }));
  expect(await none.action("lookUp", { assetId: "aster-1" })).toEqual({ message: "Shodan has nothing about 203.0.113.1." });
});

it("asks one address a second, and speaks of no credits", async () => {
  const p = await plugin(3);
  expect((await overview(p)).next).toBe("A sync now looks up 3 addresses.");
  await start(p);
  await p.schedule("sync");
  expect(p.seen.requests).toHaveLength(3);
  expect(p.seen.slept).toBeGreaterThanOrEqual(2200);
});

describe("a download from Shodan", () => {
  it("gives assets, and no findings", async () => {
    const p = await plugin(0);
    const r = await p.import("export", "shodan.json", banners("203.0.113.1").map((b) => JSON.stringify(b)).join("\n"));
    expect(r.issues).toEqual([]);
    expect(r.assets!.map((a) => [a.value, a.services!.length])).toEqual([["203.0.113.1", 4]]);
  });
  it("says what to bring when there is nothing in it", async () => {
    const p = await plugin(0);
    await expect(p.import("export", "x.json", "{}")).rejects.toThrow(/nothing from Shodan in this file/);
  });
});
