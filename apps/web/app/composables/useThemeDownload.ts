import { toast } from "@flawtrail/ui";

/** The draft of a theme as a PDF or a Word file, with the sample report. `saved` saves what was typed and says which draft that is, or null when it couldn't. */
export function useThemeDownload(id: string, saved: () => Promise<string | null>, changed: () => void) {
  const busy = ref(false);
  async function download(format: ReportFormat): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    const kind = $t(`themes.file.${format}`);
    const t = toast.loading($t("themes.file.making", { kind }));
    try {
      const revision = await saved();
      if (!revision) return void toast.dismiss(t);
      const { jobId } = await api<{ jobId: string }>(`/api/themes/${id}/file`, { method: "POST", body: { format, revision }, quiet: true });
      const address = `/api/themes/${id}/file/${jobId}`;
      await finishedJob(address);
      toast.dismiss(t);
      toast.success($t("themes.file.ready", { kind }), { description: $t("themes.file.sample") });
      downloadFile(`${address}?download=1`);
    } catch (e) {
      toast.dismiss(t);
      if (isChangedError(e)) return changed();
      toast.error($t("themes.file.failed", { kind }), { description: errorMessage(e, (e as Error).message), action: { label: $t("themes.file.again"), onClick: () => void download(format) } });
    } finally {
      busy.value = false;
    }
  }
  return { busy, download };
}
