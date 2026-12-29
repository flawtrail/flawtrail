import { textsOf } from "@flawtrail/i18n";
import { loadPictures, mayLoad, onPage, openPrintView, painterOn, printPdf, redrawWith } from "@flawtrail/print";
import { wordFile } from "@flawtrail/renderer/docx";
import type { Page } from "puppeteer-core";
import { chrome } from "./chrome";
import { choiceOf, reportIn, type Choice } from "./report";
import type { OwnReport } from "./report-file";
import { SAMPLE_PICTURES } from "./sample-pictures";
import { file, json, serve, type Answer, type Running } from "./server";
import type { WorkingTheme } from "./theme";

// The files of a report in a theme, made as the app makes them: the PDF by Chrome from
// the print view, and the Word file from the same report.

/** A theme with the report it is shown with. */
export interface Shown {
  theme: WorkingTheme;
  own?: OwnReport;
}

/** The report that an address asks for. */
export const choiceFrom = (q: URLSearchParams, own: boolean): Choice => choiceOf({ sample: q.get("sample"), stage: q.get("stage"), lang: q.get("lang") }, own);
export const queryOf = (c: Choice): string => new URLSearchParams({ sample: String(c.sample), stage: c.stage, lang: c.lang }).toString();

/** What a page gets to show a report: the report, and the fixed texts of its language. */
export function reportAnswer({ theme, own }: Shown, choice: Choice): Answer {
  const report = reportIn(theme, choice, own);
  const language = report.meta.language;
  return json({ report, texts: textsOf(language, "reports") ?? null, version: theme.version });
}

/** A picture or font of the theme or the report, at /assets/<id>. */
export function assetAnswer({ theme, own }: Shown, path: string): Answer | undefined {
  const id = /^\/assets\/([\w-]+)$/.exec(path)?.[1] ?? "";
  const found = theme.assets.get(id) ?? own?.pictures.get(id);
  if (found) return file(found.type, found.data);
  const sample = SAMPLE_PICTURES.find((p) => p.id === id);
  return sample && file("image/svg+xml", Buffer.from(sample.svg));
}

/** Something that makes files, with a server of its own for the print view. */
export interface Maker {
  /** Works on the laid out pages of this report. */
  onPages: <T>(shown: Shown, choice: Choice, work: (page: Page, pages: number) => Promise<T>, options?: { before?: (page: Page) => void | Promise<void>; /** Each element says which line of the theme it came from. */ trace?: boolean }) => Promise<T>;
  pdf: (shown: Shown, choice: Choice) => Promise<{ file: Buffer; pages: number }>;
  /** `took` hears which file each picture became. */
  word: (shown: Shown, choice: Choice, took?: (src: string, data: Uint8Array) => void) => Promise<Buffer>;
  close: () => Promise<void>;
}

export async function maker(): Promise<Maker> {
  // Each job shows its own state of the theme, also when a file is saved meanwhile.
  const jobs = new Map<string, Shown>();
  let next = 0;
  const server: Running = await serve(async (path, query) => {
    const shown = jobs.get(query.get("job") ?? "");
    if (!shown) return undefined;
    return path === "/report" ? reportAnswer(shown, choiceFrom(query, !!shown.own)) : assetAnswer(shown, path);
  });
  const during = async <T>(shown: Shown, work: (job: string) => Promise<T>): Promise<T> => {
    const job = `job${++next}`;
    jobs.set(job, shown);
    try {
      return await work(job);
    } finally {
      jobs.delete(job);
    }
  };
  const onPages: Maker["onPages"] = (shown, choice, work, { before, trace } = {}) =>
    during(shown, async (job) =>
      onPage(await chrome(), (url) => mayLoad(url, server.origin), async (page) => {
        await before?.(page);
        const pages = await openPrintView(page, `${server.origin}/print?job=${job}&${queryOf(choice)}${trace ? "&trace=1" : ""}`);
        return work(page, pages);
      }),
    );
  return {
    onPages,
    pdf: (shown, choice) => onPages(shown, choice, async (page, pages) => ({ file: await printPdf(page), pages })),
    word: (shown, choice, took) =>
      during(shown, async (job) => {
        const report = reportIn(shown.theme, choice, shown.own);
        const redraw = redrawWith(async (work) => onPage(await chrome(), () => false, async (page) => work(await painterOn(page))));
        // The loader only takes addresses of uploads, as it does in the app.
        const bytes = await wordFile(report, {
          assetUrl: (id) => `/api/assets/${encodeURIComponent(id)}?job=${job}`,
          pictures: async (sources) => {
            const pictures = await loadPictures(sources, server.origin, redraw);
            if (took) for (const [src, p] of pictures) took(src, p.data);
            return pictures;
          },
        });
        return Buffer.from(bytes);
      }),
    close: () => server.close(),
  };
}
