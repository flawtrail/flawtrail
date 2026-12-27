import { existsSync } from "node:fs";
import { CheckError, checkHttp } from "@flawtrail/db";
import { step } from "@flawtrail/telemetry";
import puppeteer, { type Browser, type Page } from "puppeteer";
import { log } from "./log";

// Chrome renders content that testers, agents and theme authors wrote, so in
// production it runs in a container of its own (browserless): no database, no
// uploads, no secrets, no internet. In development the worker starts a local
// Chrome instead. Either way a page may only talk to the Flawtrail origin: no
// external fonts, images or scripts can reach a rendered document (or leak
// from it).

const ARGS = [
  "--font-render-hinting=none",
  // Chrome rewrites http:// to https:// for any host but localhost. Inside
  // Docker the app is http://flawtrail-web:3000, which speaks no TLS.
  "--disable-features=HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstModeIncognito",
];
/** What a render may take. Hundreds of screenshots are drawn again before the pages are laid out. */
const LIMITS_MS = { load: 90_000, layOut: 150_000, print: 120_000 };
/** The browser container has the same number in docker-compose.yml and the Helm chart. */
const SESSION_MS = LIMITS_MS.load + LIMITS_MS.layOut + LIMITS_MS.print;

/** Whether a page being printed may load this. Compares origins: "https://flawtrail.example.evil.com" starts like ours. */
export function mayLoad(url: string, origin: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "data:" || u.protocol === "blob:" || u.origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

/** The address of the browser container with our launch flags, or null for a local Chrome. Throws when it is set up unsafely. */
export function remoteBrowser(env: NodeJS.ProcessEnv = process.env): string | null {
  const endpoint = env.PUPPETEER_BROWSER_WS_ENDPOINT?.trim();
  if (!endpoint) {
    if (env.NODE_ENV === "production" && !env.PUPPETEER_EXECUTABLE_PATH)
      throw new Error("No browser to render PDFs with. Set PUPPETEER_BROWSER_WS_ENDPOINT to a browserless container (see docker-compose.yml).");
    return null;
  }
  const url = new URL(endpoint);
  if (env.NODE_ENV === "production" && !url.searchParams.get("token")) throw new Error("The browser container needs a token. Set BROWSERLESS_TOKEN in .env (openssl rand -hex 32).");
  if (!url.searchParams.has("launch")) url.searchParams.set("launch", JSON.stringify({ args: ARGS }));
  if (!url.searchParams.has("timeout")) url.searchParams.set("timeout", String(SESSION_MS));
  return url.toString();
}

/** Whether PDFs could be rendered now: the container answers, or a local Chrome is installed. */
export async function checkBrowser(): Promise<void> {
  const endpoint = remoteBrowser();
  if (!endpoint) {
    const path = process.env.PUPPETEER_EXECUTABLE_PATH || (await puppeteer.executablePath());
    if (!existsSync(path)) throw new CheckError("No Chrome is installed where the worker runs.");
    return;
  }
  const url = new URL(endpoint);
  const health = new URL("/active", `${url.protocol === "wss:" ? "https" : "http"}://${url.host}`);
  health.searchParams.set("token", url.searchParams.get("token") ?? "");
  await checkHttp(health);
}

let local: Promise<Browser> | null = null;

function launch(): Promise<Browser> {
  const start = (...more: string[]) =>
    puppeteer.launch({ headless: true, executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined, args: [...ARGS, "--disable-dev-shm-usage", "--disable-gpu", ...more] });
  const b = start().catch((e: unknown) => {
    // As root, and on some Linux systems, Chrome can't shut its pages in and doesn't start.
    if (!/sandbox/i.test(String(e))) throw e;
    log.error("this computer doesn't let chrome use its sandbox, so it runs without. Docker has a container of its own for it");
    return start("--no-sandbox");
  });
  b.then((br) =>
    br.on("disconnected", () => {
      log.error("chrome disconnected");
      local = null;
    }),
  ).catch(() => (local = null));
  return b;
}

/** What a connection says when the container isn't there, or full. A wrong token isn't in it. */
const AWAY = /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ETIMEDOUT|socket hang up|server response: (?:429|50\d)/;

/** Connects to the browser container. While that is starting again, which an update does, the report waits for it. */
export async function connectBrowser(endpoint: string, patience = 60_000): Promise<Browser> {
  const until = Date.now() + patience;
  for (;;) {
    try {
      return await puppeteer.connect({ browserWSEndpoint: endpoint });
    } catch (e) {
      const text = String((e as Error)?.message || (e as { error?: Error })?.error?.message || "no answer");
      if (!AWAY.test(text) || Date.now() >= until) {
        // Puppeteer's error can hold the address, token included.
        throw new Error(`The browser container didn't accept the connection: ${text.replace(/wss?:\/\/\S+/g, "(address)").replace(/token=[^&\s]+/g, "token=…")}`);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

/**
 * A browser for one render. A container session is used once and thrown away,
 * so no report meets what another left behind. A local Chrome is shared, and
 * restarted if it dies.
 */
async function acquire(): Promise<{ browser: Browser; release: () => Promise<void> }> {
  const endpoint = remoteBrowser();
  if (!endpoint) return { browser: await (local ??= launch()), release: async () => undefined };
  const browser = await connectBrowser(endpoint);
  return { browser, release: () => browser.close().catch(() => undefined) };
}

export async function closeBrowser() {
  const b = local;
  local = null;
  if (b) await (await b).close().catch(() => undefined);
}

/**
 * Chrome has a list of endings on the internet that are only for https, and a server on
 * your own network can be called that: "app" or "web". The https it makes of the address
 * isn't ours any more, so it is refused, and what it says about that helps nobody.
 */
export function whyNotOpened(e: unknown, origin: string): unknown {
  const { protocol, hostname } = new URL(origin);
  if (protocol !== "http:" || !String(e).includes("ERR_BLOCKED_BY_CLIENT")) return e;
  return new Error(`Chrome only opens "${hostname}" over https, because names that end like that are for https on the internet. Give the app another name on your network, and set RENDER_ORIGIN to it.`);
}

/** Does something in a page of its own, which only loads what it may. */
export async function withPage<T>(may: (url: string) => boolean, work: (page: Page) => Promise<T>): Promise<T> {
  const { browser, release } = await step("open the browser", {}, acquire);
  let page: Page | undefined;
  try {
    page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      if (may(req.url())) void req.continue();
      else void req.abort("blockedbyclient");
    });
    return await work(page);
  } finally {
    await page?.close().catch(() => undefined);
    await release();
  }
}

export const UNREAD_PICTURE = "Not every picture in the report could be read from the file storage.";

export function renderPdf(url: string, origin: string): Promise<{ file: Buffer; pages: number }> {
  return withPage((to) => mayLoad(to, origin), async (page) => {
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    // Without one of its pictures a report still looks finished. So when the storage fails, so does the PDF, and it is tried again.
    let unread = false;
    page.on("response", (r) => {
      if (r.status() >= 500 && new URL(r.url()).pathname.startsWith("/api/assets/")) unread = true;
    });
    await page.setViewport({ width: 1240, height: 1754 });
    const res = await step("load the report", {}, () =>
      page.goto(url, { waitUntil: "load", timeout: LIMITS_MS.load }).catch((e: unknown) => {
        throw whyNotOpened(e, origin);
      }),
    );
    if (!res || !res.ok()) throw new Error(`The print view answered ${res?.status() ?? "nothing"}.`);
    const handle = await step("lay out the pages", {}, () =>
      page.waitForFunction(
        () => {
          const w = window as unknown as { __FLAWTRAIL_READY?: { pages: number }; __FLAWTRAIL_ERROR?: string };
          return w.__FLAWTRAIL_READY ?? (w.__FLAWTRAIL_ERROR ? { error: w.__FLAWTRAIL_ERROR } : false);
        },
        { timeout: LIMITS_MS.layOut, polling: 100 },
      ),
    );
    const state = (await handle.jsonValue()) as { pages?: number; error?: string };
    if (state.error) throw new Error(`Layout failed: ${state.error}`);
    if (unread) throw new Error(UNREAD_PICTURE);
    const pdf = await step("print", {}, () => page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, tagged: true, outline: true, timeout: LIMITS_MS.print }));
    return { file: Buffer.from(pdf), pages: state.pages ?? 0 };
  });
}
