import type { Browser, Page } from "puppeteer-core";

/** How Chrome is started, wherever it runs. */
export const BROWSER_ARGS = [
  "--font-render-hinting=none",
  // Chrome rewrites http:// to https:// for any host but localhost. Inside
  // Docker the app is http://flawtrail-web:3000, which speaks no TLS.
  "--disable-features=HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstModeIncognito",
];

/** Does a part of the work, and can measure how long it takes. */
export type Step = <T>(name: string, run: () => Promise<T>) => Promise<T>;
export const untimed: Step = (_, run) => run();

/** Whether a page being printed may load this. Compares origins: "https://flawtrail.example.evil.com" starts like ours. */
export function mayLoad(url: string, origin: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "data:" || u.protocol === "blob:" || u.origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

/** Does something in a page of its own, which only loads what it may. */
export async function onPage<T>(browser: Browser, may: (url: string) => boolean, work: (page: Page) => Promise<T>): Promise<T> {
  const page = await browser.newPage();
  try {
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      if (may(req.url())) void req.continue();
      else void req.abort("blockedbyclient");
    });
    return await work(page);
  } finally {
    await page.close().catch(() => undefined);
  }
}
