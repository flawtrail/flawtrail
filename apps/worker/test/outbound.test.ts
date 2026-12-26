import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isAllowedHost, isPublicAddress, parseOutboundUrl, postOutbound, resolveOutbound } from "@flawtrail/db";

// Where webhooks may go. An address that slips through here lets whoever can
// edit a webhook reach the network Flawtrail runs in.

const v4 = (address: string) => ({ address, family: 4 });

describe("isPublicAddress", () => {
  it.each([
    "0.0.0.0", "0.1.2.3", "10.0.0.1", "10.255.255.255", "100.64.0.1", "100.100.100.200", "100.127.255.255", "127.0.0.1", "127.255.255.254",
    "169.254.169.254", "169.254.0.1", "168.63.129.16", "172.16.0.1", "172.31.255.255", "192.0.0.192", "192.0.2.1", "192.88.99.1", "192.168.1.1",
    "198.18.0.1", "198.19.255.255", "198.51.100.1", "203.0.113.1", "224.0.0.1", "239.255.255.255", "240.0.0.1", "255.255.255.255",
  ])("refuses IPv4 %s", (a) => expect(isPublicAddress(a)).toBe(false));

  it.each([
    "::", "::1", "0:0:0:0:0:0:0:1", "0000:0000:0000:0000:0000:0000:0000:0001",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:7f00:0001", "::FFFF:10.0.0.1", "::ffff:8.8.8.8", "::ffff:0:127.0.0.1", // mapped, translated
    "::127.0.0.1", "::7f00:1", // compatible
    "64:ff9b::7f00:1", "64:ff9b::169.254.169.254", "64:ff9b:1::a00:1", // NAT64
    "2002:7f00:1::", "2002:a9fe:a9fe::1", // 6to4
    "2001::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", // Teredo
    "2001:db8::1", "3fff::1", "100::1", "5f00::1",
    "fc00::1", "fd00:ec2::254", "fdff:ffff::1", "fe80::1", "febf::1", "fec0::1", "ff02::1", "ff0e::1",
    "fe80::1%eth0", "2606:4700::1111%1",
  ])("refuses IPv6 %s", (a) => expect(isPublicAddress(a)).toBe(false));

  it.each(["", "localhost", "example.com", "1.2.3", "0x7f.0.0.1", "2130706433", "127.1", "[::1]", "8.8.8.8 "])("refuses what isn't an address: %j", (a) => expect(isPublicAddress(a)).toBe(false));

  it.each(["1.1.1.1", "8.8.8.8", "93.184.216.34", "100.63.255.255", "100.128.0.1", "172.15.255.255", "172.32.0.1", "192.167.255.255", "223.255.255.255", "2606:4700:4700::1111", "2A00:1450:400f::200e", "2001:4860:4860::8888"])(
    "allows %s",
    (a) => expect(isPublicAddress(a)).toBe(true),
  );
});

describe("parseOutboundUrl", () => {
  it.each([
    "127.0.0.1", "127.1", "127.0.1", "2130706433", "0x7f000001", "0x7f.0.0.1", "0177.0.0.1", "017700000001", "127.0.0.1.", "%31%32%37.0.0.1", "127。0。0。1", "①②⑦.0.0.1", "0", "10.1", "0xa9fea9fe", "2852039166", "169.254.169.254",
    "[::1]", "[::]", "[0:0:0:0:0:0:0:1]", "[::ffff:127.0.0.1]", "[::ffff:7f00:1]", "[64:ff9b::7f00:1]", "[2002:7f00:1::]", "[fd00:ec2::254]", "[fe80::1]",
  ])("refuses https://%s/", (host) => expect(() => parseOutboundUrl(`https://${host}/hook`, "")).toThrow(/internal network/));

  it.each(["", "example.com/hook", "ftp://example.com", "file:///etc/passwd", "gopher://example.com", "javascript:alert(1)", "https://", "https://[fe80::1%25eth0]/", "https://256.1.1.1/", "https://1.2.3.4.5/"])("refuses %j", (raw) => {
    expect(() => parseOutboundUrl(raw, "")).toThrow();
  });
  it("refuses http and credentials", () => {
    expect(() => parseOutboundUrl("http://example.com/hook", "")).toThrow(/https/);
    expect(() => parseOutboundUrl("https://user@example.com/", "")).toThrow(/passwords/);
    expect(() => parseOutboundUrl("https://:secret@example.com/", "example.com")).toThrow(/passwords/);
    // What looks like the host is the user name.
    expect(() => parseOutboundUrl("https://example.com@127.0.0.1/", "")).toThrow(/passwords/);
  });
  it("accepts an ordinary address", () => {
    expect(parseOutboundUrl(" https://Hooks.Example.com:8443/a?b=c ", "").href).toBe("https://hooks.example.com:8443/a?b=c");
  });
});

describe("isAllowedHost", () => {
  const list = "chat.internal, SIEM.internal:8443,[fd00::5]:9000 ,10.0.0.7";
  it.each(["https://chat.internal/x", "http://chat.internal:3000/", "https://CHAT.internal./", "https://siem.internal:8443/", "http://[fd00:0::5]:9000/", "http://10.0.0.7/", "http://0xa000007/"])("allows %s", (u) => {
    expect(isAllowedHost(new URL(u), list)).toBe(true);
  });
  it.each(["https://siem.internal/", "https://siem.internal:443/", "https://evil.chat.internal/", "https://chat.internal.evil.com/", "https://internal/", "http://[fd00::5]/", "http://10.0.0.70/"])("doesn't allow %s", (u) => {
    expect(isAllowedHost(new URL(u), list)).toBe(false);
  });
  it.each(["", " , ,", "*", "*.internal", "https://chat.internal", "chat.internal/path", "chat.internal:x", "10.0.0.0/8"])("allows nothing for the list %j", (l) => {
    expect(isAllowedHost(new URL("https://chat.internal/"), l)).toBe(false);
    expect(isAllowedHost(new URL("https://10.0.0.0/"), l)).toBe(false);
  });
  it("knows the ports people leave out", () => {
    expect(isAllowedHost(new URL("https://chat.internal/"), "chat.internal:443")).toBe(true);
    expect(isAllowedHost(new URL("http://chat.internal/"), "chat.internal:80")).toBe(true);
    expect(isAllowedHost(new URL("http://chat.internal/"), "chat.internal:443")).toBe(false);
  });
});

describe("resolveOutbound", () => {
  const at = (...found: { address: string; family: number }[]) => resolveOutbound(new URL("https://example.com/"), { allowed: "", resolve: async () => found });
  it("returns the addresses it checked", async () => expect(await at(v4("93.184.216.34"))).toEqual([v4("93.184.216.34")]));
  it("refuses a name that points inside", async () => await expect(at(v4("10.0.0.5"))).rejects.toMatchObject({ permanent: true }));
  it("refuses when only one of several addresses is internal", async () => {
    await expect(at(v4("93.184.216.34"), { address: "::1", family: 6 })).rejects.toMatchObject({ permanent: true });
  });
  it("says when a host doesn't exist, which may be temporary", async () => {
    await expect(at()).rejects.toMatchObject({ message: "The host couldn't be found.", permanent: false });
    const failing = resolveOutbound(new URL("https://example.com/"), { allowed: "", resolve: async () => Promise.reject(new Error("ENOTFOUND 10.0.0.53")) });
    await expect(failing).rejects.toThrow("The host couldn't be found.");
  });
});

describe("postOutbound", () => {
  let server: Server | undefined;
  async function listen(handler: RequestListener) {
    server = createServer(handler);
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return (server.address() as AddressInfo).port;
  }
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = undefined;
  });
  const post = (url: string, o: Partial<Parameters<typeof postOutbound>[1]> = {}) => postOutbound(url, { headers: { "x-test": "1" }, body: '{"a":"æ"}', timeoutMs: 2000, ...o });

  it("connects to the address it checked, asking for it once", async () => {
    let seen = { host: "", body: "", length: "" };
    const port = await listen((req, res) => {
      let body = "";
      req.setEncoding("utf8").on("data", (c) => (body += c)).on("end", () => {
        seen = { host: req.headers.host!, body, length: req.headers["content-length"]! };
        res.writeHead(204).end();
      });
    });
    // The second answer would lead elsewhere; it must never be asked for.
    const resolve = vi.fn(async () => [v4("127.0.0.9")]).mockResolvedValueOnce([v4("127.0.0.1")]);
    expect(await post(`http://rebind.test:${port}/hook`, { allowed: `rebind.test:${port}`, resolve })).toBe(204);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(seen).toEqual({ host: `rebind.test:${port}`, body: '{"a":"æ"}', length: "10" });
  });

  it("never opens a connection for a name that points inside", async () => {
    const hit = vi.fn();
    const port = await listen(hit);
    server!.on("connection", hit);
    await expect(post(`https://rebind.test:${port}/`, { allowed: "", resolve: async () => [v4("127.0.0.1")] })).rejects.toMatchObject({ permanent: true });
    expect(hit).not.toHaveBeenCalled();
  });

  it("doesn't follow a redirect", async () => {
    const paths: string[] = [];
    const port = await listen((req, res) => {
      paths.push(req.url!);
      res.writeHead(307, { location: "/elsewhere" }).end();
    });
    expect(await post(`http://127.0.0.1:${port}/first`, { allowed: "127.0.0.1" })).toBe(307);
    expect(paths).toEqual(["/first"]);
  });

  it("doesn't wait for a receiver that never answers", async () => {
    const port = await listen(() => undefined);
    const started = Date.now();
    await expect(post(`http://127.0.0.1:${port}/`, { allowed: "127.0.0.1", timeoutMs: 200 })).rejects.toThrow("No answer within 0.2 seconds.");
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it("doesn't wait for a name server that never answers", async () => {
    await expect(post("https://slow.test/", { allowed: "", timeoutMs: 200, resolve: () => new Promise(() => undefined) })).rejects.toThrow("No answer within");
  });

  it("closes the connection instead of reading a huge or endless answer", async () => {
    let sent = 0;
    let markClosed = () => {};
    const closed = new Promise<void>((r) => (markClosed = r));
    const port = await listen((req, res) => {
      req.resume();
      res.writeHead(200);
      const chunk = Buffer.alloc(64 * 1024);
      const timer = setInterval(() => {
        sent += chunk.length;
        res.write(chunk);
      }, 1);
      res.on("close", () => {
        clearInterval(timer);
        markClosed();
      });
    });
    expect(await post(`http://127.0.0.1:${port}/`, { allowed: "127.0.0.1" })).toBe(200);
    await closed;
    expect(sent).toBeLessThan(8 * 1024 * 1024);
  });

  it("explains a failure without repeating addresses", async () => {
    const port = await listen(() => undefined);
    await new Promise((r) => server!.close(r));
    const error = await post(`http://closed.test:${port}/`, { allowed: "closed.test", resolve: async () => [v4("127.0.0.1")] }).catch((e: Error) => e);
    expect(String(error)).toBe("OutboundError: The connection was refused.");
  });
});
