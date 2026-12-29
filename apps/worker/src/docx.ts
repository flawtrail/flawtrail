import { loadPictures, redrawWith } from "@flawtrail/print";
import { wordFile, type PrintedReport } from "@flawtrail/renderer/docx";
import { step } from "@flawtrail/telemetry";
import { withPainter } from "./pictures";

// The Word file of a report. It is made from what the web app gives the print
// view for the same token, so the same rules decide what is in it as in the
// PDF. Its pictures come from there too, and from nowhere else.

const TIMEOUT_MS = 90_000;

/** `id`: of the engagement, or with ?theme=1 of the theme, as in the print view. */
export async function renderDocx(origin: string, id: string, query: URLSearchParams): Promise<{ file: Buffer }> {
  const res = await step("load the report", {}, () => fetch(`${origin}/api/print/${query.has("theme") ? "theme/" : ""}${encodeURIComponent(id)}?${query}`, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) }));
  if (!res.ok) throw new Error(`The report answered ${res.status}.`);
  const report = (await res.json()) as PrintedReport;
  const delivered = report.versions.find((v) => String(v.number) === query.get("v"));
  const file = await step("write the file", {}, () =>
    wordFile(report, {
      assetUrl: (id) => `/api/assets/${encodeURIComponent(id)}?pt=${encodeURIComponent(query.get("pt") ?? "")}`,
      pictures: (sources) => step("load the pictures", {}, () => loadPictures(sources, origin, redrawWith(withPainter))),
      now: delivered && new Date(delivered.date),
    }),
  );
  return { file: Buffer.from(file) };
}
