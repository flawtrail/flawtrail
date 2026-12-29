import type { Page } from "puppeteer-core";
import { untimed, type Step } from "./page";

/** What a render may take. Hundreds of screenshots are drawn again before the pages are laid out. */
export const LIMITS_MS = { load: 90_000, layOut: 150_000, print: 120_000 };

export const UNREAD_PICTURE = "Not every picture in the report could be read from the file storage.";

/** Opens a print view (PrintView.vue in the renderer) and waits until its pages are laid out. Returns how many there are. */
export async function openPrintView(page: Page, url: string, { step = untimed, notOpened = (e) => e }: { step?: Step; /** What to say when it can't be opened. */ notOpened?: (e: unknown) => unknown } = {}): Promise<number> {
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  // Without one of its pictures a report still looks finished. So when the storage fails, so does the PDF, and it is tried again.
  let unread = false;
  page.on("response", (r) => {
    if (r.status() >= 500 && new URL(r.url()).pathname.startsWith("/api/assets/")) unread = true;
  });
  await page.setViewport({ width: 1240, height: 1754 });
  const res = await step("load the report", () =>
    page.goto(url, { waitUntil: "load", timeout: LIMITS_MS.load }).catch((e: unknown) => {
      throw notOpened(e);
    }),
  );
  if (!res || !res.ok()) throw new Error(`The print view answered ${res?.status() ?? "nothing"}.`);
  const handle = await step("lay out the pages", () =>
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
  return state.pages ?? 0;
}

/** The PDF of the print view that is open. */
export async function printPdf(page: Page, step: Step = untimed): Promise<Buffer> {
  return Buffer.from(await step("print", () => page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, tagged: true, outline: true, timeout: LIMITS_MS.print })));
}
