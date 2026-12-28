import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { closeSandboxes, testPlugin, type TestOptions } from "@flawtrail/plugin-kit/testing";
import type { Programme, Scope } from "../src/platform.ts";
import { targetsOf } from "../src/scope.ts";
import type { Overview } from "../src/server.ts";
import { BRINEFOX, bugcrowd, hackerone } from "./platforms.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);
afterEach(() => void vi.useRealTimers());

const AISHA = { id: "u1", name: "Aisha R.", agent: false, canPlan: true };
const KELPIE: Programme = { platform: "hackerone", id: "kelpie-pay", name: "Kelpie Pay", href: "https://hackerone.com/kelpie-pay" };
const BRINE: Programme = { platform: "bugcrowd", id: BRINEFOX, name: "Brinefox", href: "https://bugcrowd.com/engagements/brinefox-mbb" };

async function set(o: TestOptions = {}, programmes: Record<string, Programme> = { k: KELPIE, b: BRINE }) {
  const one = hackerone();
  const crowd = bugcrowd();
  const p = await testPlugin(folder, {
    secrets: { hackeroneToken: "h", bugcrowdToken: "i:s" },
    fetch: (r) => (r.url.startsWith("https://api.hackerone.com") ? one.fetch(r) : crowd.fetch(r)),
    engagements: [{ id: "k", code: "PT-27-001", title: "Kelpie Pay", type: "bug_bounty", canManage: true }, { id: "b", code: "PT-27-002", title: "Brinefox", type: "bug_bounty", canManage: true }, { id: "n", code: "PT-27-003", title: "Fernlight", type: "bug_bounty", canManage: true }],
    person: AISHA,
    ...o,
    settings: { hackeroneUser: "aisha", ...o.settings },
  });
  const kept = <T>(key: string, engagement: string) => (p.seen.storage.get(`|${engagement}|${key}`)?.value ?? null) as T | null;
  for (const [engagement, value] of Object.entries(programmes)) p.seen.storage.set(`|${engagement}|programme`, { key: "programme", value, finding: null, engagement, until: Infinity });
  const scopeOf = (id: string) => p.scopeOf(id).map((t) => `${t.inScope ? "in" : "out"} ${t.value}`);
  const overview = () => p.call("overview") as Promise<Overview>;
  const asked = (what: RegExp) => p.seen.requests.filter((r) => what.test(r.url)).length;
  /** The next look at the scope is an hour later. */
  const later = async () => {
    for (const s of p.seen.storage.values()) if (s.key === "scoped") (s.value as { at: string }).at = new Date(Date.now() - 3_600_000).toISOString();
    await p.schedule("fetch");
  };
  return { p, one, crowd, kept, scopeOf, overview, asked, later };
}

describe("the scope of a programme", () => {
  it("comes into its engagement with the first fetch, from both platforms", async () => {
    const { p, overview, scopeOf } = await set();
    await p.schedule("fetch");
    expect(p.scopeOf("k")).toEqual([
      { kind: "host", value: "blog.kelpie-news.example", notes: "No bounty. Run by somebody else.", inScope: false },
      { kind: "domain", value: "*.kelpie.example", notes: "Our shops.", inScope: true },
    ]);
    expect(p.scopeOf("b")).toEqual([
      { kind: "host", value: "status.brinefox.example", notes: "Not ours.", inScope: false },
      { kind: "url", value: "https://app.brinefox.example", notes: "P1 $4,000 to $7,000. The app.", inScope: true },
    ]);
    // It isn't news the first time, and nobody else gets one.
    expect((await overview()).items).toEqual([]);
    expect(scopeOf("n")).toEqual([]);
  });

  it("is asked for once an hour, and says nothing when nothing changed", async () => {
    const { p, asked, later, overview } = await set();
    for (let i = 0; i < 3; i++) await p.schedule("fetch");
    expect([asked(/structured_scopes/), asked(/\/scope$/)]).toEqual([1, 1]);
    await later();
    expect([asked(/structured_scopes/), asked(/\/scope$/)]).toEqual([2, 2]);
    expect((await overview()).items).toEqual([]);
    // Two engagements for one programme take one look.
    const two = await set({}, { k: KELPIE, n: KELPIE });
    await two.p.schedule("fetch");
    expect(two.asked(/structured_scopes/)).toBe(1);
    expect(two.scopeOf("n")).toEqual(two.scopeOf("k"));
  });

  it("follows when the programme changes it, and the hunter hears about it until they have seen it", async () => {
    const { p, one, scopeOf, later, overview } = await set();
    one.scopes.push({ asset_type: "URL", asset_identifier: "https://pay.kelpie-news.example", eligible_for_bounty: true, eligible_for_submission: true });
    await p.schedule("fetch");
    one.scopes[0]!.eligible_for_submission = false;
    one.scopes.splice(2, 1, { asset_type: "URL", asset_identifier: "https://new.kelpie-news.example", eligible_for_bounty: true, eligible_for_submission: true });
    await later();
    expect(scopeOf("k").sort()).toEqual(["in https://new.kelpie-news.example", "out *.kelpie.example", "out blog.kelpie-news.example"]);
    const [item] = (await overview()).items;
    expect(item).toMatchObject({ id: "scope:k", kind: "stop", title: "Kelpie Pay took targets out of scope", text: "Out of scope now: *.kelpie.example. Not in the scope any more: https://pay.kelpie-news.example. New in scope: https://new.kelpie-news.example. Don’t test what is out any more.", opens: { page: "/engagements/k/scope" }, putAway: "Got it" });
    expect(await p.widget("turn")).toMatchObject({ blocks: [{ items: [{ text: "Kelpie Pay took targets out of scope", href: "/engagements/k/scope" }] }] });
    expect((await p.panel("programme", { engagementId: "k" }))!.blocks[0]).toMatchObject({ type: "note", tone: "warning", text: expect.stringContaining("Out of scope now: *.kelpie.example") });

    // Another change before anybody looked comes on top of it.
    one.scopes[0]!.eligible_for_submission = true;
    await later();
    expect((await overview()).items[0]).toMatchObject({ kind: "stop", text: "Not in the scope any more: https://pay.kelpie-news.example. New in scope: *.kelpie.example, https://new.kelpie-news.example. Don’t test what is out any more." });

    await p.call("settle", { id: "scope:k" });
    expect((await overview()).items).toEqual([]);
    await p.call("settle", { id: "scope:k", done: false });
    expect((await overview()).items).toHaveLength(1);
    await p.call("settle", { id: "scope:k" });
    one.scopes.push({ asset_type: "CIDR", asset_identifier: "192.0.2.0/24", eligible_for_bounty: true, eligible_for_submission: true });
    await later();
    expect((await overview()).items).toMatchObject([{ kind: "scope", title: "Kelpie Pay has new targets in scope", text: "New in scope: 192.0.2.0/24." }]);
  });

  it("loses nothing when a platform doesn't answer, gives nothing or doesn't know the programme any more", async () => {
    const { p, one, crowd, scopeOf, later, overview, asked } = await set();
    await p.schedule("fetch");
    const [k, b] = [scopeOf("k"), scopeOf("b")];
    one.instead = (r) => (r.url.includes("structured_scopes") ? { status: 503, body: {} } : undefined);
    crowd.instead = (r) => (r.url.endsWith("/scope") ? { body: {} } : undefined);
    await expect(later()).rejects.toThrow("HackerOne answered with status 503.");
    expect([scopeOf("k"), scopeOf("b")]).toEqual([k, b]);
    expect((await overview()).items).toEqual([]);
    expect((await p.panel("programme", { engagementId: "b" }))!.blocks[0]).toMatchObject({ items: expect.arrayContaining([{ label: "Scope", value: "Not updated. Bugcrowd lists no targets for this programme.", tone: "warning", href: "/engagements/b/scope" }]) });
    // The one that failed is asked again with the next fetch, the other one in an hour.
    const before = asked(/\/scope$/);
    one.instead = () => undefined;
    await p.schedule("fetch");
    expect(asked(/\/scope$/)).toBe(before);

    // Somebody left a private programme. That isn't a mistake that an administrator can do something about.
    crowd.instead = (r) => (r.url.endsWith("/scope") ? { status: 404, body: {} } : undefined);
    one.scopes = [];
    await later();
    expect([scopeOf("k"), scopeOf("b")]).toEqual([k, b]);
    expect((await overview()).items).toEqual([]);
  });

  it("leaves what people wrote alone", async () => {
    const theirs = [{ kind: "url" as const, value: "https://app.brinefox.example/", notes: "With account 3", inScope: true }, { kind: "domain" as const, value: "*.kelpie.example", notes: "Not this week", inScope: false }];
    const { p, scopeOf } = await set({ engagements: [{ id: "k", type: "bug_bounty", scope: [theirs[1]!] }, { id: "b", type: "bug_bounty", scope: [theirs[0]!] }] });
    await p.schedule("fetch");
    expect(p.engagements.get("b")!.scope[0]).toEqual(theirs[0]);
    expect(scopeOf("b")).toEqual(["out status.brinefox.example"]);
    // Two sides of the same target: the page shows both.
    expect(p.engagements.get("k")!.scope).toMatchObject([theirs[1], { value: "blog.kelpie-news.example" }, { value: "*.kelpie.example", inScope: true }]);
  });

  it("stays when somebody turns it off, and is followed again later", async () => {
    const { p, one, scopeOf, overview, later } = await set();
    await p.schedule("fetch");
    await p.call("setWays", { engagement: "k", scope: false });
    expect(scopeOf("k")).toEqual([]);
    expect(p.seen.started).toEqual([]);
    expect((await overview()).programmes.map((x) => [x.name, x.scope])).toEqual([["Brinefox", true], ["Kelpie Pay", false]]);
    await p.schedule("fetch");
    expect(p.engagements.get("k")!.scope).toHaveLength(2);
    expect((await p.panel("programme", { engagementId: "k" }))!.blocks[0]).toMatchObject({ items: expect.arrayContaining([{ label: "Scope", value: "Not kept up to date", href: "/engagements/k/scope" }]) });
    one.scopes.push({ asset_type: "URL", asset_identifier: "https://new.kelpie-news.example", eligible_for_bounty: true, eligible_for_submission: true });
    await later();
    expect(p.engagements.get("k")!.scope).toHaveLength(2);

    await p.call("setWays", { engagement: "k", scope: true });
    await p.schedule("fetch");
    expect(scopeOf("k")).toEqual(["out blog.kelpie-news.example", "in *.kelpie.example", "in https://new.kelpie-news.example"]);
    expect((await overview()).items).toEqual([]);

    // The same when the engagement belongs to no programme any more, or to one on neither platform.
    await p.approve("connect_programme", { engagement: "b", platform: "None" });
    await p.approve("connect_programme", { engagement: "k", platform: "Somewhere else", programme: "Fernlight", address: "https://fernlight.example/security" });
    expect([scopeOf("b"), scopeOf("k")]).toEqual([[], []]);
    expect([p.engagements.get("b")!.scope.length, p.engagements.get("k")!.scope.length]).toEqual([2, 3]);
    expect([...p.seen.storage.values()].filter((s) => /^(scoped|rescoped|listed)/.test(s.key))).toEqual([]);
  });

  it("an agent can't stop it, or take a change off the list before a person has seen it", async () => {
    const { p, one, later } = await set({ person: { id: "a1", name: "Claude Code", agent: true } });
    await p.schedule("fetch");
    await expect(p.tool("connect_programme", { engagement: "k", platform: "HackerOne", programme: KELPIE.href, scope: false })).rejects.toThrow("Only a person can stop the scope");
    one.scopes[0]!.eligible_for_submission = false;
    await later();
    const { waiting } = (await p.tool("next")) as { waiting: { id: string; how: string }[] };
    expect(waiting[0]).toMatchObject({ id: "scope:k", how: expect.stringContaining("Don't test these any more.") });
    await expect(p.tool("done", { id: "scope:k" })).rejects.toThrow("Only a person can take this off the list");
  });

  it("of another programme takes the place of the one before, without news", async () => {
    const { p, crowd, scopeOf, overview } = await set();
    await p.schedule("fetch");
    crowd.scope.in_scope[0]!.value = "https://next.brinefox.example";
    await p.approve("connect_programme", { engagement: "k", platform: "Bugcrowd", programme: BRINE.href });
    await p.schedule("fetch");
    expect(scopeOf("k")).toEqual(["out status.brinefox.example", "in https://next.brinefox.example"]);
    expect((await overview()).items.filter((i) => i.engagement === "k")).toEqual([]);
  });

  it("isn't asked for where nobody tests any more", async () => {
    const { p, asked, scopeOf } = await set({ engagements: [{ id: "k", type: "bug_bounty", status: "delivered" }, { id: "b", type: "bug_bounty", status: "closed" }] });
    await p.schedule("fetch");
    expect(asked(/scope/)).toBe(0);
    expect(scopeOf("k")).toEqual([]);
  });

  it("is there at once when somebody says which programme it is", async () => {
    const { p, one, scopeOf } = await set({}, {});
    const connect = (engagement: string, more = {}) => p.approve("connect_programme", { engagement, platform: "HackerOne", programme: KELPIE.href, ...more });
    expect(await connect("k")).toEqual({ message: "This engagement is for Kelpie Pay on HackerOne now. Its scope is on the Scope page." });
    expect(scopeOf("k")).toHaveLength(2);
    expect(await connect("k")).toEqual({ message: "Saved." });
    expect(await connect("n", { scope: false })).toEqual({ message: "This engagement is for Kelpie Pay on HackerOne now." });
    expect(scopeOf("n")).toEqual([]);
    one.instead = (r) => (r.url.includes("structured_scopes") ? { status: 503, body: {} } : undefined);
    expect(await connect("b")).toEqual({ message: "This engagement is for Kelpie Pay on HackerOne now. Its scope comes in within a minute." });
    one.instead = () => undefined;
    await p.schedule("fetch");
    expect(scopeOf("b")).toHaveLength(2);
  });

  it("is there at once when one press makes the engagement", async () => {
    const { p, one, scopeOf } = await set();
    one.add({ handle: "mossgate" });
    await p.schedule("fetch");
    const { engagement } = (await p.call("setUp", { key: "hackerone:mossgate" })) as { engagement: string };
    expect(scopeOf(engagement)).toHaveLength(2);
  });

  it("of many programmes comes in a few at a time, right after each other", async () => {
    const engagements = Array.from({ length: 8 }, (_, i) => ({ id: `e${i}`, title: `Shop ${i}`, type: "bug_bounty" }));
    // The stand-in knows three programmes. The others answer that they aren't there, which takes a look too.
    const { p, asked } = await set({ engagements }, Object.fromEntries(engagements.map((e, i) => [e.id, { ...KELPIE, id: `shop-${i}` }])));
    await p.schedule("fetch");
    expect(asked(/structured_scopes/)).toBe(6);
    expect(p.seen.started).toEqual(["fetch"]);
    await p.schedule("fetch");
    expect(asked(/structured_scopes/)).toBe(8);
    expect(p.seen.started).toEqual(["fetch"]);
  });
});

describe("their assets", () => {
  const asset = (kind: string, name: string, more: { note?: string; pays?: string } = {}) => ({ id: "1", kind, name, note: "", pays: "", ...more });
  const scope = (o: Partial<Scope>): Scope => ({ inside: [], outside: [], more: false, ...o });
  const one = (kind: string, name: string, more = {}) => targetsOf(scope({ inside: [asset(kind, name, more)] }), KELPIE)[0]!;

  it.each([
    ["url", "https://shop.kelpie.example/pay", "url", ""],
    ["url", "shop.kelpie.example", "host", ""],
    ["url", "*.kelpie.example", "domain", ""],
    ["wildcard", "*.kelpie.example", "domain", ""],
    ["cidr", "192.0.2.0/24", "ip_range", ""],
    ["ip address", "192.0.2.7", "host", ""],
    ["apple store app id", "example.kelpie.pay", "mobile_app", "In the App Store."],
    ["google play app id", "example.kelpie.pay", "mobile_app", "On Google Play."],
    ["other apk", "kelpie-beta", "mobile_app", "Android app (APK)."],
    ["android", "Kelpie for Android", "mobile_app", "Android app."],
    ["source code", "https://github.com/kelpie-example/pay", "repository", ""],
    ["api", "https://api.kelpie.example", "api", ""],
    ["website", "https://kelpie.example", "url", ""],
    ["website", "Every shop you make yourself", "other", ""],
    ["hardware", "The card reader K2", "other", "Hardware."],
    ["iot", "The scale", "other", "IoT device."],
    ["other", "Anything else of ours", "other", ""],
    ["downloadable executables", "Kelpie for Windows", "other", "Downloadable executables."],
  ])("%s %s is a %s", (kind, name, ours, notes) => {
    expect(one(kind, name)).toEqual({ kind: ours, value: name, notes, inScope: true });
  });

  it("have what the programme says and pays in the notes, short", () => {
    expect(one("url", "a.kelpie.example", { pays: "No bounty", note: "Use only\n\nyour own shops" }).notes).toBe("No bounty. Use only your own shops.");
    const { notes } = one("url", "a.kelpie.example", { note: "word ".repeat(200) });
    expect(notes!.length).toBeLessThan(340);
    expect(notes).toMatch(/word… The rest is on HackerOne\.$/);
    // The same app twice is one, with what is said about both.
    const pays = "Severity up to high";
    expect(targetsOf(scope({ inside: [asset("google play app id", "example.kelpie.pay", { pays }), asset("apple store app id", "example.kelpie.pay", { pays })] }), KELPIE)).toEqual([{ kind: "mobile_app", value: "example.kelpie.pay", notes: "On Google Play. Severity up to high. In the App Store.", inScope: true }]);
  });

  it("that don't fit are said, and what is out of scope always fits", () => {
    const many = (n: number, at: string) => Array.from({ length: n }, (_, i) => asset("url", `${at}${i}.kelpie.example`));
    const all = targetsOf(scope({ inside: many(1_100, "a"), outside: many(20, "z") }), KELPIE);
    expect(all).toHaveLength(1_000);
    expect(all[0]).toEqual({ kind: "other", value: "121 more targets on HackerOne", notes: "The programme has more than fit here. Look at its page before you test something that isn’t listed: https://hackerone.com/kelpie-pay", inScope: true });
    expect(all.filter((t) => !t.inScope)).toHaveLength(20);
    expect(targetsOf(scope({ inside: many(3, "a"), more: true }), KELPIE)[0]).toMatchObject({ value: "More targets on HackerOne" });
    expect(targetsOf(scope({ inside: many(1_000, "a") }), KELPIE)).toHaveLength(1_000);
  });

  it("are read from every page, and a change among many is found", async () => {
    const { p, one, later, overview } = await set();
    for (let i = 0; i < 260; i++) one.scopes.push({ asset_type: "URL", asset_identifier: `shop${i}.kelpie-news.example`, eligible_for_bounty: true, eligible_for_submission: true });
    await p.schedule("fetch");
    expect(p.scopeOf("k")).toHaveLength(262);
    one.scopes = one.scopes.filter((s) => s.asset_identifier !== "shop200.kelpie-news.example");
    await later();
    expect((await overview()).items[0]!.text).toContain("Not in the scope any more: shop200.kelpie-news.example.");
    one.scopes.length = 100;
    await later();
    expect([...p.seen.storage.values()].filter((s) => s.key.startsWith("listed:") && s.engagement === "k")).toHaveLength(3);
    expect((await overview()).items[0]!.text).toMatch(/^Not in the scope any more: [^ ]+, [^ ]+, [^ ]+ and 47 more\. \d+ more changed\./);
  });
});
