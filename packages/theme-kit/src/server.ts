import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Problem } from "./say";

/** The pages, built by build.mjs: beside the program in the package, and in dist/ in the source. */
const PAGES = [new URL("./page/", import.meta.url), new URL("../dist/package/page/", import.meta.url)].map((u) => fileURLToPath(u)).find((p) => existsSync(join(p, "print.html")));

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".json": "application/json; charset=utf-8" };

/** Nothing runs that didn't come with the kit, and nothing is loaded from anywhere else. */
const pageRules = (frames = "'none'") => `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${frames}`;
/** The windows of an editor like VS Code. No website has such an address. */
const EDITOR = "vscode-webview: vscode-file:";
/** A drawing that somebody opens by itself. */
const FILE_RULES = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

export interface Answer {
  status?: number;
  type: string;
  body: string | Buffer;
  /** Saved under this name. */
  name?: string;
}
export const json = (value: unknown, status = 200): Answer => ({ status, type: TYPES[".json"]!, body: JSON.stringify(value) });
export const file = (type: string, body: Buffer, name?: string): Answer => ({ type, body, name });

/** What else there is to a request. */
export interface More {
  /** Goes on for as long as the page is there, instead of an answer. */
  live: (start: (send: (event: string) => void) => () => void) => void;
  /** What a page sent, as JSON. Null when it wasn't that. */
  sent?: unknown;
  /** The key that a program of the same user has (src/mcp/previews.ts). */
  key: string;
}
/** What is asked for below /api/. Undefined when there is nothing there. */
export type Handler = (path: string, query: URLSearchParams, more: More) => Promise<Answer | undefined>;

/** Where a program says its key. No page of another website can send it. */
export const KEY_HEADER = "x-flawtrail-key";
/** Of what a page sends. */
const MOST_SENT = 4 * 1024 * 1024;

export interface Running {
  origin: string;
  port: number;
  close: () => Promise<void>;
}

/** Whether this request comes from this computer's own pages: another website can send some here too. `framed`: isFramed() has said where it comes from. */
export function isOurs(headers: IncomingMessage["headers"], port: number, framed = false): boolean {
  const host = headers.host ?? "";
  // A name of somebody else's that leads to 127.0.0.1 isn't us.
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false;
  const from = headers["sec-fetch-site"];
  if (!framed && from !== undefined && from !== "same-origin" && from !== "none") return false;
  return headers.origin === undefined || headers.origin === `http://${host}`;
}

/** Whether two keys are the same, in a time that says nothing about them. */
export function isKey(said: string, key: string): boolean {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return key !== "" && timingSafeEqual(hash(said), hash(key));
}

/** Whether an editor asks for the first page, to show it in one of its own: with the key that only who started the kit has. */
function isFramed(req: IncomingMessage, url: URL, key: string): boolean {
  return req.method === "GET" && url.pathname === "/" && req.headers["sec-fetch-site"] === "cross-site" && req.headers["sec-fetch-dest"] === "iframe" && isKey(url.searchParams.get("key") ?? "", key);
}

/** The JSON in a request, or null when it isn't that. */
async function sentIn(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size <= MOST_SENT) parts.push(part);
  }
  try {
    return size <= MOST_SENT ? (JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown) : null;
  } catch {
    return null;
  }
}

/** The pages and what they ask for, on this computer only. Without a port it takes any that is free. With a `key`, an editor that has it may show them. Its own pages may send something to the paths in `takes`. */
export async function serve(handler: Handler, wanted = 0, key = "", takes: readonly string[] = []): Promise<Running> {
  if (!PAGES) throw new Problem("The pages of the kit aren't built. Run: pnpm --filter @flawtrail/theme-kit build");
  const open = new Set<ServerResponse>();
  let port = wanted;
  const server = createServer((req, res) => {
    void answer(req, res).catch((e: unknown) => {
      const said = e instanceof Problem;
      if (!said) process.stderr.write(`${(e as Error)?.stack ?? e}\n`);
      if (res.headersSent) return void res.end();
      send(res, json({ message: said ? e.message : "Something went wrong. The terminal says more." }, said ? 422 : 500));
    });
  });

  async function answer(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const framed = isFramed(req, url, key);
    if (!isOurs(req.headers, port, framed)) return void res.writeHead(403).end();
    const sends = req.method === "POST" && takes.includes(url.pathname.slice("/api".length));
    if (!sends && req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();
    // A page always says where it is from when it sends something.
    if (sends && (!req.headers.origin || req.headers["content-type"] !== "application/json")) return void res.writeHead(403).end();
    if (url.pathname.startsWith("/api/")) {
      const live: More["live"] = (start) => {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).write(": here\n\n");
        open.add(res);
        const stop = start((event) => void res.write(`data: ${event}\n\n`));
        res.on("close", () => (open.delete(res), stop()));
      };
      const made = await handler(url.pathname.slice("/api".length), url.searchParams, { live, key: String(req.headers[KEY_HEADER] ?? ""), ...(sends && { sent: await sentIn(req) }) });
      if (made) send(res, made);
      else if (!res.headersSent) send(res, json({ message: "There is nothing here." }, 404));
      return;
    }
    const name = url.pathname === "/" ? "index.html" : url.pathname === "/print" ? "print.html" : url.pathname.slice(1);
    if (!/^(?:index\.html|print\.html|favicon\.svg|files\/[\w.-]+)$/.test(name) || !existsSync(join(PAGES!, name))) return void res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": TYPES[extname(name)] ?? "application/octet-stream", "Content-Security-Policy": pageRules(framed ? EDITOR : undefined), "Cache-Control": name.startsWith("files/") ? "public, max-age=31536000, immutable" : "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin", "Cross-Origin-Opener-Policy": "same-origin" });
    res.end(await readFile(join(PAGES!, name)));
  }

  await listen(server, wanted);
  port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    port,
    close: () =>
      new Promise((done) => {
        for (const r of open) r.end();
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

function send(res: ServerResponse, a: Answer) {
  res.writeHead(a.status ?? 200, {
    "Content-Type": a.type,
    "Content-Security-Policy": FILE_RULES,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    ...(a.name && { "Content-Disposition": `attachment; filename="${a.name.replace(/[^\w. -]/g, "_")}"` }),
  });
  res.end(a.body);
}

/** Browsers open nothing on some ports, such as 6000 and 6667, and this is the highest of them. */
const LAST_REFUSED = 10080;
/** Whether they do on this one, where the server is now: fetch() has the same rule. */
const isRefused = (port: number): Promise<boolean> => fetch(`http://127.0.0.1:${port}/`, { method: "HEAD" }).then(() => false, (e: unknown) => ((e as Error).cause as Error | undefined)?.message === "bad port");

/** On this port, or when that is taken on one of the next. For port 0 on any that is free and that a browser opens. */
async function listen(server: Server, wanted: number): Promise<void> {
  const close = () => new Promise<void>((done) => (server.close(() => done()), server.closeAllConnections()));
  let port = wanted;
  for (let i = 0; ; i++) {
    const taken = await new Promise<NodeJS.ErrnoException | null>((done) => {
      const failed = (e: NodeJS.ErrnoException) => done(e);
      server.once("error", failed);
      server.listen({ port, host: "127.0.0.1", exclusive: true }, () => (server.off("error", failed), done(null)));
    });
    if (taken) {
      if (!["EADDRINUSE", "EACCES"].includes(taken.code ?? "") || i === 20) throw new Problem(`The port ${wanted} can't be used: ${taken.message}`);
    } else if (wanted) {
      if (!(await isRefused(port))) return;
      await close();
      if (port === wanted) throw new Problem(`Browsers refuse to open port ${port}. Choose another one.`);
    } else {
      if ((server.address() as AddressInfo).port > LAST_REFUSED) return;
      await close();
    }
    // Windows can give out low ports one after the other, so the next one is no better.
    port = wanted ? port + 1 : randomInt(LAST_REFUSED + 1, 65536);
  }
}
