import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { connectBrowser, mayLoad, remoteBrowser, whyNotOpened } from "../src/pdf";

describe("what a page being printed may load", () => {
  it.each(["https://flawtrail.example.com/api/assets/1", "data:image/png,x", "blob:https://flawtrail.example.com/1"])("allows %s", (u) => expect(mayLoad(u, "https://flawtrail.example.com")).toBe(true));
  it.each(["https://flawtrail.example.com.evil.example/x", "https://flawtrail.example.com@evil.example/x", "http://flawtrail.example.com/x", "https://flawtrail.example.com:8443/x", "file:///etc/passwd", "nonsense"])("refuses %s", (u) =>
    expect(mayLoad(u, "https://flawtrail.example.com")).toBe(false),
  );
});

describe("the browser", () => {
  it("is a local Chrome in development and a container in production", () => {
    expect(remoteBrowser({ NODE_ENV: "development" })).toBeNull();
    expect(() => remoteBrowser({ NODE_ENV: "production" })).toThrow("No browser");
    expect(remoteBrowser({ NODE_ENV: "production", PUPPETEER_EXECUTABLE_PATH: "/usr/bin/chromium" })).toBeNull();
  });
  it("needs a token in production, and keeps http inside Docker", () => {
    expect(() => remoteBrowser({ NODE_ENV: "production", PUPPETEER_BROWSER_WS_ENDPOINT: "ws://chromium:3000?token=" })).toThrow("BROWSERLESS_TOKEN");
    const url = new URL(remoteBrowser({ NODE_ENV: "production", PUPPETEER_BROWSER_WS_ENDPOINT: "ws://chromium:3000?token=abc" })!);
    expect(url.searchParams.get("token")).toBe("abc");
    expect(url.searchParams.get("launch")).toContain("HttpsUpgrades");
  });
  it("says that a name is only for https", () => {
    const refused = new Error("net::ERR_BLOCKED_BY_CLIENT at http://web:3000/print/1?pt=secret");
    expect(String(whyNotOpened(refused, "http://web:3000"))).toMatch(/"web" over https.*RENDER_ORIGIN/);
    expect(String(whyNotOpened(refused, "http://web:3000"))).not.toContain("secret");
    const away = new Error("net::ERR_CONNECTION_REFUSED");
    expect(whyNotOpened(away, "http://web:3000")).toBe(away);
    expect(whyNotOpened(refused, "https://flawtrail.example.com")).toBe(refused);
  });
  it("is waited for while it starts, but not when it says no", async () => {
    const server = createServer().on("upgrade", (_, socket) => socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n"));
    const listen = (port: number) => new Promise<number>((done) => server.listen(port, "127.0.0.1", () => done((server.address() as AddressInfo).port)));
    const stop = () => new Promise((done) => server.close(done));
    const port = await listen(0);
    await stop();
    const address = `ws://127.0.0.1:${port}?token=secret`;
    await expect(connectBrowser(address, 0)).rejects.toThrow("ECONNREFUSED");
    // It comes back while somebody waits, and answers. Waiting on wouldn't change that answer.
    setTimeout(() => void listen(port), 300);
    const said = await connectBrowser(address, 20_000).catch((e: Error) => e.message);
    await stop();
    expect(said).toContain("401");
    expect(said).not.toContain("secret");
  });
});
