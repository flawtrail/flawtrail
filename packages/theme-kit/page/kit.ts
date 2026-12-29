import { addTexts } from "@flawtrail/i18n";
import { createRenderContext, reportComponents, type RenderContext } from "@flawtrail/renderer";
import { onBeforeUnmount, reactive, ref, shallowRef, watch, type Ref } from "vue";
import type { DevState } from "../src/commands/dev";
import type { OpenPage } from "../src/inspection";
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
  /** How the server knows this page for as long as it is there. */
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
  /** Counts up when the server knows this page from now on. */
  const joined = ref(0);
  const changes = new EventSource(`/api/changes?page=${id}`);
  // Also when it was away and is there again: something can have changed in between.
  changes.onopen = () => (joined.value++, void read());
  changes.onmessage = () => void read();
  changes.onerror = () => (lost.value = "The kit has stopped. Start flawtrail-theme dev again, and this page goes on.");
  onBeforeUnmount(() => changes.close());
  return { state, lost, id, joined };
}

/** Tells the server what is selected here, for an agent that somebody asks about it (`flawtrail-theme mcp`). */
export function useTelling({ id, joined }: ReturnType<typeof useKit>, now: () => OpenPage): void {
  let next: string | undefined;
  let sending = false;
  watch(
    [joined, now],
    async () => {
      if (!joined.value) return;
      next = JSON.stringify(now());
      if (sending) return;
      sending = true;
      while (next) {
        const body = next;
        next = undefined;
        // Without an answer the page says itself that the kit has stopped.
        await fetch(`/api/inspector?page=${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body }).catch(() => undefined);
      }
      sending = false;
    },
    { immediate: true },
  );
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
