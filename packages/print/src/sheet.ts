import type { Page } from "puppeteer-core";

// Pictures of the pages in a print view that is open (openPrintView), for people and
// agents who have to see what a report looks like without opening a PDF.

const PAGES = ".sk-print .sk-paged > .sk-page";
const GAP = 24;
/** Room for the number under a page. */
const LABEL = 26;

export interface SheetOptions {
  /** How many pages beside each other. */
  columns?: number;
  /** How wide a page is in the picture, in pixels. */
  pageWidth?: number;
  /** The first page on it, from 1. */
  from?: number;
  /** The most pages on it. Chrome draws nothing higher than 16 384 pixels. */
  most?: number;
}
export interface ContactSheet {
  /** A PNG. */
  data: Buffer;
  /** How many pages the report has. */
  pages: number;
  /** The pages on this sheet, from 1. */
  from: number;
  to: number;
}

/** The pages beside each other in one picture, each with its place in the report under it. */
export async function contactSheet(page: Page, { columns = 6, pageWidth = 300, from = 1, most = 48 }: SheetOptions = {}): Promise<ContactSheet> {
  const sheet = await page.evaluate(
    (selector, o) => {
      const all = Array.from(document.querySelectorAll<HTMLElement>(selector));
      const shown = all.slice(o.from - 1, o.from - 1 + o.most);
      const sizes = shown.map((p) => p.getBoundingClientRect());
      const style = document.createElement("style");
      const box = document.createElement("div");
      box.id = "flawtrail-sheet";
      // Scaled as they are: at another size their lines would break elsewhere.
      let bottom = 0, top = o.gap;
      const rules = shown.map((p, i) => {
        const { width, height } = sizes[i]!;
        const column = i % o.columns;
        if (!column && i) top = bottom + o.gap;
        const left = o.gap + column * (o.pageWidth + o.gap);
        const scale = o.pageWidth / width;
        bottom = Math.max(column ? bottom : 0, top + height * scale + o.label);
        const label = document.createElement("span");
        label.textContent = String(o.from + i);
        label.style.cssText = `position:absolute;left:${left}px;top:${top + height * scale + 6}px;width:${o.pageWidth}px;text-align:center;font:600 13px/18px system-ui,sans-serif;color:#39474d`;
        box.append(label);
        return `:nth-child(${o.from + i}){position:absolute!important;left:${left}px!important;top:${top}px!important;margin:0!important;transform:scale(${scale});transform-origin:0 0}`;
      });
      const [width, height] = [o.gap + Math.min(o.columns, Math.max(1, shown.length)) * (o.pageWidth + o.gap), Math.ceil(bottom + o.gap)];
      const pages = selector.replace(".sk-print ", "");
      style.textContent = `html,body{margin:0!important;background:#e9ecec!important}.sk-print,.sk-print .sk-hold,.sk-print .sk-doc{position:static!important;margin:0!important;padding:0!important}#flawtrail-sheet{position:absolute;inset:0;pointer-events:none}body{position:relative;width:${width}px;height:${height}px;overflow:hidden}${pages}:not(${shown.map((_, i) => `:nth-child(${o.from + i})`).join(",")}){display:none!important}${rules.map((r) => pages + r).join("")}`;
      box.append(style);
      document.body.append(box);
      return { pages: all.length, shown: shown.length, width, height };
    },
    PAGES,
    { columns, pageWidth, from, most, gap: GAP, label: LABEL },
  );
  if (!sheet.shown) throw new Error(`There is no page ${from}. The report has ${sheet.pages}.`);
  try {
    const data = await page.screenshot({ type: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: sheet.width, height: sheet.height } });
    return { data: Buffer.from(data), pages: sheet.pages, from, to: from + sheet.shown - 1 };
  } finally {
    await page.evaluate(() => document.getElementById("flawtrail-sheet")?.remove());
  }
}

/** One page as a PNG, from 1. `scale` 2 is 192 dots to an inch. */
export async function pagePicture(page: Page, number: number, scale = 2): Promise<Buffer> {
  const clip = await page.evaluate(
    (selector, i) => {
      const r = document.querySelectorAll(selector)[i]?.getBoundingClientRect();
      return r && { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
    },
    PAGES,
    number - 1,
  );
  if (!clip) throw new Error(`There is no page ${number}.`);
  return Buffer.from(await page.screenshot({ type: "png", captureBeyondViewport: true, clip: { ...clip, scale } }));
}
