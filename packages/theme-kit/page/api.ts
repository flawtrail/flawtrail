import type { Texts } from "@flawtrail/i18n";
import type { PrintedReport } from "@flawtrail/renderer/docx";

/** What the server of the kit answers: /api/report (src/files.ts). */
export interface ReportAnswer {
  report: PrintedReport;
  /** The fixed texts of its language. */
  texts: Texts | null;
  version: string;
}

/** An answer, or what is wrong in words for people. */
export async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`).catch(() => {
    throw new Error("The kit doesn't answer. Is flawtrail-theme still running?");
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? `The kit answered ${res.status}.`);
  return (await res.json()) as T;
}
export const getReport = (query: URLSearchParams): Promise<ReportAnswer> => get(`/report?${query}`);
