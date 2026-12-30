import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeRequest, type FakeResponse, type TestOptions } from "@flawtrail/plugin-kit/testing";
import { later, overview, setUp, start } from "../../shared/test/provider.ts";
import type { Answer } from "../src/answer.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

// In the shapes that ipapi.is answers with, with a key and without. The provider is invented.
const full = (ip: string): Answer =>
  ({
    ip, rir: "RIPE", is_bogon: false, is_mobile: false, is_satellite: false, is_datacenter: true, is_tor: false, is_proxy: false, is_vpn: true, is_abuser: false,
    datacenter: { datacenter: "Harbour Cloud", region: "no-east-1", city: "Oslo" }, company: { name: "Harbour Hosting AS", type: "hosting", network: "203.0.113.0 - 203.0.113.255" }, asn: { asn: 64496, org: "Harbour Hosting AS", descr: "HARBOUR, NO", country: "no" },
    location: { country: "Norway", country_code: "NO", state: "Oslo County", city: "Oslo" },
  }) as Answer;
const short = (ip: string) => ({ ip, hostname: null, is_bogon: false, company: "Harbour Hosting AS", asn: "AS64496 Harbour Hosting AS", city: "Oslo", region: "Oslo County", country: "Norway", timezone: "Europe/Oslo" });

const ipOf = (r: FakeRequest) => new URL(r.url).searchParams.get("q")!;
const ipapi = (r: FakeRequest): FakeResponse => ({ body: r.secrets.length ? full(ipOf(r)) : short(ipOf(r)) });
const plugin = (many = 1, o: TestOptions = {}, fetch = ipapi) => testPlugin(folder, setUp(many, fetch, o));
const lookUp = async (o: TestOptions = {}, fetch = ipapi) => {
  const p = await plugin(1, o, fetch);
  return { p, answer: await p.action("lookUp", { assetId: "aster-1" }), asset: p.seen.inventory[0]?.assets[0] };
};

describe("who hosts an address", () => {
  it("is the provider, the network and the place, and never that the address is in use or can be reached", async () => {
    const { p, asset } = await lookUp();
    expect(p.seen.requests[0]).toMatchObject({ url: "https://api.ipapi.is/?q=203.0.113.1", secrets: ["apiKey"] });
    expect(asset).toEqual({ type: "ip", value: "203.0.113.1", seen: false, observedAt: expect.any(String) as string, hosting: { provider: "Harbour Cloud", region: "no-east-1", asn: 64496, asnName: "Harbour Hosting AS", country: "NO" } });
  });

  it("fills in more when an administrator gave it a field", async () => {
    const { asset } = await lookUp({ inventory: { fields: ["organisation", "vpn", "tor", "city", "something_else"] } });
    expect(asset!.fields).toEqual({ organisation: "Harbour Hosting AS", vpn: true, tor: false, city: "Oslo" });
  });

  it("works without a key, in fewer words", async () => {
    const { p, asset } = await lookUp({ secrets: {} });
    expect(p.seen.requests[0]!.secrets).toEqual([]);
    expect(asset!.hosting).toEqual({ provider: "Harbour Hosting AS", region: "Oslo", asn: 64496, asnName: "Harbour Hosting AS" });
  });

  it("is nothing for an address that isn't on the internet", async () => {
    const { answer, asset } = await lookUp({}, () => ({ body: { ip: "203.0.113.1", is_bogon: true } }));
    expect(answer).toEqual({ message: "ipapi.is has nothing about 203.0.113.1." });
    expect(asset).toBeUndefined();
  });
});

it("allows few lookups a day without a key, whatever the setting says", async () => {
  const p = await plugin(40, { secrets: {}, settings: { perDay: 500 } });
  await start(p);
  await p.schedule("sync");
  expect(p.seen.requests).toHaveLength(25);
  later(p, 1);
  await p.schedule("sync");
  expect(p.seen.requests).toHaveLength(40);
  expect((await overview(p)).numbers[2]).toEqual({ label: "Lookups today", value: "15 of 25" });
});

it.each([
  ["with", 403, "ERR_FORBIDDEN_INVALID_API_KEY", /doesn't accept the API key/],
  ["with", 429, "ERR_QUOTA_EXCEEDED", /Today's lookups with this API key are used up/],
  ["without", 429, "ERR_FREE_TIER_EXHAUSTED", /A key is free: fill one in under Settings → Plugins → ipapi/],
  ["with", 401, "", /doesn't accept the API key/],
  ["with", 402, "", /nothing left to pay for lookups/],
])("says what went wrong %s a key: status %i %s", async (key, status, error_code, words) => {
  const p = await plugin(1, key === "with" ? {} : { secrets: {} }, () => ({ status, body: { error: "No.", error_code } }));
  await expect(p.action("lookUp", { assetId: "aster-1" })).rejects.toThrow(words);
});
