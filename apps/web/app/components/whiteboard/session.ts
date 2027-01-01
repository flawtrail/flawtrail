import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { drawing, endpoint, thumbnail, type Board, type Drawing, type Engine } from "./drawing";

export function useBoardSession(id: string) {
  const url = endpoint + "/" + id;
  const board = shallowRef<Board>();
  const title = ref("");
  const saving = ref(false);
  const dirty = ref(false);
  const problem = ref("");
  const offline = ref(false);
  let editor: ExcalidrawImperativeAPI;
  let sdk: Engine;
  let applying = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let interval: ReturnType<typeof setInterval>;
  let pending: Promise<boolean> | undefined;
  let fingerprint = "";
  let generation = 0;
  let first = true;

  function stamp() {
    return sdk.hashElementsVersion(editor.getSceneElementsIncludingDeleted()) + ":" + editor.getAppState().viewBackgroundColor;
  }
  function start(api: ExcalidrawImperativeAPI, lib: Engine) {
    editor = api;
    sdk = lib;
    fingerprint = stamp();
    interval = setInterval(poll, 2200);
  }
  function change(rename = false) {
    if (!editor || !board.value?.writable || applying || stopped) return;
    const next = stamp();
    if (next === fingerprint && !rename) return;
    fingerprint = next;
    generation++;
    dirty.value = true;
    clearTimeout(timer);
    timer = setTimeout(() => void save(), 700);
  }

  function receive(remote: Board, merge: boolean) {
    const old = board.value!;
    const scene = remote.content;
    applying = true;
    try {
      if (!merge || title.value === old.title) title.value = remote.title;
      const elements = merge
        ? sdk.reconcileElements(editor.getSceneElementsIncludingDeleted(), scene.elements as Parameters<Engine["reconcileElements"]>[1], editor.getAppState())
        : scene.elements;
      editor.addFiles(Object.values(scene.files));
      editor.updateScene({
        elements, captureUpdate: sdk.CaptureUpdateAction.NEVER,
        appState: { viewBackgroundColor: merge && editor.getAppState().viewBackgroundColor !== old.content.background
          ? editor.getAppState().viewBackgroundColor : scene.background },
      });
      board.value = remote;
      fingerprint = stamp();
    } finally { applying = false; }
  }
  let polling = false;
  async function poll() {
    if (polling || stopped || document.hidden || !board.value || saving.value || dirty.value) return;
    polling = true;
    const since = board.value.revision;
    try {
      const result = await $fetch<Board | { unchanged: true; writable: boolean }>(url, { query: { since }, retry: 0 });
      if (stopped || saving.value || dirty.value || since !== board.value.revision) return;
      if (result.writable !== board.value.writable) {
        problem.value = $t('plugins.boards.changed');
        clearInterval(interval);
        return;
      }
      offline.value = false;
      if (!result.unchanged) receive(result, false);
    } catch { offline.value = true; }
    finally { polling = false; }
  }
  async function put(scene: Drawing, name: string, checkpoint: boolean) {
    const current = board.value!;
    const preview = await thumbnail(scene).catch(() => "");
    const result = await $fetch<{ revision: number; author: string }>(url, {
      method: "PUT", body: { title: name, scene, preview, revision: current.revision, checkpoint }, retry: 0,
    });
    return { ...current, ...result, title: name, content: scene };
  }

  // Only one write at a time. A change made while rendering the preview or
  // uploading is sent against the new revision, never marked saved early.
  async function flush() {
    saving.value = true;
    problem.value = "";
    let conflicts = 0;
    try {
      while (dirty.value && !stopped) {
        const before = generation;
        const name = title.value.trim() || $t('plugins.boards.untitled');
        try {
          const scene = structuredClone(drawing(editor));
          board.value = await put(scene, name, first);
          first = false;
          dirty.value = generation !== before;
          offline.value = false;
        } catch (e) {
          if ((e as { status?: number }).status !== 409 || ++conflicts > 3) throw e;
          const latest = await $fetch<Board>(url);
          if (stopped) break;
          receive(latest, true);
        }
      }
      return !dirty.value;
    } catch (e) {
      problem.value = errorMessage(e);
      return false;
    } finally { saving.value = false; }
  }
  function save() {
    clearTimeout(timer);
    if (pending) return pending;
    if (!dirty.value) return Promise.resolve(true);
    pending = flush().finally(() => { pending = undefined; });
    return pending;
  }

  async function restore(version: string) {
    if (!await save()) return;
    saving.value = true;
    try {
      const prior = await $fetch<{ title: string; content: Drawing }>(url + "/history/" + version);
      // Do not merge an explicit restore. A concurrent edit must be reviewed.
      const next = await put(prior.content, prior.title, true);
      receive(next, false);
      editor.scrollToContent(undefined, { fitToContent: true });
      problem.value = "";
    } finally { saving.value = false; }
  }
  function leave(event: BeforeUnloadEvent) {
    if (dirty.value || saving.value) event.preventDefault();
  }
  onMounted(() => window.addEventListener("beforeunload", leave));
  onBeforeUnmount(() => {
    stopped = true;
    clearTimeout(timer);
    clearInterval(interval);
    window.removeEventListener("beforeunload", leave);
  });
  onBeforeRouteLeave(() => save());
  onBeforeRouteUpdate((to, from) => to.query.board === from.query.board && to.path === from.path ? true : save());
  return { url, board, title, saving, dirty, problem, offline, change, start, save, restore };
}
