import { addTexts } from "@flawtrail/i18n";
import { createRenderContext, reportComponents, type RenderContext } from "@flawtrail/renderer";
import { onBeforeUnmount, reactive, ref, shallowRef, watch, type Ref } from "vue";
import type { DevState } from "../src/commands/dev";
import type { Choice } from "../src/report";
import { get, getReport, type ReportAnswer } from "./api";

/** What the pages of a report are asked for with. */
export type Asked = { [K in keyof Choice]: string };
export const queryOf = (a: Asked): URLSearchParams => new URLSearchParams(a);

/** The theme as it is on the disk, which changes when somebody saves a file. */
export function useKit() {
  const state = shallowRef<DevState | null>(null);
  /** Why there is nothing newer to show. */
  const lost = ref("");
  const read = async () => {
    try {
      state.value = await get<DevState>("/state");
      lost.value = "";
    } catch (e) {
      lost.value = (e as Error).message;
    }
  };
  const changes = new EventSource("/api/changes");
  // Also when it was away and is there again: something can have changed in between.
  changes.onopen = () => void read();
  changes.onmessage = () => void read();
  changes.onerror = () => (lost.value = "The kit has stopped. Start flawtrail-theme dev again, and this page goes on.");
  onBeforeUnmount(() => changes.close());
  return { state, lost };
}

/** The report that is asked for, in the theme as it is now. The last one stays until the next is there. */
export function useReport(asked: Asked, state: Ref<DevState | null>) {
  const answer = shallowRef<ReportAnswer | null>(null);
  const failed = ref("");
  let last = 0;
  watch(
    [asked, () => state.value?.version],
    async () => {
      if (!state.value) return;
      const mine = ++last;
      try {
        const got = await getReport(queryOf(asked));
        if (mine !== last) return;
        if (got.texts) addTexts(got.report.meta.language, "reports", got.texts);
        answer.value = got;
        failed.value = "";
      } catch (e) {
        if (mine === last) failed.value = (e as Error).message;
      }
    },
    { immediate: true },
  );
  return { answer, failed };
}

/** `without`: components that are drawn as Flawtrail has them, whatever the theme makes of them. */
export function contextOf({ report, version }: ReportAnswer, without: string[] = []): RenderContext {
  return createRenderContext({
    tokens: report.tokens,
    meta: report.meta,
    fieldDefs: report.fields,
    components: reportComponents(report.tokens, report.components, { without }),
    report: report.data,
    versions: report.versions,
    todoWords: report.todoWords,
    // Another address when it changed: a browser keeps the picture of the old one.
    assetUrl: (id) => `/api/assets/${encodeURIComponent(id)}?v=${version}`,
    mode: "preview",
    trace: true,
  });
}

export const startAsked = (): Asked => reactive({ sample: "5", stage: "final", lang: "en" });
