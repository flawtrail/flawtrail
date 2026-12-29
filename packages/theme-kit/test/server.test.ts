import { request } from "node:http";
import { createServer, Server } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { findChrome } from "../src/chrome";
import { isOurs, json, serve, type Running } from "../src/server";

let server: Running;
beforeAll(async () => {
  server = await serve((path) => Promise.resolve(path === "/state" ? json({ here: true }) : undefined));
});
afterAll(() => server.close());

/** fetch() doesn't let a test choose its Host. */
const ask = (path: string, headers: Record<string, string> = {}, method = "GET", port = server.port) =>
  new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((done, failed) => {
    const r = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      let body = "";
      res.on("data", (d) => (body += String(d)));
      res.on("end", () => done({ status: res.statusCode!, headers: res.headers, body }));
    });
    r.on("error", failed);
    r.end();
  });

/** This port, or the first one after it that nothing uses. */
const freePort = (port: number): Promise<number> =>
  new Promise((done) => {
    const s = createServer();
    s.once("error", () => done(freePort(port + 1)));
    s.listen(port, "127.0.0.1", () => s.close(() => done(port)));
  });

describe("the server of the pages", () => {
  it("answers this computer, and lets nothing of a theme run", async () => {
    const page = await ask("/");
    expect(page.status).toBe(200);
    expect(page.headers["content-security-policy"]).toMatch(/default-src 'none'; script-src 'self';.*frame-ancestors 'none'/);
    expect(await ask("/api/state")).toMatchObject({ status: 200, body: '{"here":true}' });
    expect(page.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it.each([
    ["another name for this computer", { Host: "evil.example" }],
    ["that name with the right port", { Host: "evil.example:PORT" }],
    ["another website", { Origin: "https://evil.example" }],
    ["another website, asked without saying so", { "Sec-Fetch-Site": "cross-site" }],
    ["another program's page on this computer", { "Sec-Fetch-Site": "same-site" }],
  ])("refuses %s", async (_, headers) => {
    const said = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, v.replace("PORT", String(server.port))]));
    expect((await ask("/api/state", said)).status).toBe(403);
  });

  it("gives its own files and no others", async () => {
    for (const path of ["/../package.json", "/files/../../cli.js", "/files", "/nothing", "/api/nothing"]) expect((await ask(path)).status, path).toBe(404);
    expect((await ask("/api/state", {}, "POST")).status).toBe(405);
  });

  it("takes the next port when one is taken", async () => {
    const other = await serve(() => Promise.resolve(undefined), server.port);
    expect(other.port).toBeGreaterThan(server.port);
    await other.close();
  });

  it("takes a port that browsers open when it can choose", async () => {
    const low = await freePort(8100);
    const real = Server.prototype.listen as (this: Server, o: { port: number }, done: () => void) => Server;
    const given = vi.spyOn(Server.prototype, "listen").mockImplementation(function (this: Server, ...args: unknown[]) {
      const [o, done] = args as [{ port: number }, () => void];
      return real.call(this, { ...o, port: o.port || low }, done);
    });
    const other = await serve(() => Promise.resolve(undefined)).finally(() => given.mockRestore());
    expect(other.port).toBeGreaterThan(10080);
    expect((await fetch(`${other.origin}/`)).status).toBe(200);
    // It has let go of the first one.
    expect(await freePort(low)).toBe(low);
    await other.close();
  });

  it("says so when browsers open nothing on the port somebody chose", async () => {
    const refused = await freePort(6665);
    expect(refused).toBeLessThanOrEqual(6669);
    await expect(serve(() => Promise.resolve(undefined), refused)).rejects.toThrow(`Browsers refuse to open port ${refused}. Choose another one.`);
    expect(await freePort(refused)).toBe(refused);
  });

  it("knows its own pages by either name", () => {
    expect(isOurs({ host: "localhost:4460", origin: "http://localhost:4460", "sec-fetch-site": "same-origin" }, 4460)).toBe(true);
    expect(isOurs({ host: "localhost:4460", origin: "http://127.0.0.1:4460" }, 4460)).toBe(false);
  });
});

describe("the page in an editor", () => {
  const KEY = "0123456789abcdef0123456789abcdef";
  const editor = { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Dest": "iframe" };
  const rules = (r: { headers: Record<string, unknown> }) => String(r.headers["content-security-policy"]);
  let withKey: Running;
  beforeAll(async () => {
    withKey = await serve(() => Promise.resolve(json({ here: true })), 0, KEY);
  });
  afterAll(() => withKey.close());
  const there = (path: string, headers: Record<string, string>, method?: string) => ask(path, headers, method, withKey.port);

  it("is shown to who has the key, and only that answer can be shown there", async () => {
    const page = await there(`/?key=${KEY}`, editor);
    expect(page).toMatchObject({ status: 200, body: expect.stringContaining('<div id="app">') });
    expect(rules(page)).toMatch(/default-src 'none'; .*frame-ancestors vscode-webview: vscode-file:$/);
    // The key isn't sent on to anything the page asks for.
    expect(page.headers["referrer-policy"]).toBe("no-referrer");
    for (const path of ["/", `/?key=${KEY}`, "/print"]) expect(rules(await there(path, { "Sec-Fetch-Site": "none", "Sec-Fetch-Dest": "document" })), path).toMatch(/frame-ancestors 'none'$/);
    expect((await there("/api/state", { "Sec-Fetch-Site": "same-origin" })).status).toBe(200);
  });

  it.each<[string, string, Record<string, string>, string?]>([
    ["no key", "/", editor],
    ["an empty key", "/?key=", editor],
    ["a wrong key", `/?key=${KEY.replace("0", "1")}`, editor],
    ["the start of the key", `/?key=${KEY.slice(0, 8)}`, editor],
    ["the key, for something else than the page", `/api/state?key=${KEY}`, editor],
    ["the key, for the print view", `/print?key=${KEY}`, editor],
    ["the key, not in a frame", `/?key=${KEY}`, { ...editor, "Sec-Fetch-Dest": "document" }],
    ["the key, and not to read", `/?key=${KEY}`, editor, "POST"],
    ["the key, under another name for this computer", `/?key=${KEY}`, { ...editor, Host: "evil.example" }],
    ["the key, from another website that says so", `/?key=${KEY}`, { ...editor, Origin: "https://evil.example" }],
  ])("is refused with %s", async (_, path, headers, method) => {
    expect((await there(path, headers, method)).status).toBe(403);
  });

  it("isn't there when nobody asked for it", async () => {
    for (const path of ["/", "/?key=", `/?key=${KEY}`]) expect((await ask(path, editor)).status, path).toBe(403);
  });
});

describe("the browser it uses", () => {
  const on = (...there: string[]) => (p: unknown) => there.includes(String(p).replaceAll("\\", "/"));
  it("is the one somebody chose, or one that is installed", () => {
    expect(findChrome({ CHROME_PATH: "/opt/chrome" }, "linux", on("/opt/chrome", "/usr/bin/chromium"))).toBe("/opt/chrome");
    expect(findChrome({ PATH: "/bin" }, "linux", on("/usr/bin/chromium")).replaceAll("\\", "/")).toBe("/usr/bin/chromium");
    expect(findChrome({}, "darwin", on("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"))).toContain("Microsoft Edge");
    expect(findChrome({ PROGRAMFILES: "C:/Program Files" }, "win32", on("C:/Program Files/Google/Chrome/Application/chrome.exe"))).toContain("chrome.exe");
  });
  it("says what to do when there is none", () => {
    expect(() => findChrome({}, "linux", () => false)).toThrow(/Install one of them, or set CHROME_PATH/);
    expect(() => findChrome({ CHROME_PATH: "/gone" }, "linux", on("/usr/bin/chromium"))).toThrow(/CHROME_PATH says \/gone, and there is nothing there/);
  });
});
