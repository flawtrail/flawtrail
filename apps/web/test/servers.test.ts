import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NARRATIVE_KEYS } from "@flawtrail/core";
import type { ChannelListener, PrismaClient } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";
import * as clientIpModule from "../server/utils/client-ip";
import * as rateLimit from "../server/utils/rate-limit";
import { browser, doc, linesOf, rights, stubServer } from "./live";
import * as model from "./limits";

// What several web servers share, against a real PostgreSQL: the messages between them,
// texts that both save, tickets and limits. In a database of its own, and skipped
// without DATABASE_URL. The same with everything going wrong: collab-servers.test.ts.

await testDatabase("_servers_test");
const { getPrisma, openChannel } = await import("@flawtrail/db");
const { createFindingVersion, keepFirst, narrativeFacts } = await import("../server/utils/findings");
const { hashSecret } = await import("../server/utils/sessions");

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Until it is so, or a while later, when it fails. */
const until = (check: () => unknown, timeout = 5000) => vi.waitFor(async () => { if (!(await check())) throw new Error(`not yet: ${check}`); }, { timeout, interval: 20 });

describe.skipIf(!process.env.TEST_DATABASE_URL)("several web servers and one database", () => {
  let prisma: PrismaClient;
  let ids: { user: string; session: string; engagement: string; finding: string; section: string };
  const recorded: { actor: string; action: string; metadata: { fields?: string[] } }[] = [];
  const running: { stop(): Promise<void> }[] = [];
  const cuid = () => `t${randomBytes(12).toString("hex")}`;

  beforeAll(async () => {
    prisma = getPrisma();
    const role = await prisma.role.create({ data: { key: cuid(), name: "Tester", permissions: [] } });
    for (const id of ["ann", "bob", "carol"]) await prisma.user.deleteMany({ where: { id } });
    await prisma.user.createMany({ data: ["ann", "bob", "carol"].map((id) => ({ id, email: `${id}@${role.id}.invalid`, name: id, roleId: role.id })) });
  });
  beforeEach(async () => {
    stubServer();
    vi.stubGlobal("createError", (o: { statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
    for (const [name, value] of Object.entries({ ...rateLimit, ...clientIpModule, prisma, hashSecret, narrativeFacts, createFindingVersion, keepFirst })) vi.stubGlobal(name, value);
    vi.stubGlobal("getHeader", () => undefined);
    vi.stubGlobal("getRequestIP", (e: { ip: string }) => e.ip);
    vi.stubGlobal("recordActivity", async (_: unknown, a: (typeof recorded)[number]) => void recorded.push(a));
    vi.stubGlobal("engagementAccessFor", async (user: { id: string }) => ({ view: "full", canWrite: rights.get(user.id)!.canEdit }));
    recorded.length = 0;
    ids = { user: "ann", session: cuid(), engagement: cuid(), finding: cuid(), section: cuid() };
    await prisma.userSession.create({ data: { id: ids.session, tokenHash: randomUUID(), userId: ids.user, method: "password", expiresAt: new Date(Date.now() + 60_000) } });
    await prisma.engagement.create({ data: { id: ids.engagement, code: ids.engagement, title: "T", type: "web_app", createdById: ids.user, sections: { create: { id: ids.section, title: "Summary", content: doc("Summary") as object } } } });
    await prisma.finding.create({ data: { id: ids.finding, engagementId: ids.engagement, title: "F", severity: "high", createdById: ids.user, description: doc("The original") as object } });
  });
  afterEach(async () => {
    await Promise.all(running.splice(0).map((r) => r.stop()));
    vi.unstubAllGlobals();
  });
  afterAll(() => prisma?.$disconnect());

  /** A web server of its own: nothing in its memory is shared with another. */
  async function server() {
    vi.resetModules();
    const collab = await import("../server/utils/collab");
    let on!: ChannelListener;
    const rooms = new collab.Rooms((o) => openChannel("test_servers", (on = o)));
    rooms.start();
    running.push(rooms);
    return Object.assign(rooms, { ...collab, on: () => on });
  }
  const two = async () => {
    const servers = [await server(), await server()] as const;
    await until(() => servers[0].servers.answers(servers[1].servers.id) && servers[1].servers.answers(servers[0].servers.id));
    return servers;
  };
  const listeners = () => prisma.$queryRaw<{ pid: number }[]>`SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'flawtrail servers'`;
  const finding = () => prisma.finding.findUniqueOrThrow({ where: { id: ids.finding } });

  describe("messages", () => {
    it("arrive in order, whatever their size, also after the connection broke", async () => {
      const heard: Buffer[] = [];
      let listening = 0;
      const channel = openChannel("test_messages", { listening: () => listening++, message: (d) => heard.push(Buffer.from(d)) });
      await until(() => listening === 1);
      const sent = [10, 6000, 300_000, 1, 5900, 20].map((n) => randomBytes(n));
      for (const m of sent) await channel.send(m);
      await until(() => heard.length === sent.length);
      expect(heard.map((m, i) => m.equals(sent[i]!))).toEqual(sent.map(() => true));

      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      for (const { pid } of await listeners()) await prisma.$queryRaw`SELECT pg_terminate_backend(${pid}::int)`;
      await until(() => listening === 2);
      expect(error).toHaveBeenCalled();
      error.mockRestore();
      await channel.send(sent[0]!);
      await until(() => heard.length === sent.length + 1);
      await channel.close();
      expect(await listeners()).toEqual([]);
    });
  });

  describe("tickets", () => {
    const row = () => prisma.liveTicket.findFirst({ where: { sessionId: ids.session } });
    it("work once, whichever servers are asked at the same moment", async () => {
      const { mintCollabTicket, consumeCollabTicket } = await server();
      const t = { room: `finding:${ids.finding}`, sessionId: ids.session };
      const token = await mintCollabTicket(t);
      expect((await row())!.tokenHash).not.toContain(token);
      const got = await Promise.all(Array.from({ length: 8 }, () => consumeCollabTicket(token)));
      expect(got.filter(Boolean)).toEqual([t]);
      expect(await consumeCollabTicket("something else")).toBeNull();
      expect(await consumeCollabTicket(null)).toBeNull();
    });
    it("last a minute, and no longer than the session", async () => {
      const { mintCollabTicket, consumeCollabTicket } = await server();
      const t = { room: `finding:${ids.finding}`, sessionId: ids.session };
      const old = await mintCollabTicket(t);
      const left = (await row())!.expiresAt.getTime() - Date.now();
      expect(left).toBeGreaterThan(50_000);
      expect(left).toBeLessThan(70_000);
      await prisma.$executeRaw`UPDATE "LiveTicket" SET "expiresAt" = "expiresAt" - interval '61 seconds'`;
      expect(await consumeCollabTicket(old)).toBeNull();
      const token = await mintCollabTicket(t);
      await prisma.userSession.delete({ where: { id: ids.session } });
      expect(await consumeCollabTicket(token)).toBeNull();
    });
  });

  describe("limits", () => {
    const { throttleKey, throttle, resetThrottle, onceIn } = rateLimit;
    const limit = { limit: 3, windowMs: 60_000, lockMs: 60_000 };
    const tried = (p: Promise<unknown>) => p.then(() => true, (e: { statusCode?: number }) => (e.statusCode === 429 ? false : Promise.reject(e)));
    /** Later, for everything that is counted. */
    const pass = (ms: number) => prisma.$executeRaw`UPDATE "Counter" SET "until" = "until" - ${ms}::int * interval '1 millisecond', "lockedUntil" = "lockedUntil" - ${ms}::int * interval '1 millisecond'`;

    it("let no more through than allowed, however many come at once", async () => {
      const key = cuid();
      const got = await Promise.all(Array.from({ length: 40 }, () => tried(throttleKey(key, { ...limit, limit: 10 }))));
      expect(got.filter(Boolean)).toHaveLength(10);
      expect(await prisma.counter.count({ where: { key } })).toBe(0);
    });
    it("don't count what is taken back, and start over when told to", async () => {
      const key = cuid();
      for (let i = 0; i < 5; i++) await (await throttleKey(key, limit))();
      for (let i = 0; i < 3; i++) await throttleKey(key, limit);
      expect(await tried(throttleKey(key, limit))).toBe(false);
      await resetThrottle(key);
      expect(await tried(throttleKey(key, limit))).toBe(true);
    });
    it("count each address by itself", async () => {
      const key = cuid();
      const said = vi.fn();
      vi.stubGlobal("setResponseHeader", (_: unknown, name: string, value: number) => said(name, value));
      const from = (ip: string) => ({ ip, node: { req: { headers: {}, socket: { remoteAddress: ip } } } }) as never;
      for (let i = 0; i < 3; i++) await throttle(from("203.0.113.9"), key, limit);
      expect(said).not.toHaveBeenCalled();
      expect(await tried(throttle(from("203.0.113.9"), key, limit))).toBe(false);
      // A tool reads how long to wait.
      expect(said.mock.calls).toEqual([["Retry-After", expect.any(Number)]]);
      expect(said.mock.calls[0]![1]).toBeGreaterThan(50);
      expect(said.mock.calls[0]![1]).toBeLessThanOrEqual(61);
      expect(await tried(throttle(from("203.0.113.10"), key, limit))).toBe(true);
    });
    it("refuse when the database can't be asked", async () => {
      vi.stubGlobal("prisma", { $executeRaw: async () => 0, $queryRaw: async () => Promise.reject(new Error("away")) });
      await expect(throttleKey(cuid(), limit)).rejects.toThrow("away");
    });
    it("follow the same rules as before", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      // The database's clock goes on while this one stands still. In steps of seven seconds nothing
      // is ever tried less than four seconds before a window or a lock ends, however slow this runs.
      const STEP = 7_000;
      for (let round = 0; round < 6; round++) {
        const key = cuid();
        const o = { limit: 2 + round, windowMs: 40_000, lockMs: round % 2 ? 90_000 : 18_000 };
        const steps: string[] = [];
        for (let i = 0; i < 40; i++) {
          const kind = Math.random();
          if (kind < 0.15) {
            const ms = STEP * Math.ceil(Math.random() * 9);
            steps.push(`wait ${ms}`);
            vi.advanceTimersByTime(ms);
            await pass(ms);
          } else {
            const [a, b] = [await model.throttleKey(key, o).catch(() => null), await throttleKey(key, o).catch(() => null)];
            steps.push(b ? "in" : "refused");
            expect(!!b, steps.join(", ")).toBe(!!a);
            if (a && b && kind > 0.8) {
              steps.push("back");
              await Promise.all([a(), b()]);
            }
          }
        }
      }
      vi.useRealTimers();
    });
    it("let one through for what is done once in a while", async () => {
      const key = cuid();
      const got = await Promise.all(Array.from({ length: 10 }, () => onceIn(prisma, key, 60_000)));
      expect(got.filter(Boolean)).toHaveLength(1);
      await pass(61_000);
      expect(await onceIn(prisma, key, 60_000)).toBe(true);
    });
  });

  describe("texts", () => {
    it("written on both are saved whole, with one version and one audit entry each", async () => {
      const [one, other] = await two();
      const room = `finding:${ids.finding}`;
      const [ann, bob] = [browser("ann"), browser("bob")];
      await Promise.all([ann.open(one, room), bob.open(other, room)]);
      for (let i = 0; i < 60; i++) {
        (i % 2 ? ann : bob).write(`line ${i}`, NARRATIVE_KEYS[i % 3], 0);
        if (i % 7 === 0) void Promise.all([one.flush(room), other.flush(room)]);
        await wait(Math.random() * 25);
      }
      await until(() => ann.lines().length === 21 && NARRATIVE_KEYS.every((k) => `${ann.lines(k)}` === `${bob.lines(k)}`));
      await Promise.all([one.flush(room), other.flush(room)]);
      const f = await finding();
      for (const k of NARRATIVE_KEYS.slice(0, 3)) expect(linesOf(f[k]).filter(Boolean), k).toEqual(ann.lines(k).filter(Boolean));
      expect(linesOf(f.description).filter((l) => l === "The original")).toHaveLength(1);
      expect(f.plainText).toContain("line 59");
      expect(f.todos).toBe(0);
      expect(ann.saved.at(-1)?.[0]).toBe(1);
      expect(recorded.map((r) => r.actor).sort()).toEqual(["ann", "bob"]);
      expect(await prisma.findingVersion.count({ where: { findingId: ids.finding } })).toBe(1);
    });

    it("have their TODOs counted as they are saved", async () => {
      const one = await server();
      const room = `finding:${ids.finding}`;
      const ann = browser("ann");
      await ann.open(one, room);
      ann.write("Runs version [TODO: which one].");
      ann.write("TBD", "impact");
      await until(async () => (await one.flush(room), (await finding()).todos === 2));
    });

    it("are made into a document once when both open them for the first time", async () => {
      const [one, other] = await two();
      for (let i = 0; i < 5; i++) {
        const f = await prisma.finding.create({ data: { engagementId: ids.engagement, title: "F", severity: "low", createdById: ids.user, description: doc("Once", "Only") as object } });
        const [ann, bob] = [browser("ann"), browser("bob")];
        await Promise.all([ann.open(one, `finding:${f.id}`), bob.open(other, `finding:${f.id}`)]);
        ann.write("And this");
        await until(() => bob.lines().length >= 3);
        await Promise.all([one, other].map((s) => s.flush(`finding:${f.id}`)));
        expect(bob.lines()).toEqual(["Once", "Only", "And this"]);
        expect(linesOf((await prisma.finding.findUniqueOrThrow({ where: { id: f.id } })).description)).toEqual(["Once", "Only", "And this"]);
      }
    });

    it("of a report are saved whole, with sections that came later", async () => {
      const [one, other] = await two();
      const room = `report:${ids.engagement}`;
      const [ann, bob] = [browser("ann"), browser("bob")];
      await Promise.all([ann.open(one, room), bob.open(other, room)]);
      ann.write("From one", ids.section);
      const added = await prisma.reportSection.create({ data: { engagementId: ids.engagement, title: "Attack paths", content: doc("Drawn") as object } });
      bob.write("From the other", ids.section);
      await other.replace(room, added.id, doc("Drawn", "By Carol"), "carol");
      await until(() => ann.lines(ids.section).length === 3 && ann.lines(added.id).length === 2);
      await Promise.all([one.flush(room), other.flush(room)]);
      const text = async (id: string) => linesOf((await prisma.reportSection.findUniqueOrThrow({ where: { id } })).content);
      expect(await text(ids.section)).toEqual(ann.lines(ids.section));
      expect(await text(added.id)).toEqual(["Drawn", "By Carol"]);
      expect(bob.lines(added.id)).toEqual(["Drawn", "By Carol"]);
      // One that an agent adds is there in one go with its text, while somebody goes on in another.
      let id = "";
      bob.write("Still typing", ids.section);
      await one.change(room, {
        change: async (tx) => {
          ({ id } = await tx.reportSection.create({ data: { engagementId: ids.engagement, title: "By an agent", content: doc() as object } }));
          return { [id]: doc("From an agent") };
        },
        done: async () => undefined,
      });
      await until(() => [ann, bob].every((b) => `${b.lines(id)}` === "From an agent" && b.lines(ids.section).length === 4));
      expect(await text(id)).toEqual(["From an agent"]);
      expect(recorded.filter((r) => r.action === "edited_report").map((r) => r.actor).sort()).toEqual(["ann", "bob", "carol"]);
    });

    it("changed from outside come to everybody who has them open, after what they wrote last", async () => {
      const [one, other] = await two();
      const room = `finding:${ids.finding}`;
      const [ann, bob] = [browser("ann"), browser("bob")];
      await Promise.all([ann.open(one, room), bob.open(other, room)]);
      ann.write("Ann's last words");
      const read: string[][] = [];
      const write = (text: string, then?: () => void) =>
        other.change(room, {
          change: async (_tx, now) => {
            read.push(linesOf(now.description));
            then?.();
            return { impact: doc(text) };
          },
          done: async (tx) => (await tx.finding.findUniqueOrThrow({ where: { id: ids.finding } })).plainText,
        });
      // What Ann just wrote on the other server is in what the edit looks at.
      await until(() => bob.lines().length === 2);
      expect((await write("By an agent"))!.result).toContain("By an agent");
      expect(read).toEqual([["The original", "Ann's last words"]]);
      // It goes together with what somebody writes at the same moment.
      await Promise.all([write("By an agent, better"), ...Array.from({ length: 20 }, async (_, i) => (ann.write(`line ${i}`), bob.write(`row ${i}`, "steps")))]);
      await until(() => [ann, bob].every((b) => `${b.lines("impact").filter(Boolean)}` === "By an agent, better" && b.lines().length === 22 && b.lines("steps").filter(Boolean).length === 20));
      await Promise.all([one.flush(room), other.flush(room)]);
      const f = await finding();
      expect(linesOf(f.description)).toEqual(ann.lines());
      expect(linesOf(f.steps).filter(Boolean)).toHaveLength(20);
      expect(linesOf(f.impact).filter(Boolean)).toEqual(["By an agent, better"]);
      // One that is refused leaves nothing behind, and nobody sees any of it.
      await expect(write("Never", () => { throw new Error("no"); })).rejects.toThrow("no");
      await wait(100);
      expect(ann.lines("impact").filter(Boolean)).toEqual(["By an agent, better"]);
      expect(linesOf((await finding()).impact).filter(Boolean)).toEqual(["By an agent, better"]);
    });

    it("survive that the servers can't hear each other for a while", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const [one, other] = await two();
      const room = `finding:${ids.finding}`;
      const [ann, bob] = [browser("ann"), browser("bob")];
      await Promise.all([ann.open(one, room), bob.open(other, room)]);
      for (let i = 0; i < 40; i++) {
        ann.write(`a ${i}`);
        bob.write(`b ${i}`);
        if (i % 10 === 5) for (const { pid } of await listeners()) await prisma.$queryRaw`SELECT pg_terminate_backend(${pid}::int)`;
        await wait(20);
      }
      // What got lost is noticed at the next sign of life, which can be five seconds away.
      await until(() => ann.lines().length === 81 && bob.lines().length === 81, 12_000);
      expect(ann.lines()).toEqual(bob.lines());
      await Promise.all([one.flush(room), other.flush(room)]);
      expect(linesOf((await finding()).description)).toEqual(ann.lines());
      error.mockRestore();
    }, 20_000);

    it("are closed on the other server as soon as somebody is signed out", async () => {
      const [one, other] = await two();
      const ann = browser("ann");
      await ann.open(one, `finding:${ids.finding}`);
      const started = performance.now();
      other.disconnect("ann");
      await until(() => ann.closed);
      expect(ann.closed).toBe(4403);
      expect(performance.now() - started).toBeLessThan(1000);
    });
  });
});
