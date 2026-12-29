import { and, holds, json, type Row } from "@flawtrail/db";

// The draft of a theme as a PDF or a Word file with the sample report, to see what it really
// becomes. The worker makes it (theme-files.ts there), and the job keeps it for whoever asked.

export const THEME_FILE_JOBS = { pdf: "theme-pdf", docx: "theme-docx" } as const;
export type ThemeFileFormat = keyof typeof THEME_FILE_JOBS;

const isThemeFile = Object.values(THEME_FILE_JOBS);

/** Drafts that a file is being made of right now. */
export async function heldDrafts(themeId: string): Promise<unknown[]> {
  const jobs = await db.Job.where((j) => and(j.type.in(isThemeFile), j.status.eq("running"), holds(j.payload, { themeId }))).select("payload").all();
  return jobs.map((j) => (j.payload as { draft: unknown }).draft);
}

/** A theme's code runs for whoever may change themes, and Word has a permission of its own, as with reports. */
export const mayHaveThemeFile = (user: SessionUser, format: ThemeFileFormat) => can(user, "themes.manage") && (format === "pdf" || can(user, "reports.word"));

export const askForThemeFile = (theme: Row<"Theme">, format: ThemeFileFormat, userId: string) =>
  db.Job.create({ type: THEME_FILE_JOBS[format], payload: json({ themeId: theme.id, revision: themeRevision(theme.draft), draft: theme.draft }), createdById: userId, maxAttempts: 1 });

/** Only for whoever asked for it, and only while they may still have it. */
export async function themeFileOf(user: SessionUser, themeId: string, jobId: string) {
  const job = db.Job.where((j) => and(j.id.eq(jobId), j.type.in(isThemeFile), j.createdById.eq(user.id), holds(j.payload, { themeId })));
  const found = await job.select("type", "status", "error").first();
  const format: ThemeFileFormat = found?.type === THEME_FILE_JOBS.docx ? "docx" : "pdf";
  if (!found || !mayHaveThemeFile(user, format)) throw sayError(404, "missing.file");
  const file = async () => Buffer.from(((await job.select("result").first())?.result as { data: string } | null)?.data ?? "", "base64");
  return { format, status: found.status, error: found.error, file };
}
