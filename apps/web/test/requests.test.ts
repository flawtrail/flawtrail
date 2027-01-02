import { readdirSync, readFileSync } from "node:fs";
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import * as clientIpModule from "../server/utils/client-ip";
import { REQUEST_MAX, sameSet } from "../server/utils/validate";

type Event = Parameters<typeof clientIpModule.clientIp>[0];

// What Nitro offers everywhere, as far as these need it.
const { clientIp, countedAddress, proxiesInFront } = clientIpModule;
const nitro = {
  createError: (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o),
  defineEventHandler: <T>(fn: T) => fn,
  getHeader: (e: Event, name: string) => e.node.req.headers[name],
  getRequestIP: (e: Event) => e.node.req.socket.remoteAddress,
  setResponseHeader: (e: Event, name: string, value: string) => e.node.res.setHeader(name, value),
};
for (const [name, fn] of Object.entries({ ...nitro, ...clientIpModule })) vi.stubGlobal(name, fn);
afterEach(() => vi.unstubAllEnvs());

const from = (peer: string, forwarded?: string) => ({ node: { req: { headers: { "x-forwarded-for": forwarded }, socket: { remoteAddress: peer } } } }) as unknown as Event;

describe("who asks", () => {
  it("is whoever connects, unless a proxy is known to stand in front", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(clientIp(from("::ffff:203.0.113.9"))).toBe("203.0.113.9");
    expect(clientIp(from("172.18.0.1", "198.51.100.7"))).toBe("172.18.0.1");
    // Said once, so that whoever runs it finds out before everybody is locked out.
    clientIp(from("172.18.0.1", "198.51.100.7"));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain("TRUST_PROXY");
    warn.mockRestore();
  });
  it("is the address our own proxy added, not what the caller wrote before it", () => {
    vi.stubEnv("TRUST_PROXY", "true");
    expect(clientIp(from("172.18.0.1", "1.2.3.4, 198.51.100.7"))).toBe("198.51.100.7");
    expect(clientIp(from("172.18.0.1", "198.51.100.7:51234"))).toBe("198.51.100.7");
    expect(clientIp(from("172.18.0.1", "[2001:db8::7]:443"))).toBe("2001:db8::7");
    expect(clientIp(from("172.18.0.1", "not an address"))).toBeNull();
    expect(clientIp(from("172.18.0.1"))).toBe("172.18.0.1");
    vi.stubEnv("TRUST_PROXY", "2");
    expect(clientIp(from("172.18.0.1", "1.2.3.4, 198.51.100.7, 10.0.0.2"))).toBe("198.51.100.7");
    // Past the first proxy: it can only be somebody inside.
    expect(clientIp(from("172.18.0.1", "198.51.100.7"))).toBe("172.18.0.1");
  });
  it.each([["true", 1], ["1", 1], ["3", 3], ["false", 0], ["", 0], ["-1", 0], ["yes", 0]])("reads TRUST_PROXY=%s", (v, n) => {
    vi.stubEnv("TRUST_PROXY", v);
    expect(proxiesInFront()).toBe(n);
  });
  it("counts a whole IPv6 network as one", () => {
    expect(countedAddress("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(countedAddress("2001:DB8:1:2::9")).toBe("2001:db8:1:2::/64");
    expect(countedAddress("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(countedAddress("::1")).toBe("0:0:0:0::/64");
    expect(countedAddress("2001:0db8:0001:0003::9")).toBe("2001:db8:1:3::/64");
    expect(countedAddress("203.0.113.9")).toBe("203.0.113.9");
    expect(countedAddress(null)).toBe("?");
  });
});

describe("how often somebody may try", () => {
  // What is counted in the database is in servers.test.ts. A limit nobody waits for refuses nobody.
  const server = join(import.meta.dirname, "../server");
  const files = readdirSync(server, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.endsWith("rate-limit.ts"));
  it("is waited for wherever it is asked", () => {
    const calls = files.flatMap((f) => [...readFileSync(join(server, f), "utf8").matchAll(/.*\b(?:throttle|throttleKey|resetThrottle|takeBack)\(.*/g)].map(([line]) => `${f}: ${line.trim()}`));
    expect(calls.length).toBeGreaterThan(40);
    expect(calls.filter((c) => !/await (?:throttle|throttleKey|resetThrottle|takeBack)\(|await Promise\.all\(/.test(c))).toEqual([]);
  });
});

describe("how much a request may send", () => {
  let server: Server;
  let port = 0;
  beforeAll(async () => {
    const check = (await import("../server/middleware/02.body-size")).default as unknown as (e: Event) => Promise<void>;
    server = createServer(async (req: IncomingMessage & { rawBody?: Buffer }, res: ServerResponse) => {
      try {
        await check({ method: req.method, path: req.url, node: { req, res } } as unknown as Event);
        let size = req.rawBody?.length ?? 0;
        if (!req.rawBody) for await (const part of req) size += (part as Buffer).length;
        res.end(String(size));
      } catch (e) {
        const no = e as { statusCode?: number; statusMessage?: string };
        res.statusCode = no.statusCode ?? 500;
        res.end(no.statusMessage);
      }
    }).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  /** Sends `size` bytes, saying how many or not. */
  const send = (path: string, size: number, declare: boolean) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request({ port, host: "127.0.0.1", path, method: "POST", headers: { "content-type": "text/plain", ...(declare && { "content-length": size }) } }, (res) => {
        let body = "";
        res.on("data", (d) => (body += d));
        res.on("end", () => resolve({ status: res.statusCode!, body }));
      });
      req.on("error", reject);
      const part = Buffer.alloc(16 * 1024, "a");
      let left = size;
      const next = () => {
        while (left > 0) {
          const chunk = part.subarray(0, Math.min(left, part.length));
          left -= chunk.length;
          if (!req.write(chunk)) return void req.once("drain", next);
        }
        req.end();
      };
      next();
    });

  it("takes little from people it doesn't know yet", async () => {
    expect((await send("/api/auth/login", 2000, true)).body).toContain("2000");
    expect((await send("/api/auth/login", 65_000 + 1000, true)).status).toBe(413);
    expect((await send("/api/plugins/hooks/jira/closed/x", 900_000, true)).status).toBe(200);
    expect((await send("/api/plugins/hooks/jira/closed/x", 1_100_000, true)).status).toBe(413);
  });
  it("takes a file, and a request that doesn't say how long it is", async () => {
    expect((await send("/api/assets", 5_000_000, true)).body).toContain("5000000");
    expect((await send("/api/plugins/hooks/jira/closed/x", 300_000, false)).body).toContain("300000");
    expect((await send("/api/auth/login", 0, false)).status).toBe(200);
  });
  it("says how much it can be", async () => {
    expect(await send("/api/inventory/import/files?name=scan.xml.gz", REQUEST_MAX + 1, true)).toEqual({ status: 413, body: "The request is too large (max 45 MB)." });
    expect((await send("/api/inventory/import/files?name=scan.xml.gz", REQUEST_MAX, true)).body).toBe(String(REQUEST_MAX));
  });
  it("says what is missing when a large one doesn't say how long it is", async () => {
    // One byte too many: all of it is on its way before the answer.
    const r = await send("/api/v1/engagements/x/imports", 1024 * 1024 + 1, false);
    expect(r).toEqual({ status: 413, body: expect.stringContaining("Content-Length") });
  });
  it("stops one that goes on and on", async () => {
    // The answer, or a closed connection when it was still sending.
    const r = await send("/api/auth/login", 3_000_000, false).catch((e: NodeJS.ErrnoException) => ({ status: /ECONNRESET|EPIPE|ECONNABORTED/.test(e.code ?? "") ? 413 : 0 }));
    expect(r.status).toBe(413);
  });
});

it("compares two lists whatever their order", () => {
  expect(sameSet(["a", "b"], ["b", "a"])).toBe(true);
  expect(sameSet(["a"], ["a", "b"])).toBe(false);
  expect(sameSet(["a", "c"], ["a", "b"])).toBe(false);
  expect(sameSet([], [])).toBe(true);
});
