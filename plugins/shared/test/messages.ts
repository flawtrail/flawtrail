import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeResponse, type TestOptions } from "@flawtrail/plugin-kit/testing";

// What every plugin that posts in a channel has to get right. Each of them runs
// all of it (plugins/slack/test, plugins/teams/test) and adds how its own
// messages look.

export interface Platform {
  folder: string;
  /** "Slack" */
  name: string;
  webhook: string;
  /** Whom it may contact, as in the manifest. */
  host: string;
  /** The message as people read it, line by line and without links. */
  read(body: string): string[];
  /** Every address in it that can be followed. */
  links(body: string): string[];
}

/** When the harness says every event happened. */
const NOW = "2026-01-02T09:00:00.000Z";
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const date = (n: number) => day(n).slice(0, 10);

const system = { id: "s1", key: "PORTAL", name: "Customer portal" };
const finding = (n: number, more: object = {}) => ({ id: `f${n}`, ref: `PT-26-001-F${String(n).padStart(2, "0")}`, title: `SQL injection in search ${n}`, severity: "high" as const, system, ...more });
const engagement = { id: "e1", code: "PT-26-001", title: "Portal of Nordlys Energi", deliveredAt: NOW };

/** The fakes for one plugin, for the tests they share and for its own. */
export const fakes = ({ folder, webhook, read }: Platform) => {
  const plugin = (o: TestOptions = {}) => testPlugin(folder, { secrets: { webhook }, findings: [finding(1)], engagements: [engagement], fetch: () => ({ body: "ok" }), ...o });
  type Plugin = Awaited<ReturnType<typeof plugin>>;
  const bodies = (p: Plugin) => p.seen.requests.map((r) => r.body!);
  return { plugin, bodies, read: (p: Plugin) => bodies(p).map(read) };
};

/** A title and a system by somebody who wants to be a link, a mention or a line of their own. */
export const HOSTILE = { title: "<!channel> <https://evil.example|click> &amp; [here](https://evil.example) \u202e<at>all</at>\n*x*", system: { ...system, name: "<!here>|x" } };
/** More than fits, with the letters that take the most room. */
export const HUGE: TestOptions = {
  settings: { titles: true },
  findings: Array.from({ length: 450 }, (_, i) => finding(i, { title: "&<\u6f22".repeat(200), system: { ...system, name: "\u6f22&".repeat(200) }, dueAt: day((i % 2) * 6 - 3), ...(i % 3 === 0 && { status: "risk_accepted", riskUntil: day(1) }) })),
};

export function testMessages(platform: Platform) {
  const { name, webhook } = platform;
  const { plugin, bodies, read } = fakes(platform);
  afterAll(closeSandboxes);

  describe("one finding", () => {
    it("is posted with a link and without its title", async () => {
      const p = await plugin();
      await p.event("retest_failed", { findingId: "f1" });
      expect(p.seen.requests).toMatchObject([{ url: webhook, method: "POST", secrets: ["webhook"] }]);
      expect(read(p)).toEqual([["The retest failed, it is still open", "PT-26-001-F01 · High · Customer portal", "Open in Flawtrail"]]);
      expect(platform.links(bodies(p)[0]!)).toEqual(["https://flawtrail.test/findings/f1", "https://flawtrail.test/findings/f1"]);
      expect(bodies(p).join()).not.toContain("SQL injection");
    });

    it("has its title when an administrator wants that", async () => {
      const p = await plugin({ settings: { titles: true } });
      await p.event("requested_retest", { findingId: "f1" });
      expect(read(p)[0]).toContain("PT-26-001-F01 · High · Customer portal · SQL injection in search 1");
    });

    it.each([
      ["requested_retest", "retestAsked", "A retest is asked for"],
      ["retest_passed", "retestDone", "The retest passed"],
      ["retest_failed", "retestDone", "The retest failed"],
      ["accepted_risk", "risk", "until 2026-06-30"],
      ["risk_acceptance_expired", "risk", "A risk acceptance has ended"],
    ])("%s follows the setting %s", async (event, setting, words) => {
      const findings = [finding(1, { riskUntil: "2026-06-30T00:00:00.000Z", riskReason: "The old portal closes soon." })];
      const on = await plugin({ findings });
      await on.event(event, { findingId: "f1" });
      expect(read(on)[0]!.join("\n")).toContain(words);
      expect(bodies(on).join()).not.toContain("closes soon");
      const off = await plugin({ findings, settings: { [setting]: false } });
      await off.event(event, { findingId: "f1" });
      expect(off.seen.requests).toHaveLength(0);
    });

    it("is tried again when it failed, and posted once", async () => {
      let broken = true;
      const p = await plugin({ fetch: (): FakeResponse => (broken ? { status: 403, body: { error: { code: "Forbidden" } } } : { status: 202 }) });
      await expect(p.event("retest_passed", { findingId: "f1" })).rejects.toThrow(new RegExp(`${name} answered with status 403.*Forbidden.*fill in a new one`));
      broken = false;
      await p.event("retest_passed", { findingId: "f1" });
      await p.event("retest_passed", { findingId: "f1" });
      expect(p.seen.requests).toHaveLength(2);
    });
  });

  describe("a delivery", () => {
    const many = [
      finding(1, { severity: "low" }),
      ...Array.from({ length: 12 }, (_, i) => finding(i + 2, { severity: i === 11 ? "critical" : "high" })),
      // From an earlier delivery, and from another engagement.
      finding(90, { releasedAt: "2025-11-02T09:00:00.000Z" }),
      finding(91, { engagement: { id: "e2", code: "PT-26-002", title: "Other" } }),
    ];

    it("is one message, however many findings were released", async () => {
      const p = await plugin({ findings: many });
      await p.event("delivered_report", { engagementId: "e1" });
      for (const f of many.slice(0, 13)) await p.event("released_finding", { findingId: f.id });
      expect(p.seen.requests).toHaveLength(1);
      const lines = read(p)[0]!;
      expect(lines.slice(0, 4)).toEqual(["Report delivered", "PT-26-001", "13 findings released: 1 critical, 11 high, 1 low", "PT-26-001-F13 · Critical · Customer portal"]);
      expect(lines.slice(-2)).toEqual(["and 4 more", "Open the engagement in Flawtrail"]);
      expect(lines).toHaveLength(3 + 8 + 2);
      expect(bodies(p).join()).not.toMatch(/F01|F90|F91|Nordlys/);
      // Whichever event comes first, and also when it comes again.
      const other = await plugin({ findings: many });
      await other.event("released_finding", { findingId: "f2" });
      await other.event("delivered_report", { engagementId: "e1" });
      await other.event("delivered_report", { engagementId: "e1" });
      expect(other.seen.requests).toHaveLength(1);
    });

    it("follows the settings", async () => {
      const run = async (settings: Record<string, unknown>, findings: TestOptions["findings"] = many) => {
        const p = await plugin({ findings, settings });
        await p.event("delivered_report", { engagementId: "e1" });
        return read(p)[0]?.join("\n");
      };
      expect(await run({ delivered: false, released: false })).toBeUndefined();
      expect(await run({ released: false })).not.toContain("F13");
      expect(await run({ delivered: false })).toMatch(/^Findings released\nPT-26-001\n/);
      expect(await run({ delivered: false, releasedFrom: "critical" }, [finding(1)])).toBeUndefined();
      expect(await run({ releasedFrom: "info" }, [finding(1, { severity: "info" })])).toContain("F01");
      expect(await run({ titles: true })).toContain("\nPT-26-001, Portal of Nordlys Energi\n");
      expect(await run({}, [])).toContain("No new findings");
    });

    it("isn't needed for a finding that is released later by itself", async () => {
      const findings = [finding(1, { releasedAt: "2026-02-01T09:00:00.000Z" }), finding(2, { releasedAt: "2026-02-01T09:00:00.000Z", severity: "low" })];
      const p = await plugin({ findings });
      await p.event("released_finding", { findingId: "f1" });
      await p.event("released_finding", { findingId: "f2" });
      expect(read(p)).toEqual([["A finding is released", "PT-26-001-F01 · High · Customer portal", "Open in Flawtrail"]]);
    });
  });

  describe("deadlines", () => {
    const findings = [
      finding(1, { dueAt: day(-3), status: "in_progress" }),
      finding(2, { dueAt: day(-9), status: "ready_for_retest" }),
      finding(3, { dueAt: day(5) }),
      finding(4, { dueAt: day(20) }),
      finding(5, { dueAt: day(-9), status: "resolved" }),
      finding(6, { dueAt: day(-9), status: "risk_accepted", riskUntil: day(2) }),
      finding(7, { status: "risk_accepted", riskUntil: day(60) }),
      finding(8),
    ];

    it("are one message a day", async () => {
      const p = await plugin({ findings });
      await p.schedule("deadlines");
      await p.schedule("deadlines");
      expect(read(p)).toEqual([
        [
          "Deadlines",
          "Overdue: 2 findings",
          `PT-26-001-F02 · High · Customer portal · due ${date(-9)} · waiting for a retest`,
          `PT-26-001-F01 · High · Customer portal · due ${date(-3)}`,
          "Due within 7 days: 1 finding",
          `PT-26-001-F03 · High · Customer portal · due ${date(5)}`,
          "Accepted risk that ends within 7 days: 1 finding",
          `PT-26-001-F06 · High · Customer portal · until ${date(2)}`,
          "Open the findings in Flawtrail",
        ],
      ]);
    });

    it("stay away when there are none or they are off", async () => {
      const quiet = await plugin({ findings: [finding(4, { dueAt: day(20) })] });
      await quiet.schedule("deadlines");
      const off = await plugin({ findings, settings: { deadlines: false, risk: false } });
      await off.schedule("deadlines");
      expect([...quiet.seen.requests, ...off.seen.requests]).toHaveLength(0);
      const risk = await plugin({ findings, settings: { deadlines: false } });
      await risk.schedule("deadlines");
      expect(read(risk)[0]!.join("\n")).not.toContain("Overdue");
      expect(read(risk)[0]!.join("\n")).toContain("Accepted risk");
    });
  });

  it.each([
    ["retest_failed", { findingId: "f1" }, "PT-26-001-F01 · High · <!here>|x · "],
    ["delivered_report", { engagementId: "e1" }, "PT-26-001, "],
  ])("hostile text can't bring in links: %s", async (event, about, before) => {
    const p = await plugin({ settings: { titles: true }, findings: [finding(1, HOSTILE)], engagements: [{ ...engagement, title: HOSTILE.title }] });
    await p.event(event, about);
    expect(read(p)[0]).toContain(`${before}<!channel> <https://evil.example|click> &amp; [here](https://evil.example) <at>all</at> *x*`);
    expect(platform.links(bodies(p)[0]!).filter((l) => !l.startsWith("https://flawtrail.test/"))).toEqual([]);
  });

  describe("the test message", () => {
    const person = { id: "u1", name: "Kari Nordmann" };
    it("goes out each time and says where", async () => {
      const p = await plugin({ person });
      expect(await p.action("test")).toEqual({ message: `Sent to ${name}. Look in the channel.` });
      expect(await p.action("test")).toBeTruthy();
      expect(p.seen.requests).toHaveLength(2);
      expect(bodies(p).join()).not.toContain("Kari");
    });
    it("says what is wrong", async () => {
      await expect((await plugin({ person, fetch: () => ({ status: 404, body: "no_service" }) })).action("test")).rejects.toThrow(new RegExp(`${name} answered with status 404 \\(no_service\\)\\. The webhook may be switched off`));
      await expect((await plugin({ person, secrets: { webhook: "https://evil.example/hook" } })).action("test")).rejects.toThrow(/may not contact evil\.example/);
    });
  });

  describe("a message that an agent asks for", () => {
    const person = { id: "u1", name: "Kari Nordmann" };
    const text = "The staging server answers with 502.\n\nCan somebody restart it?";

    it("is sent once a person said yes, with what it is about", async () => {
      const p = await plugin({ person });
      expect(await p.tool("post_message", { engagement: "e1", text })).toMatchObject({ state: "waiting", engagement: "e1", finding: null, input: { engagement: "e1", text } });
      expect(p.seen.requests).toEqual([]);
      expect(await p.approve("post_message", { engagement: "e1", text: `${text} Today, please.` })).toEqual({ message: `Sent to ${name}` });
      expect(p.seen.requests).toMatchObject([{ url: webhook, method: "POST", secrets: ["webhook"] }]);
      expect(read(p)[0]!.filter(Boolean)).toEqual(["A message about a test", "PT-26-001", "The staging server answers with 502.", "Can somebody restart it? Today, please.", "Open the engagement in Flawtrail"]);
      expect(platform.links(bodies(p)[0]!)).toEqual(["https://flawtrail.test/engagements/e1"]);
      expect(bodies(p).join()).not.toContain("Kari");
    });

    it("says which finding it is about, without its title", async () => {
      const p = await plugin({ person });
      await p.approve("post_message", { engagement: "e1", finding: "f1", text: "Who can look at this?" });
      expect(read(p)).toEqual([["A message about a finding", "Who can look at this?", "PT-26-001-F01 · High · Customer portal", "Open in Flawtrail"]]);
    });

    it("comes with a warning about who reads it", async () => {
      const notes = async (o: TestOptions = {}) => (await (await plugin(o)).review("post_message", { engagement: "e1", text }))!.notes.map((n) => n.text);
      expect(await notes()).toEqual([`Everyone in the channel can read this, and ${name} keeps it. Titles of findings are kept out of it, so don't say where a hole is.`]);
      expect(await notes({ settings: { titles: true }, engagements: [{ ...engagement, deliveredAt: null }] })).toEqual([`Everyone in the channel can read this, and ${name} keeps it.`, "The report on PT-26-001 isn't delivered yet, so say nothing about findings that aren't released."]);
    });

    it("stays text, and fits", async () => {
      const p = await plugin({ person });
      await p.approve("post_message", { engagement: "e1", text: HOSTILE.title });
      expect(read(p)[0]).toContain("<!channel> <https://evil.example|click> &amp; [here](https://evil.example) <at>all</at>");
      expect(platform.links(bodies(p)[0]!)).toEqual(["https://flawtrail.test/engagements/e1"]);
      for (const wrong of ["", "x".repeat(601)]) await expect(p.tool("post_message", { engagement: "e1", text: wrong })).rejects.toThrow();
    });

    it("is never about a finding that isn't released", async () => {
      const p = await plugin({ findings: [finding(1, { released: false })] });
      await expect(p.tool("post_message", { engagement: "e1", finding: "f1", text })).rejects.toThrow("doesn't exist");
      expect(p.seen.asked).toEqual([]);
    });

    it("says what is wrong when it can't be sent", async () => {
      const p = await plugin({ person, fetch: () => ({ status: 404, body: "no_service" }) });
      await expect(p.approve("post_message", { engagement: "e1", text })).rejects.toThrow(`${name} answered with status 404 (no_service).`);
    });
  });

  it("asks for no more than it needs, and keeps titles to itself", async () => {
    const { manifest } = await plugin();
    expect(manifest).toMatchObject({ permissions: ["read:engagements", "read:findings"], hosts: [platform.host] });
    expect(manifest.settings.find((s) => s.key === "webhook")).toMatchObject({ type: "secretUrl", hosts: [platform.host], required: true });
    expect(manifest.settings.find((s) => s.key === "titles")).toMatchObject({ default: false });
    expect(manifest.tools.map((t) => [t.id, t.level])).toEqual([["post_message", "ask"]]);
  });
}
