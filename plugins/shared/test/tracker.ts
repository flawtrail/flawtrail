import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeRequest, type FakeResponse, type TestOptions } from "@flawtrail/plugin-kit/testing";
import type { Stage } from "../src/tracker.ts";

// What every plugin made with tracker() does the same, tried on each of them
// against a small copy of its system.

export interface Item {
  id: string;
}
export interface FakeSystem<T extends Item = Item> {
  /** Made through the API, with the fields that were sent. */
  created: { title: string; text: string; mark: string }[];
  comments: { id: string; text: string }[];
  /** Whether the search doesn't know new tickets yet. */
  behind: boolean;
  /** Answers instead of the system when it gives something back. */
  instead: (r: FakeRequest) => FakeResponse | undefined | void;
  fetch(r: FakeRequest): FakeResponse;
  items: T[];
  add(stage?: Stage): T;
  move(item: T, stage: Stage): void;
  assign(item: T, name: string): void;
  remove(item: T): void;
}

export interface Suite<T extends Item> {
  folder: string;
  name: string;
  /** As in "Everyone who can read … in …". */
  place: string;
  settings: Record<string, unknown>;
  secrets: Record<string, string>;
  make(): FakeSystem<T>;
  /** What the finding's Ticket field gets, what people call it, where it is, and how its states are called. */
  field(item: T): string;
  label(item: T): string;
  url(item: T): string;
  status: Record<Stage, string>;
  /** The request that makes a ticket. */
  makes(r: FakeRequest): boolean;
  /** Other ways to type a ticket. */
  typed(item: T): string[];
  /** Tickets of something else. */
  foreign: string[];
  /** Looks like one from here, but isn't there. */
  missing: string;
  /** How the system refuses a request, and what people read then. */
  refusals: [what: string, answer: FakeResponse, message: RegExp][];
  /** What it sends when a ticket changes. */
  call(item: T): unknown;
}

export const ADA = { id: "u1", name: "Ada" };
export const finding = {
  id: "f1",
  ref: "PT-26-001-F01",
  title: "SQL injection in search",
  severity: "critical" as const,
  cvss: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N", score: 9.1 },
  affected: ["https://portal.example.com/search"],
  system: { id: "s1", key: "PORTAL", name: "Customer portal" },
  description: "The parameter `q` goes **straight** into the query.",
  steps: "1. Send `' OR 1=1--`",
};

export function trackerSuite<T extends Item>(s: Suite<T>) {
  afterAll(closeSandboxes);
  const plugin = (server: FakeSystem<T>, o: TestOptions = {}) => testPlugin(s.folder, { findings: [finding], fetch: (r) => server.fetch(r), ...o, secrets: { ...s.secrets, ...o.secrets }, settings: { ...s.settings, ...o.settings } });
  const press = (p: Awaited<ReturnType<typeof plugin>>) => p.action("createTicket", { findingId: "f1" });

  describe("creating a ticket", () => {
    it("makes one with the short text, and saves it on the finding", async () => {
      const server = s.make();
      const p = await plugin(server, { person: ADA });
      const answer = await press(p);
      const [item] = server.items as [T];
      expect(answer).toEqual({ message: `Created ${s.label(item)}`, href: s.url(item) });
      expect(p.findings.get("f1")?.ticket).toBe(s.field(item));
      const [{ title, text, mark }] = server.created as [FakeSystem["created"][number]];
      expect(title).toBe("[Critical] PT-26-001-F01: SQL injection in search");
      expect(mark).toBe("flawtrail-f1");
      for (const part of ["https://flawtrail.test/findings/f1", "9.1 (CVSS:3.1/", "https://portal.example.com/search", "Customer portal"]) expect(text).toContain(part);
      // How to exploit it stays in Flawtrail.
      for (const part of ["straight", "OR 1=1"]) expect(text).not.toContain(part);
    });

    it("sends the write-up when an administrator chose that", async () => {
      const server = s.make();
      await press(await plugin(server, { person: ADA, settings: { content: "full" } }));
      for (const part of ["straight", "OR 1=1", "Steps to reproduce"]) expect(server.created[0]!.text).toContain(part);
    });

    it("never makes a second one", async () => {
      const server = s.make();
      const p = await plugin(server, { person: ADA });
      await press(p);
      const [item] = server.items as [T];
      expect(await press(p)).toEqual({ message: `This finding already has the ticket ${s.field(item)}.`, href: expect.stringMatching(/^https:/) });
      // Someone emptied the field: the same ticket comes back, also while the search is behind.
      p.findings.get("f1")!.ticket = "";
      server.behind = true;
      expect(await press(p)).toMatchObject({ message: `${s.label(item)} was already in ${s.name}. It is linked now.` });
      expect(server.created).toHaveLength(1);
    });

    it("finds the ticket again when the answer got lost", async () => {
      const server = s.make();
      server.behind = true;
      server.instead = (r) => {
        if (!s.makes(r)) return;
        server.instead = () => undefined;
        server.fetch(r);
        throw new Error("The connection was closed.");
      };
      const p = await plugin(server, { person: ADA });
      await expect(press(p)).rejects.toThrow(/connection was closed/);
      await expect(press(p)).rejects.toThrow(/Look again in 10 minutes/);
      server.behind = false;
      expect(await press(p)).toMatchObject({ message: expect.stringContaining("It is linked now.") });
      expect(server.created).toHaveLength(1);
    });

    it("makes one ticket when two people press the button at the same moment", async () => {
      const server = s.make();
      const p = await plugin(server, { person: ADA });
      const both = await Promise.allSettled([press(p), press(p)]);
      expect(both.some((r) => r.status === "fulfilled")).toBe(true);
      expect(server.created).toHaveLength(1);
      expect(p.findings.get("f1")?.ticket).toBe(s.field(server.items[0]!));
    });

    it("makes one ticket when a release and the button meet", async () => {
      const server = s.make();
      const p = await plugin(server, { person: ADA, settings: { onRelease: true } });
      await Promise.allSettled([p.event("released_finding", { findingId: "f1" }), press(p)]);
      expect(server.created).toHaveLength(1);
    });

    it.each(s.refusals)("says what to do about %s, and can try again at once", async (_what, answer, message) => {
      const server = s.make();
      server.instead = (r) => (s.makes(r) ? answer : undefined);
      const p = await plugin(server, { person: ADA });
      await expect(press(p)).rejects.toThrow(message);
      expect(p.findings.get("f1")?.ticket).toBe("");
      server.instead = () => undefined;
      expect(await press(p)).toMatchObject({ message: expect.stringMatching(/^Created /) });
    });

    it("leaves the system alone for as long as it asks", async () => {
      const server = s.make();
      server.instead = () => ({ status: 429, headers: { "retry-after": "600" }, body: "" });
      const p = await plugin(server, { person: ADA });
      await expect(press(p)).rejects.toThrow(`${s.name} is getting too many requests. Try again in 10 minutes.`);
      const { length } = p.seen.requests;
      await expect(press(p)).rejects.toThrow("Try again in 10 minutes.");
      await p.schedule("follow");
      expect(p.seen.requests).toHaveLength(length);
    });

    it("only works with released findings", async () => {
      const server = s.make();
      const p = await plugin(server, { person: ADA, findings: [{ ...finding, released: false }] });
      await expect(press(p)).rejects.toThrow(/doesn't exist/);
      expect(p.seen.requests).toHaveLength(0);
    });

    it("sends nothing to any other host, and asks for no more than it needs", async () => {
      const server = s.make();
      const p = await plugin(server, { person: ADA });
      await press(p);
      await p.schedule("follow");
      expect(new Set(p.seen.requests.map((r) => new URL(r.url).origin))).toEqual(new Set([new URL(String(s.settings.site)).origin]));
      expect(p.manifest).toMatchObject({ permissions: ["read:findings", "write:remediation"], hosts: ["{site}"] });
    });
  });

  describe("a released finding", () => {
    it("gets a ticket when that is switched on, and only once", async () => {
      const server = s.make();
      const off = await plugin(server);
      await off.event("released_finding", { findingId: "f1" });
      expect(off.seen.requests).toHaveLength(0);
      const p = await plugin(server, { settings: { onRelease: true } });
      await p.event("released_finding", { findingId: "f1" });
      await p.event("released_finding", { findingId: "f1" });
      expect(server.created).toHaveLength(1);
      expect(p.findings.get("f1")?.ticket).toBe(s.field(server.items[0]!));
    });

    it("shows on the finding why there is no ticket", async () => {
      const server = s.make();
      server.instead = () => ({ status: 401 });
      const p = await plugin(server, { settings: { onRelease: true } });
      expect(await p.panel("ticket", { findingId: "f1" })).toBeNull();
      await expect(p.event("released_finding", { findingId: "f1" })).rejects.toThrow(/doesn't accept/);
      expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "note", tone: "warning", text: expect.stringContaining("doesn't accept") }], actions: ["createTicket"] });
      server.instead = () => undefined;
      await p.event("released_finding", { findingId: "f1" });
      expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "facts" }], actions: [] });
    });
  });

  describe("the panel", () => {
    it("shows the ticket, where it stands and who has it, however it was typed", async () => {
      const server = s.make();
      const item = server.add("progress");
      server.assign(item, "Kari Nordmann");
      for (const ticket of [s.field(item), ...s.typed(item)]) {
        const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket }] });
        expect(await p.panel("ticket", { findingId: "f1" }), ticket).toEqual({
          actions: [],
          blocks: [{ type: "facts", items: [{ label: "Ticket", value: s.label(item), href: s.url(item) }, { label: "Status", value: s.status.progress, tone: "info" }, { label: "Assignee", value: "Kari Nordmann" }] }],
        });
      }
    });

    it("stays away for another system's ticket", async () => {
      const server = s.make();
      for (const ticket of s.foreign) {
        const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket }] });
        expect(await p.panel("ticket", { findingId: "f1" }), ticket).toBeNull();
        expect(await press(p)).toEqual({ message: `This finding already has the ticket ${ticket}.` });
        await p.schedule("follow");
        await p.event("retest_failed", { findingId: "f1" });
        expect(p.seen.requests).toHaveLength(0);
      }
    });

    it("says so when the ticket is gone, and keeps the link when the system is down", async () => {
      const server = s.make();
      const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket: s.missing }] });
      expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ type: "note", text: expect.stringContaining(`${s.name} doesn't have ${s.missing}`) }] });
      server.instead = () => ({ status: 502 });
      expect(await p.panel("ticket", { findingId: "f1" })).toMatchObject({ blocks: [{ items: [{ value: s.missing, href: expect.stringMatching(/^https:/) }] }, { type: "note", tone: "danger", text: expect.stringContaining("502") }] });
    });
  });

  it("the widget counts tickets, and lists what has none or is done elsewhere only", async () => {
    const server = s.make();
    const other = { ...finding, title: "Missing header", severity: "low" as const };
    const p = await plugin(server, {
      person: ADA,
      findings: [finding, { ...other, id: "f2" }, { ...other, id: "f3", status: "resolved" }, { ...other, id: "f4", released: false }, { ...other, id: "f5", ticket: s.foreign[0] }],
    });
    await press(p);
    const widget = () => p.widget("tickets").then((w) => w!.blocks);
    const without = { type: "list", title: "No ticket yet", items: [{ text: "Missing header", href: "/findings/f2" }] };
    expect(await widget()).toMatchObject([{ items: [{ value: 1 }, { value: 1 }, { value: 0 }] }, without]);
    server.move(server.items[0]!, "done");
    await p.schedule("follow");
    p.findings.get("f1")!.status = "open";
    const { length } = p.seen.requests;
    expect(await widget()).toMatchObject([{ items: [{ value: 1 }, { value: 1 }, { value: 1 }] }, { title: `Done in ${s.name}, but still open here` }, without]);
    expect(p.seen.requests).toHaveLength(length);
  });

  describe("what happens in Flawtrail", () => {
    it.each([
      ["changed_remediation", { from: "open", to: "in_progress" }, "changed from open to in progress"],
      ["requested_retest", {}, "requested a retest"],
      ["retest_passed", {}, "the fix works"],
      ["retest_failed", {}, "still open"],
      ["accepted_risk", {}, "accepted until 2026-06-30"],
      ["risk_acceptance_expired", {}, "acceptance expired"],
      ["marked_false_positive", {}, "false positive"],
    ])("becomes a comment: %s", async (event, details, words) => {
      const server = s.make();
      const item = server.add();
      const p = await plugin(server, { findings: [{ ...finding, ticket: s.field(item), riskReason: "The old portal closes soon.", riskUntil: "2026-06-30T00:00:00.000Z" }] });
      await p.event(event, { findingId: "f1", details });
      // The same event can come twice.
      await p.event(event, { findingId: "f1", details });
      expect(server.comments).toEqual([{ id: item.id, text: expect.stringContaining(words) }]);
      expect(server.comments[0]!.text).toContain("https://flawtrail.test/findings/f1");
      expect(server.comments[0]!.text).not.toContain("old portal");
    });

    it("stays there without a ticket, when only the ticket changed, and when the ticket is gone", async () => {
      const server = s.make();
      const item = server.add();
      const p = await plugin(server, { findings: [finding, { ...finding, id: "f2", ticket: s.field(item) }, { ...finding, id: "f3", ticket: s.missing }] });
      await p.event("retest_passed", { findingId: "f1" });
      await p.event("changed_remediation", { findingId: "f2", details: { from: "open", to: "open" } });
      expect(p.seen.requests).toHaveLength(0);
      await p.event("retest_passed", { findingId: "f3" });
      expect(p.seen.logs).toEqual([expect.stringContaining(`${s.name} doesn't have`)]);
      expect(server.comments).toEqual([]);
    });
  });

  describe("what happens to a ticket", () => {
    const secret = "Zq3vT8mK1xW6nB4c";
    const authorization = `Basic ${Buffer.from(`flawtrail:${secret}`).toString("base64")}`;

    it("comes back once for every move, without ping-pong", async () => {
      const server = s.make();
      const p = await plugin(server, { settings: { onRelease: true } });
      const f = p.findings.get("f1")!;
      await p.event("released_finding", { findingId: "f1" });
      const [item] = server.items as [T];
      await p.schedule("follow");
      expect(p.seen.retests).toHaveLength(0);

      server.move(item, "progress");
      await p.schedule("follow");
      expect(f.status).toBe("in_progress");
      // Someone sets it back in Flawtrail: that stays.
      f.status = "open";
      await p.schedule("follow");
      expect(f.status).toBe("open");

      server.move(item, "done");
      await p.schedule("follow");
      await p.schedule("follow");
      expect(p.seen.retests).toEqual([{ id: "f1", note: `${s.label(item)} is ${s.status.done} in ${s.name}.` }]);

      // The retest fails while the ticket stays done: no new request.
      f.status = "in_progress";
      await p.schedule("follow");
      expect(p.seen.retests).toHaveLength(1);
      // Reopened and done again: a new one.
      server.move(item, "progress");
      await p.schedule("follow");
      server.move(item, "done");
      await p.schedule("follow");
      expect(p.seen.retests).toHaveLength(2);
      expect(server.comments).toHaveLength(0);
    });

    it("asks for many at once, and copes with deleted ones", async () => {
      const server = s.make();
      const items = Array.from({ length: 250 }, () => server.add("progress"));
      const p = await plugin(server, { findings: items.map((item, i) => ({ ...finding, id: `f${i}`, ticket: s.field(item) })) });
      server.remove(items[42]!);
      await p.schedule("follow");
      expect(p.seen.updates.filter((u) => u.status === "in_progress")).toHaveLength(249);
      expect(p.seen.requests.length).toBeLessThan(8);
      expect(Math.max(...p.seen.requests.map((r) => r.url.length))).toBeLessThan(4000);
      const { length } = p.seen.updates;
      await p.schedule("follow");
      expect(p.seen.updates).toHaveLength(length);
    });

    it("asks for no retest when that is off, or for what was done before", async () => {
      const server = s.make();
      const [before, after] = [server.add("done"), server.add()];
      const findings = [{ ...finding, ticket: s.field(before) }, { ...finding, id: "f2", ticket: s.field(after) }];
      const on = await plugin(server, { findings });
      await on.schedule("follow");
      server.move(after, "done");
      await on.schedule("follow");
      expect(on.seen.retests).toMatchObject([{ id: "f2" }]);

      server.move(after, "other");
      const off = await plugin(server, { findings, settings: { retest: false } });
      await off.schedule("follow");
      server.move(after, "done");
      await off.schedule("follow");
      expect(off.seen.retests).toHaveLength(0);
    });

    it("leaves findings alone that somebody decided about", async () => {
      const server = s.make();
      const ticket = s.field(server.add("progress"));
      const p = await plugin(server, { findings: (["risk_accepted", "ready_for_retest", "resolved", "false_positive"] as const).map((status, i) => ({ ...finding, id: `f${i}`, ticket, status })) });
      await p.schedule("follow");
      expect(p.seen.requests).toHaveLength(0);
      expect(p.seen.updates).toHaveLength(0);
    });

    it("is heard at once through an incoming call, once", async () => {
      const server = s.make();
      const p = await plugin(server, { settings: { onRelease: true }, secrets: { hookSecret: secret } });
      await p.event("released_finding", { findingId: "f1" });
      const [item] = server.items as [T];
      server.move(item, "done");
      const body = JSON.stringify(s.call(item));
      expect(await p.hook("changed", { headers: { authorization }, body })).toMatchObject({ body: "Thank you." });
      expect(p.seen.retests).toHaveLength(1);
      // Sent again, and seen by the schedule as well.
      p.findings.get("f1")!.status = "in_progress";
      await p.hook("changed", { headers: { authorization: `Bearer ${secret}` }, body });
      await p.schedule("follow");
      expect(p.seen.retests).toHaveLength(1);
    });

    it("isn't believed without the secret", async () => {
      const server = s.make();
      const item = server.add();
      const findings = [{ ...finding, ticket: s.field(item) }];
      const p = await plugin(server, { findings, secrets: { hookSecret: secret } });
      await p.schedule("follow");
      server.move(item, "done");
      const { length } = p.seen.requests;
      const body = JSON.stringify(s.call(item));
      const basic = (pair: string) => `Basic ${Buffer.from(pair).toString("base64")}`;
      for (const given of ["", "Basic", "Basic !!!", basic("flawtrail"), basic("flawtrail:"), basic(`${secret}:`), basic(`flawtrail:${secret}x`), basic(`flawtrail:${secret.toLowerCase()}`), `Bearer ${secret.slice(1)}`, `Digest ${secret}`, `Bearer ${"x".repeat(9000)}`])
        expect(await p.hook("changed", { headers: given ? { authorization: given } : {}, body }), given).toMatchObject({ status: 401 });
      expect(p.seen.requests).toHaveLength(length);
      expect(p.seen.retests).toHaveLength(0);

      const none = await plugin(server, { findings });
      expect(await none.hook("changed", { headers: { authorization }, body })).toMatchObject({ status: 403 });
    });

    it("says nothing about a call that isn't about a finding's ticket", async () => {
      const server = s.make();
      const p = await plugin(server, { secrets: { hookSecret: secret } });
      const call = (body: string) => p.hook("changed", { headers: { authorization }, body });
      expect(await call("not json")).toMatchObject({ status: 400 });
      for (const body of ["null", "[]", '"x"', "{}", JSON.stringify(s.call(server.add()))]) expect(await call(body), body).toMatchObject({ body: "No finding has this ticket." });
      expect(p.seen.requests).toHaveLength(0);
    });
  });

  describe("agents", () => {
    const SCOUT = { id: "a1", name: "Scout", agent: true };

    it("look up the ticket, and only that", async () => {
      const server = s.make();
      const item = server.add("progress");
      const p = await plugin(server, { person: SCOUT, findings: [{ ...finding, ticket: s.field(item) }] });
      const find = () => p.tool("find_ticket", { finding: "f1" });
      expect(await find()).toEqual({ ticket: s.label(item), url: s.url(item), status: s.status.progress, stage: "in progress", assignee: null });
      server.move(item, "done");
      server.assign(item, "Kari Nordmann");
      expect(await find()).toMatchObject({ status: s.status.done, stage: "done", assignee: "Kari Nordmann" });
      expect(p.seen.requests.every((r) => r.method === "GET")).toBe(true);
      expect(p.seen.updates).toEqual([]);
    });

    it("hear why there is nothing to look at", async () => {
      const server = s.make();
      for (const [ticket, why] of [["", "This finding has no ticket yet."], [s.foreign[0]!, `The ticket ${s.foreign[0]} isn't in ${s.place} in ${s.name}, so Flawtrail doesn't follow it.`], [s.missing, `${s.name} doesn't have ${s.missing}, or its account may not see it.`]] as const) {
        const p = await plugin(server, { person: SCOUT, findings: [{ ...finding, ticket }] });
        expect(await p.tool("find_ticket", { finding: "f1" })).toEqual({ ticket: ticket || null, why });
        await expect(p.tool("comment", { finding: "f1", text: "Hello" })).rejects.toThrow(why);
        expect(p.seen.asked).toEqual([]);
      }
    });

    it("ask for a ticket, which a person makes", async () => {
      const server = s.make();
      const p = await plugin(server, { person: ADA });
      expect(await p.tool("create_ticket", { finding: "f1" })).toMatchObject({ state: "waiting", finding: "f1" });
      expect(await p.review("create_ticket", { finding: "f1" })).toEqual({ notes: [{ tone: "info", text: `The ticket gets the finding's title, severity, CVSS, targets and a link. Everyone who can read ${s.place} in ${s.name} can read it, and ${s.name} may send it by email.` }] });
      expect(p.seen.requests).toEqual([]);
      expect(await p.approve("create_ticket", { finding: "f1" })).toMatchObject({ message: `Created ${s.label(server.items[0]!)}` });
      expect(await p.approve("create_ticket", { finding: "f1" })).toMatchObject({ message: expect.stringContaining("already has the ticket") });
      await expect(p.tool("create_ticket", { finding: "f1" })).rejects.toThrow("already has the ticket");
      expect(server.created).toHaveLength(1);

      const full = await plugin(server, { person: ADA, settings: { content: "full" } });
      expect(await full.review("create_ticket", { finding: "f1" })).toMatchObject({ notes: [{ tone: "warning", text: expect.stringContaining("the full write-up, which says how to exploit the vulnerability") }] });
    });

    it("ask to comment, and what the person agreed to is written", async () => {
      const server = s.make();
      const item = server.add("done");
      const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket: s.field(item) }] });
      expect(await p.tool("comment", { finding: "f1", text: "The query is built in `search.ts`." })).toMatchObject({ state: "waiting" });
      const name = s.label(item);
      expect(await p.review("comment", { finding: "f1" })).toEqual({
        notes: [
          { tone: "warning", text: `Everyone who can read ${name} in ${s.name} can read this, and ${s.name} may send it by email.` },
          { tone: "info", text: `${name} is ${s.status.done} in ${s.name}. A comment doesn't open it again.` },
        ],
      });
      expect(server.comments).toEqual([]);
      expect(await p.approve("comment", { finding: "f1", text: "Bind the parameter instead." })).toEqual({ message: `Commented on ${name}`, href: s.url(item) });
      expect(server.comments).toEqual([{ id: item.id, text: expect.stringContaining("Bind the parameter instead.") }]);
      expect(server.comments[0]!.text).toContain("https://flawtrail.test/findings/f1");
    });

    it("get nowhere with a draft, or with too many words", async () => {
      const server = s.make();
      const ticket = s.field(server.add());
      const p = await plugin(server, { person: ADA, findings: [{ ...finding, ticket, released: false }, { ...finding, id: "f2", ticket }] });
      for (const tool of ["find_ticket", "create_ticket"]) await expect(p.tool(tool, { finding: "f1" })).rejects.toThrow("doesn't exist");
      for (const text of ["", "x".repeat(5001)]) await expect(p.tool("comment", { finding: "f2", text })).rejects.toThrow();
      expect(p.seen.requests).toEqual([]);
      expect(p.manifest.tools.map((t) => [t.id, t.level, t.who])).toEqual([["find_ticket", "read", "edit"], ["create_ticket", "ask", "remediate"], ["comment", "ask", "remediate"]]);
    });
  });

  return { plugin, press };
}
