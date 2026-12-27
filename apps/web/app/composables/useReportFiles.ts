import type { LetterChoices } from "@flawtrail/core";
import { toast } from "@flawtrail/ui";

// The report as a PDF or a Word file. A delivered version's PDF is made once
// and kept (the server answers with it at once); the rest is made by the worker
// when somebody asks, and we wait for the job here.

export type ReportFormat = "pdf" | "docx";

const NAME: Record<ReportFormat, string> = { pdf: "PDF", docx: "Word file" };

interface JobState {
  status: string;
  result: { assetId?: string } | null;
  error: string | null;
}

export function useReportFiles(engagementId: () => string) {
  /** What is being made: a delivered version (v<n>), the customer letter or the live report. */
  const busy = ref<string | null>(null);

  async function waitForJob(jobId: string): Promise<string> {
    // Six minutes, as long as the browser that draws it may take (worker/src/pdf.ts).
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => setTimeout(r, i < 6 ? 700 : 1500));
      const j = await $fetch<JobState>(`/api/jobs/${jobId}`);
      if (j.status === "done" && j.result?.assetId) return j.result.assetId;
      if (j.status === "failed") throw new Error(j.error || "The worker couldn't make it.");
    }
    throw new Error("It is taking unusually long. Is the worker running?");
  }

  /** Makes (or fetches) the file and saves it. `version` = a delivered version; `letter` = not the report but the customer letter; none = the live report. */
  async function download(format: ReportFormat, opts: { version?: number; drafts?: boolean; letter?: LetterChoices } = {}): Promise<void> {
    if (busy.value) return;
    busy.value = opts.version ? `v${opts.version}` : opts.letter ? "letter" : "live";
    const name = NAME[format];
    const t = toast.loading(`Making the ${name}…`);
    try {
      const r = await api<{ assetId: string | null; jobId: string | null; password: boolean }>(`/api/engagements/${engagementId()}/${opts.letter ? "letter" : "report/file"}`, {
        method: "POST",
        body: opts.letter ? { format, ...opts.letter } : { format, version: opts.version, drafts: opts.drafts ?? false },
        quiet: true,
      });
      const assetId = r.assetId ?? (r.jobId ? await waitForJob(r.jobId) : null);
      if (!assetId) throw new Error("The server didn't return a file.");
      toast.dismiss(t);
      // Not for the letter: its dialog stays open, and on a phone this would lie over the buttons for the next file.
      if (!opts.letter) toast.success(`${name} ready`, format === "docx" ? { description: "It says the same as the PDF. Page breaks and your own designs can look a little different.", duration: 8000 } : r.password ? { description: "It asks for its password when you open it.", duration: 12_000, action: { label: "Copy password", onClick: () => void copyPdfPassword(engagementId()) } } : undefined);
      downloadFile(`/api/assets/${encodeURIComponent(assetId)}?download=1`);
    } catch (e) {
      toast.dismiss(t);
      toast.error(`Couldn't make the ${name}`, { description: errorMessage(e, (e as Error).message), action: { label: "Try again", onClick: () => void download(format, opts) } });
    } finally {
      busy.value = null;
    }
  }

  return { busy, download };
}
