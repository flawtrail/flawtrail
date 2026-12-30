import type { ExportFormat } from "@flawtrail/core/inventory";
import { toast } from "@flawtrail/ui";

/** Some assets by their ids, or all that a list shows. */
export type ExportTarget = { ids: string[] } | { customer: string; filters: Record<string, unknown> };

/** Downloads assets as a file, one at a time. */
export function useAssetExport() {
  const busy = ref<ExportFormat | null>(null);

  async function save(target: ExportTarget, format: ExportFormat): Promise<void> {
    if (busy.value) return;
    busy.value = format;
    try {
      const left = "ids" in target ? Number((await downloadFrom("/api/inventory/export", { ids: target.ids, format })).get("x-left-out")) : await saveList(target, format);
      if (left && format !== "csv" && format !== "json") toast.info($t("inventory.export.left", { count: left }), { description: $t(`inventory.export.leftWhy.${format}`) });
    } catch (e) {
      toast.error($t("inventory.export.failed"), { description: errorMessage(e) });
    } finally {
      busy.value = null;
    }
  }
  /** The browser saves this one itself, however large it is. It can't say what went wrong, so that is asked about first. */
  async function saveList({ customer, filters }: Exclude<ExportTarget, { ids: string[] }>, format: ExportFormat): Promise<number> {
    const query = { ...filters, customer, format };
    const { left } = await api<{ count: number; left: number }>("/api/inventory/export/count", { query, quiet: true });
    downloadFile(`/api/inventory/export?${new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (v === undefined || v === "" ? [] : [[k, String(v)]])))}`);
    return left;
  }
  return { busy: readonly(busy), save };
}
