import { ASSET_LIMITS, and, signToken, themePrintSubject, type Db, type Row } from "@flawtrail/db";
import { renderDocx } from "./docx";
import { renderPdf } from "./pdf";

// The draft of a theme as a PDF or a Word file, with the sample report, for whoever designs it
// (themes/[id]/file in the web app). The job holds the draft as it was when they asked, and the
// file afterwards: it is nobody else's, and gone after an hour.

export const THEME_FILE = { "theme-pdf": "pdf", "theme-docx": "docx" } as const;

export async function runThemeFile(origin: string, job: Row<"Job">): Promise<{ data: string }> {
  const kind = THEME_FILE[job.type as keyof typeof THEME_FILE];
  const { themeId, revision } = job.payload as { themeId: string; revision: string };
  const q = new URLSearchParams({ theme: "1", findings: "5", pt: signToken(themePrintSubject(themeId, revision), 10 * 60_000) });
  const { file } = kind === "pdf" ? await renderPdf(`${origin}/print/${encodeURIComponent(themeId)}?${q}`, origin) : await renderDocx(origin, themeId, q);
  if (file.length > ASSET_LIMITS[kind]) throw new Error(`The file is too large (max ${ASSET_LIMITS[kind] / 1024 / 1024} MB).`);
  return { data: file.toString("base64") };
}

/** The files and pictures of drafts. They are made again whenever somebody asks. */
export async function tidyThemeFiles(db: Db): Promise<void> {
  await db.Job.where((j) => and(j.type.in([...Object.keys(THEME_FILE), "theme-sheet"]), j.status.in(["done", "failed"]), j.finishedAt.lt(new Date(Date.now() - 60 * 60_000)))).deleteAndCount();
}
