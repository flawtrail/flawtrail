import { useEffect, useReducer, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { flawtrail } from "@flawtrail/plugin-kit/view";
import { t, records, errorMessage } from "./adapter";
import { drawing, engine, exportDrawing, node, symbolFile, validate, type Board, type Engine, type Shape } from "./drawing";
import { session } from "./session";
import { Modal } from "./Modal";
import libraries from "./libraries.json";

type Version = { id: string; revision: number; author: string; title: string; createdAt: string };
type RecordLink = { type: string; name: string; path: string };
type Props = { id: string; close: () => void };

export function Editor({ id, close }: Props) {
  const [ready, set] = useState<{ board: Board; sdk: Engine }>();
  const [error, fail] = useState("");
  useEffect(() => {
    void Promise.all([records<Board>("get", { document: id }), engine()]).then(([board, sdk]) => {
      set({ board: { ...board, content: validate(board.content) }, sdk });
    }).catch(e => fail(errorMessage(e)));
  }, [id]);
  return ready ? <Canvas id={id} close={close} {...ready}/> :
    <div className="notice">{error || t("opening")} <button onClick={close}>{t("back")}</button></div>;
}

const glyphs: Record<string, string> = {
  globe: "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M2 12h20M12 2q-9 10 0 20q9-10 0-20",
  workflow: "M3 3h7v7H3zM14 14h7v7h-7zM6 10v8h8",
  shield: "M12 2l9 4v6q-1 6-9 10q-8-4-9-10V6zM8 12l3 3 5-6",
  server: "M2 4h20v6H2zM2 14h20v6H2zM6 7h1M6 17h1",
  network: "M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM12 8v4M5 16v-4h14v4",
  lock: "M4 10h16v11H4zM7 10V7a5 5 0 0 1 10 0v3M12 14v3",
  monitor: "M2 3h20v14H2zM12 17v4M8 21h8", smartphone: "M6 2h12v20H6zM11 19h2",
  users: "M10 3a4 4 0 1 0 0 8a4 4 0 0 0 0-8M2 21q0-7 8-7t8 7M18 4q6 4 0 7M19 14q3 1 3 6",
  cloud: "M7 19a5 5 0 0 1-1-10a7 7 0 0 1 13 2a4 4 0 1 1-1 8z",
  cpu: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3",
  box: "M12 2l10 5v10l-10 5-10-5V7zM2 7l10 5 10-5M12 12v10",
  database: "M3 5a9 3 0 1 0 18 0a9 3 0 1 0-18 0v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0",
  "key-round": "M13 10a6 6 0 1 1 2 2L6 21H2v-4z",
  "app-window": "M2 4h20v16H2zM2 10h20M5 7h1M9 7h1", layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  webhook: "M8 10a5 5 0 1 1 8 0M9 10l-4 7m9-8 4 7H9M5 13a4 4 0 1 0 4 4m6 2a4 4 0 1 0 3-6",
};

function Canvas({ id, close, sdk, board }: Props & { board: Board; sdk: Engine }) {
  const [, render] = useReducer(n => n + 1, 0);
  const [live] = useState(() => session(id, board, render));
  const { state } = live;
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const initialized = useRef(false);
  const [library, showLibrary] = useState(false);
  const [tab, select] = useState(0);
  const [history, versions] = useState<Version[]>();
  const [links, choices] = useState<RecordLink[]>();
  const [filter, search] = useState("");
  const [selected, selection] = useState(false);
  const [dark, theme] = useState(document.documentElement.dataset.theme === "dark");
  const tools = libraries[tab]!;
  const status = state.problem ? t("retrySave") : state.offline ? t("offline") : !state.board.writable ? t(state.dirty ? "draftReadOnly" : "readOnly") :
    state.saving ? t("saving") : state.dirty ? t("unsaved") : t("saved");
  useEffect(() => {
    const observer = new MutationObserver(() => theme(document.documentElement.dataset.theme === "dark"));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => { observer.disconnect(); live.stop(); };
  }, [live]);
  async function action(fn: () => Promise<unknown>) {
    try { await fn(); } catch (e) { flawtrail.toast(errorMessage(e), "error"); }
  }
  function fit() {
    const current = api.current;
    if (current?.getSceneElements().length) current.scrollToContent(undefined, { fitToContent: true, viewportZoomFactor: 0.85 });
  }
  useEffect(() => {
    const timer = setTimeout(() => { api.current?.refresh(); fit(); }, 160);
    return () => clearTimeout(timer);
  }, [library]);
  async function add(item: Shape, icon: SVGElement | null) {
    const editor = api.current!;
    const symbol = icon && await symbolFile(icon, item.color).catch(() => null);
    if (!state.board.writable) return;
    const { width, height, scrollX, scrollY, zoom } = editor.getAppState();
    const x = width / (2 * zoom.value) - scrollX - 90;
    let y = height / (2 * zoom.value) - scrollY - 40;
    const existing = editor.getSceneElements();
    while (existing.some(e => e.type !== "arrow" && e.type !== "line" && e.x < x + 185 && e.x + e.width > x - 5 && e.y < y + 100 && e.y + e.height > y - 5)) y += 115;
    const card = node(item.name, x, y, item.color);
    const groupIds = [crypto.randomUUID()];
    if (symbol) editor.addFiles([symbol]);
    const elements = sdk.convertToExcalidrawElements(symbol ? [
      { ...card, height: 94, groupIds, label: { ...card.label, verticalAlign: "bottom", fontSize: 17 } },
      { type: "image", x: x + 72, y: y + 14, width: 36, height: 36, fileId: symbol.id, status: "saved", groupIds },
    ] : [card]);
    editor.updateScene({ elements: [...editor.getSceneElementsIncludingDeleted(), ...elements],
      appState: { selectedElementIds: Object.fromEntries(elements.filter(e => e.type !== "text").map(e => [e.id, true])) },
      captureUpdate: sdk.CaptureUpdateAction.IMMEDIATELY });
    editor.setActiveTool({ type: "selection" });
    if (innerWidth < 768) showLibrary(false);
  }
  function link(path: string | null) {
    const editor = api.current!;
    if (!state.board.writable) return;
    const ids = editor.getAppState().selectedElementIds;
    editor.updateScene({ elements: editor.getSceneElementsIncludingDeleted().map(e => ids[e.id] ? sdk.newElementWith(e, { link: path }) : e),
      captureUpdate: sdk.CaptureUpdateAction.IMMEDIATELY });
    choices(undefined);
  }
  const Excalidraw = sdk.Excalidraw;
  return <section className="studio" aria-label={t("editor")}>
    <header>
      <button aria-label={t("back")} title={t("back")} onClick={() => action(async () => { if (await live.save()) close(); })}>←</button>
      <div className="title"><small>{board.label}</small>
        <input aria-label={t("titleField")} value={state.title} maxLength={120} readOnly={!state.board.writable} onChange={e => { state.title = e.target.value; live.change(true); }}/>
      </div>
      {state.problem ? <button title={state.problem} onClick={() => live.save()}>{status}</button> : <small role="status">{status}</small>}
      <nav>
        {state.board.writable && <button aria-label={t("library")} aria-pressed={library} onClick={() => showLibrary(!library)}>◇ {t("shapes")}</button>}
        {state.board.writable && selected && <button aria-label={t("linkSelection")} onClick={() => action(async () => {
          search(""); choices(await records<RecordLink[]>("links", { document: id }));
        })}>{t("link")}</button>}
        <button aria-label={t("versions")} onClick={() => action(async () => {
          if (await live.save()) versions(await records<Version[]>("history", { document: id }));
        })}>{t("history")}</button>
        <details><summary>{t("export")} ↓</summary><div className="popup">
          {(["png","svg","excalidraw"] as const).map(format => <button key={format} onClick={() => action(async () =>
            flawtrail.exportFile(state.title + (format === "excalidraw" ? ".excalidraw.json" : "." + format), await exportDrawing(drawing(api.current!), format))
          )}>{t(format === "excalidraw" ? "file" : format)}</button>)}
        </div></details>
      </nav>
    </header>
    <div className="workspace">
      {state.board.writable && library && <aside>
        <header><h2>{t("library")}</h2><button aria-label={t("closeLibrary")} onClick={() => showLibrary(false)}>×</button></header>
        <nav>{libraries.map((l,i) => <button key={l.name} aria-pressed={tab === i} onClick={() => select(i)}>{l.name}</button>)}</nav>
        <p className="muted">{t("hint")}</p>
        <div className="symbols">{tools.items.map(item => <button key={item.name} onClick={e => {
          const icon = e.currentTarget.querySelector("svg"); void action(() => add(item, icon));
        }}><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={item.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={glyphs[item.icon]}/></svg>{item.name}</button>)}</div>
      </aside>}
      <div className="canvas">
        <Excalidraw initialData={{ elements: board.content.elements, files: board.content.files, scrollToContent: true,
          appState: { viewBackgroundColor: board.content.background, currentItemFontFamily: 2 } }}
          theme={dark ? "dark" : "light"} viewModeEnabled={!state.board.writable} validateEmbeddable={false}
          UIOptions={{ canvasActions: { export: false, loadScene: false, saveToActiveFile: false, saveAsImage: false, toggleTheme: false } }}
          excalidrawAPI={value => { api.current = value; }}
          onLinkOpen={(element,event) => { event.preventDefault(); if (element.link && /^\/(systems|findings|api\/assets)\/[\w-]+$/.test(element.link)) flawtrail.open(element.link); }}
          onChange={(_, current) => {
            if (!api.current) return;
            selection(!!Object.keys(current.selectedElementIds).length);
            if (!initialized.current) { initialized.current = true; live.start(api.current, sdk); requestAnimationFrame(fit); }
            else live.change();
          }}/>
      </div>
    </div>
    {history && <Modal title={t("versions")} close={() => versions(undefined)}>
      <p className="muted">{t(history.length ? "restoreHint" : "noHistory")}</p>
      {history.map(v => <div className="line" key={v.id}><div><strong>{v.title}</strong><small>v{v.revision} · {v.author} · {new Date(v.createdAt).toLocaleString()}</small></div>
        {state.board.writable && <button disabled={state.saving} onClick={() => action(async () => {
          if (await live.restore(v.id)) {
            versions(undefined);
            flawtrail.toast(t("restored"));
          }
        })}>{t("restore")}</button>}</div>)}
    </Modal>}
    {state.board.writable && links && <Modal title={t("linkSelection")} close={() => choices(undefined)}>
      <input type="search" placeholder={t("find")} value={filter} onChange={e => search(e.target.value)}/>
      {links.filter(l => l.name.toLowerCase().includes(filter.trim().toLowerCase())).map(l =>
        <button key={l.path} className="line" onClick={() => link(l.path)}>{l.name}<small>{l.type}</small></button>)}
      <footer><button onClick={() => link(null)}>{t("unlink")}</button></footer>
    </Modal>}
  </section>;
}
