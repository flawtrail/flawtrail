import { createHmac } from "node:crypto";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVITY, QUIET_ACTIONS, WEBHOOK_EVENTS, inEveryEvent, type ActivityAction } from "@flawtrail/core";
import { WEBHOOK_PAUSES, encryptSecret, queueWebhooks, signWebhook, webhookPayload, type Job, type PrismaClient } from "@flawtrail/db";
import { deliverWebhook, webhookPause } from "../src/webhooks";

// What leaves in a webhook, how it is signed, and what each outcome does to
// the delivery. The database is a stand-in; the receiver is a real server.

process.env.SECRETS_KEY ??= "a-key-for-tests-only-of-more-than-32-characters";

const row = {
  id: "ev1",
  action: "changed_severity",
  createdAt: new Date("2026-12-01T10:00:00Z"),
  entityType: "finding",
  entityId: "f1",
  actorId: "u1",
  engagementId: "e1",
  findingId: "f1",
  systemId: "s1",
  ip: "192.0.2.77",
  tokenId: "tok_1",
  metadata: { number: 7, title: "SQL injection in /login", from: "low", to: "critical", ticket: "SEC-1", requestContext: { method: "PATCH", device: "Chrome on Windows" } },
  actor: { id: "u1", name: "Jonas Berg", kind: "human", email: "jonas@example.com" },
  engagement: { id: "e1", code: "PT-26-011", title: "Customer portal", description: "SECRET DESCRIPTION" },
  finding: { id: "f1", number: 7, title: "SQL injection in /login", engagement: { code: "PT-26-011" } },
  system: { id: "s1", key: "PORTAL", name: "Customer portal", description: "SECRET DESCRIPTION" },
};

afterEach(() => vi.unstubAllEnvs());

describe("payload", () => {
  beforeEach(() => vi.stubEnv("NUXT_PUBLIC_ORIGIN", "https://flawtrail.example.com/"));

  it("is exactly the documented shape", () => {
    expect(webhookPayload(row, "Nordlys")).toEqual({
      version: 1,
      event: "changed_severity",
      time: "2026-12-01T10:00:00.000Z",
      organisation: "Nordlys",
      actor: { id: "u1", name: "Jonas Berg", kind: "human" },
      subject: { type: "finding", id: "f1" },
      engagement: { id: "e1", code: "PT-26-011", title: "Customer portal", url: "https://flawtrail.example.com/engagements/e1" },
      finding: { id: "f1", ref: "PT-26-011-F07", url: "https://flawtrail.example.com/findings/f1" },
      system: { id: "s1", key: "PORTAL", name: "Customer portal", url: "https://flawtrail.example.com/systems/s1" },
      details: { from: "low", to: "critical" },
    });
  });

  it("never carries a title, address, email or request context, whatever the event", () => {
    for (const action of WEBHOOK_EVENTS) {
      expect(JSON.stringify(webhookPayload({ ...row, action }, "Nordlys"))).not.toMatch(/SQL|192\.0\.2|example\.com"|tok_1|SECRET|Chrome|SEC-1/);
    }
  });

  it("drops details that aren't a plain state, date or number", () => {
    const details = (action: string, metadata: unknown) => webhookPayload({ ...row, action, metadata }, "").details;
    expect(details("changed_remediation", { from: "open", to: "Fixed by <b>me</b>" })).toEqual({ from: "open" });
    expect(details("changed_remediation", { from: { a: 1 }, to: null })).toEqual({});
    expect(details("delivered_report", { version: 3, versionLabel: "Final" })).toEqual({ version: 3 });
    expect(details("assigned_finding", { to: "Maria Haugen" })).toEqual({});
    expect(details("created_finding", null)).toEqual({});
    expect(details("announced_clean_up", { due: "2026-09-12T10:00:00.000Z", what: ["evidence"], code: "NORD-26-001" })).toEqual({ due: "2026-09-12T10:00:00.000Z" });
    expect(details("announced_clean_up", { due: "on 2026-09-12, says Maria" })).toEqual({});
  });

  it("leaves links out when no public address is configured", () => {
    for (const origin of ["", "not a url", "javascript:alert(1)"]) {
      vi.stubEnv("NUXT_PUBLIC_ORIGIN", origin);
      expect(webhookPayload(row, "").finding?.url).toBeNull();
    }
  });
});

describe("queueing", () => {
  function db(hooks: { id: string }[] = [{ id: "w1" }, { id: "w2" }]) {
    const client = {
      webhook: { findMany: vi.fn(async (_: { where: { enabled: boolean; OR: object[] } }) => hooks) },
      activityEvent: { findUnique: vi.fn(async () => row) },
      orgSettings: { findUnique: vi.fn(async () => ({ orgName: "Nordlys" })) },
      webhookDelivery: { createMany: vi.fn() },
      job: { createMany: vi.fn() },
      $transaction: vi.fn(async () => []),
    };
    return { client, prisma: client as unknown as PrismaClient };
  }

  it("asks one question when no webhook wants the event", async () => {
    const { client, prisma } = db([]);
    await queueWebhooks(prisma, row);
    expect(client.webhook.findMany).toHaveBeenCalledTimes(1);
    expect(client.activityEvent.findUnique).not.toHaveBeenCalled();
    expect(client.$transaction).not.toHaveBeenCalled();
  });

  it("creates a delivery and a job for each webhook, under one id", async () => {
    const { client, prisma } = db();
    await queueWebhooks(prisma, row);
    const deliveries = client.webhookDelivery.createMany.mock.calls[0]![0].data;
    const jobs = client.job.createMany.mock.calls[0]![0].data;
    expect(deliveries).toHaveLength(2);
    deliveries.forEach((d: { id: string; payload: { id: string } }, i: number) => {
      expect(d.payload.id).toBe(d.id);
      expect(jobs[i]).toEqual({ type: "webhook", payload: { webhookId: ["w1", "w2"][i], deliveryId: d.id }, maxAttempts: 8 });
    });
  });

  it("sends sign-ins, administration and the activity log only to webhooks that name them", async () => {
    const wantsAll = async (action: ActivityAction) => {
      const { client, prisma } = db([]);
      await queueWebhooks(prisma, { id: "ev1", action });
      return client.webhook.findMany.mock.calls[0]![0].where.OR.length === 2;
    };
    for (const action of WEBHOOK_EVENTS) {
      const quiet = ["auth", "admin"].includes(ACTIVITY[action].group) || QUIET_ACTIONS.includes(action);
      expect(inEveryEvent(action), action).toBe(!quiet);
      expect(await wantsAll(action), action).toBe(!quiet);
    }
  });

  it("never reports its own resends, or events it doesn't know", async () => {
    const { client, prisma } = db();
    await queueWebhooks(prisma, { id: "ev1", action: "sent_webhook" });
    await queueWebhooks(prisma, { id: "ev1", action: "toString" });
    expect(client.webhook.findMany).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    const silent = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { client, prisma } = db();
    client.webhook.findMany.mockRejectedValue(new Error("database down"));
    await expect(queueWebhooks(prisma, row)).resolves.toBeUndefined();
    silent.mockRestore();
  });
});

describe("pauses", () => {
  it("grow, and add up to most of a day", () => {
    const pauses = WEBHOOK_PAUSES.map((_, i) => webhookPause(i + 1));
    expect(pauses).toEqual([...pauses].sort((a, b) => a - b));
    expect(pauses[0]).toBe(30_000);
    const hours = pauses.reduce((a, b) => a + b, 0) / 3_600_000;
    expect(hours).toBeGreaterThan(20);
    expect(hours).toBeLessThan(24);
    expect(webhookPause(99)).toBe(pauses.at(-1));
  });
});

describe("delivery", () => {
  const SECRET = "whsec_test";
  let server: Server;
  let url = "";
  let answer: number | "hang" = 200;
  let got: { headers: IncomingHttpHeaders; body: string }[] = [];
  beforeEach(async () => {
    got = [];
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c)).on("end", () => {
        got.push({ headers: req.headers, body });
        if (answer !== "hang") res.writeHead(answer, answer === 302 ? { location: "/x" } : {}).end("private answer");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
    vi.stubEnv("WEBHOOK_ALLOWED_HOSTS", "127.0.0.1");
  });
  afterEach(() => {
    server.closeAllConnections();
    server.close();
  });

  async function attempt(o: { answer?: number | "hang"; attempts?: number; webhook?: object | null } = {}) {
    answer = o.answer ?? 200;
    const update = vi.fn(async (_: { data: Record<string, unknown> }) => ({ count: 1 }));
    const delivery = o.webhook === null ? null : { id: "d1", event: "changed_severity", payload: { version: 1, id: "d1" }, webhook: { url, enabled: true, secret: encryptSecret(SECRET), ...o.webhook } };
    const prisma = { webhookDelivery: { findUnique: async () => delivery, updateMany: update } } as unknown as PrismaClient;
    const job = { attempts: o.attempts ?? 1, maxAttempts: 3, payload: { deliveryId: "d1" } } as unknown as Job;
    const error = await deliverWebhook(prisma, job, 300).then(() => null, (e: Error) => e.message);
    return { error, saved: update.mock.calls[0]?.[0].data };
  }

  it("sends a signed request and records the status", async () => {
    const { error, saved } = await attempt();
    expect(error).toBeNull();
    expect(saved).toMatchObject({ status: "delivered", responseStatus: 200, attempts: 1, error: null });
    const { headers, body } = got[0]!;
    expect(body).toBe('{"version":1,"id":"d1"}');
    expect(headers).toMatchObject({ "content-type": "application/json", "x-flawtrail-event": "changed_severity", "x-flawtrail-delivery": "d1" });
    const timestamp = headers["x-flawtrail-timestamp"] as string;
    expect(Math.abs(Date.now() / 1000 - Number(timestamp))).toBeLessThan(5);
    expect(headers["x-flawtrail-signature"]).toBe(`v1=${createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex")}`);
  });

  it("signs the time as well as the body", () => {
    expect(signWebhook("s", 1, "a")).not.toBe(signWebhook("s", 2, "a"));
    expect(signWebhook("s", 1, "a")).not.toBe(signWebhook("t", 1, "a"));
    expect(signWebhook("key", 1700000000, "{}")).toMatch(/^v1=[0-9a-f]{64}$/);
  });

  it.each([[500, "status 500"], [404, "status 404"], [302, "redirect"], ["hang", "No answer within"]] as const)("tries again after %s, then fails", async (a, text) => {
    const first = await attempt({ answer: a });
    expect(first.error).toContain(text);
    expect(first.saved).toMatchObject({ status: "queued", finishedAt: null });
    const last = await attempt({ answer: a, attempts: 3 });
    expect(last.saved).toMatchObject({ status: "failed", attempts: 3 });
    expect(last.saved!.error).toContain(text);
    expect(JSON.stringify(last.saved)).not.toContain("private answer");
    expect(got).toHaveLength(2);
  });

  it("doesn't send for a webhook that is off or gone", async () => {
    expect((await attempt({ webhook: { enabled: false } })).saved).toMatchObject({ status: "failed" });
    expect((await attempt({ webhook: null })).saved).toBeUndefined();
    expect(got).toHaveLength(0);
  });

  it("gives up at once on an address that isn't allowed, or a secret it can't read", async () => {
    vi.stubEnv("WEBHOOK_ALLOWED_HOSTS", "");
    expect(await attempt({ webhook: { url: "https://127.0.0.1/" } })).toMatchObject({ error: null, saved: { status: "failed", error: expect.stringContaining("internal network") } });
    vi.stubEnv("WEBHOOK_ALLOWED_HOSTS", "127.0.0.1");
    expect(await attempt({ webhook: { secret: "enc:v1:AAAA" } })).toMatchObject({ error: null, saved: { status: "failed", error: expect.stringContaining("signing secret") } });
    expect(got).toHaveLength(0);
  });
});
