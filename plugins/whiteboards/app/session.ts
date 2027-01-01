import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { drawing, validate, thumbnail, type Board, type Drawing, type Engine } from "./drawing";

import { records, t, errorMessage } from "./adapter";

export function session(id: string, initial: Board, notify: () => void) {
  const state = { board: initial, title: initial.title, saving: false, dirty: false, problem: "", offline: false };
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
    if (!editor || !state.board?.writable || applying || stopped) return;
    const next = stamp();
    if (next === fingerprint && !rename) return;
    fingerprint = next;
    generation++;
    if (!state.dirty) flawtrail.unsaved(save);
    state.dirty = true;
    notify();
    clearTimeout(timer);
    timer = setTimeout(() => void save(), 700);
  }

  function receive(remote: Board, merge: boolean) {
    const old = state.board!;
    const scene = validate(remote.content);
    applying = true;
    try {
      if (!merge || state.title === old.title) state.title = remote.title;
      const elements = merge
        ? sdk.reconcileElements(editor.getSceneElementsIncludingDeleted(), scene.elements as Parameters<Engine["reconcileElements"]>[1], editor.getAppState())
        : scene.elements;
      editor.addFiles(Object.values(scene.files));
      editor.updateScene({
        elements, captureUpdate: sdk.CaptureUpdateAction.NEVER,
        appState: { viewBackgroundColor: merge && editor.getAppState().viewBackgroundColor !== old.content.background
          ? editor.getAppState().viewBackgroundColor : scene.background },
      });
      state.board = remote;
      fingerprint = stamp();
    } finally { applying = false; }
  }
  function access(writable: boolean) {
    if (state.board.writable === writable) return;
    state.board = { ...state.board, writable };
    state.problem = "";
    if (!writable) clearTimeout(timer);
    else if (state.dirty) timer = setTimeout(() => void save(), 700);
  }
  let polling = false;
  async function poll() {
    if (polling || stopped || document.hidden || state.saving || (state.dirty && state.board.writable)) return;
    polling = true;
    const since = state.board.revision;
    try {
      const result = await records<Board | { unchanged: true; writable: boolean }>("get", { document: id, query: { since } });
      if (stopped || state.saving || since !== state.board.revision) return;
      access(result.writable);
      state.offline = false;
      // Keep a local draft intact through a downgrade. If editing returns, its
      // next conditional write reconciles any intervening remote changes.
      if (!result.unchanged && !state.dirty) receive(result, false);
    } catch { state.offline = true; }
    finally { polling = false; notify(); }
  }
  async function put(scene: Drawing, name: string, checkpoint: boolean) {
    const current = state.board!;
    const preview = await thumbnail(scene).catch(() => "");
    const result = await records<{ revision: number; author: string }>("update", {
      document: id, body: { title: name, content: validate(scene), preview, revision: current.revision, checkpoint },
    });
    return { ...current, ...result, title: name, content: scene };
  }

  // Only one write at a time. A change made while rendering the preview or
  // uploading is sent against the new revision, never marked saved early.
  async function flush() {
    state.saving = true; notify();
    state.problem = "";
    let conflicts = 0;
    try {
      while (state.dirty && !stopped) {
        const before = generation;
        const name = state.title.trim() || t('untitled');
        try {
          const scene = structuredClone(drawing(editor));
          state.board = await put(scene, name, first);
          first = false;
          state.dirty = generation !== before;
          state.offline = false;
        } catch (e) {
          if ((e as { status?: number }).status !== 409 || ++conflicts > 3) throw e;
          const latest = await records<Board>("get", { document: id });
          if (stopped) break;
          if (!latest.writable) { access(false); return false; }
          receive(latest, true);
        }
      }
      if (!state.dirty) flawtrail.unsaved(null);
      return !state.dirty;
    } catch (e) {
      if ((e as { status?: number }).status === 403) access(false);
      else state.problem = errorMessage(e);
      return false;
    } finally { state.saving = false; notify(); }
  }
  function save() {
    clearTimeout(timer);
    if (pending) return pending;
    if (!state.dirty) return Promise.resolve(true);
    if (!state.board.writable) return Promise.resolve(false);
    pending = flush().finally(() => { pending = undefined; });
    return pending;
  }

  async function restore(version: string) {
    if (!await save() || !state.board.writable) return false;
    state.saving = true; notify();
    try {
      const prior = await records<{ title: string; content: Drawing }>("revision", { document: id, version });
      // Do not merge an explicit restore. A concurrent edit must be reviewed.
      const next = await put(validate(prior.content), prior.title, true);
      receive(next, false);
      editor.scrollToContent(undefined, { fitToContent: true });
      state.problem = "";
      return true;
    } finally { state.saving = false; notify(); }
  }
  function stop() {
    stopped = true;
    clearTimeout(timer);
    clearInterval(interval);
    flawtrail.unsaved(null);
  }
  return { state, change, start, save, restore, stop };
}
