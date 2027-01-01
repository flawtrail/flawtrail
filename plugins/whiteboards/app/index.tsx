import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { flawtrail } from "@flawtrail/plugin-kit/view";
import { context, errorMessage, records, t, type Card, type Gallery } from "./adapter";
import { exportDrawing, importDrawing, starter, templates, thumbnail, validate, type Board } from "./drawing";
import { Modal } from "./Modal";
import { Editor } from "./Editor";
import "@excalidraw/excalidraw/index.css";
import "./style.css";

const picker = context.snapshot;
const compact = !!(picker || context.findingId);
const scope = { customer: context.customerId ?? undefined, engagement: context.engagementId ?? undefined, finding: context.findingId ?? undefined };
const filters = { all: t("all"), customer: t("customers"), engagement: t("engagements"), finding: t("findings") };

function Preview({ item }: { item: Card }) {
  const [src, setSrc] = useState("");
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([x]) => {
      if (!x?.isIntersecting) return;
      observer.disconnect();
      void records<{ preview: string }>("thumbnail", { document: item.id }).then(r => setSrc(r.preview)).catch(() => {});
    });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [item.id, item.revision]);
  return <span ref={ref} className="paper">{src ? <img src={src} alt=""/> : <span aria-hidden>◇ ─ ▢</span>}</span>;
}

function GalleryPage({ open }: { open: (id: string) => void }) {
  const [data, setData] = useState<Gallery>();
  const [tick, reload] = useState(0);
  const [query, search] = useState("");
  const [filter, setFilter] = useState("all");
  const [error, fail] = useState("");
  const [busy, waiting] = useState(false);
  const [form, setForm] = useState<{ copy?: Card; title: string; target: string; template: number; file?: File }>();
  const [remove, confirm] = useState<Card>();
  async function run(task: () => Promise<void>) {
    if (busy) return;
    waiting(true);
    fail("");
    try { await task(); }
    catch (e) { fail(errorMessage(e)); }
    finally { waiting(false); }
  }
  async function propose(id: string) {
    const board = await records<Board>("get", { document: id });
    if (board.engagementId !== context.engagementId) throw new Error(t("choose"));
    await flawtrail.snapshot(id, await exportDrawing(validate(board.content), "png"));
  }
  useEffect(() => {
    void run(async () => {
      if (picker?.document) return propose(picker.document);
      setData(await records<Gallery>("list", { query: scope }));
    });
  }, [tick]);
  if (!data) return <p className="notice">{error || (picker?.document ? t("preparing") : t("loading"))}
    {error && <button onClick={() => reload(tick + 1)}>{t("retry")}</button>}</p>;
  const { places, at } = data;
  const here = at?.owner;
  const name = (b: Card) => b.finding || places.find(p => p.id === b.owner.id)?.name || "";
  const items = data.items.filter(b => !here || (here.kind === "engagement" ? b.engagementId === here.id : b.owner.kind === here.kind && b.owner.id === here.id));
  const filtered = items.filter(b => (filter === "all" || filter === b.owner.kind) &&
    [b.title, name(b), b.author].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  function targets(copy?: Card) {
    const owner = copy?.owner ?? here;
    if (owner?.kind === "finding") return [{ ...owner, name: copy?.finding || at?.label || t("finding") }];
    return places.filter(p => p.writable && (!owner || p.id === owner.id ||
      (copy && owner.kind === "customer" && p.kind === "engagement" && p.customerId === owner.id)));
  }
  function begin(copy?: Card) {
    fail("");
    const options = targets(copy);
    setForm({ copy, title: copy ? t("copyTitle", copy.title).slice(0,120) : "", template: 0, target: copy || here || options.length === 1 ? options[0]?.id || "" : "" });
  }
  function create() {
    void run(async () => {
      if (!form) return;
      const owner = targets(form.copy).find(o => o.id === form.target);
      if (!owner) throw new Error(t("pickScope"));
      const content = form.copy ? undefined : form.file ? validate(await importDrawing(form.file)) :
        form.template ? await starter(form.template) : { elements: [], files: {}, background: "#ffffff" };
      const result = await records<{ id: string }>("create", { body: {
        title: form.title.trim() || t("untitled"), owner: { kind: owner.kind, id: owner.id },
        copy: form.copy?.id, content, preview: content ? await thumbnail(content) : "",
      } });
      setForm(undefined);
      open(result.id);
      if (context.findingId) reload(tick + 1);
    });
  }
  function close() { setForm(undefined); confirm(undefined); fail(""); }
  return <main className={compact ? "compact" : ""}>
    {!picker && <header>
      <div>{!compact && <><h1>{scope.customer ? at?.label : t("title")}</h1>
        <p className="muted">{scope.customer ? t("forCustomer") : scope.engagement ? t("forEngagement") : t("intro")}</p></>}</div>
      {(at?.writable ?? places.some(p => p.writable)) && <button className="primary" onClick={() => begin()} disabled={busy}><span aria-hidden>＋</span> {t("newBoard")}</button>}
    </header>}
    {items.length > 0 && <div className="toolbar">
      {!here && <nav>{Object.entries(filters).map(([key,value]) =>
        <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>{value}</button>)}</nav>}
      <input type="search" aria-label={t("search")} placeholder={t("search")} value={query} onChange={e => search(e.target.value)}/>
    </div>}
    {!!error && !form && !remove && <p role="alert">{error}</p>}
    {!filtered.length && <div className="empty"><h2>{items.length ? t("noMatch") : t("empty")}</h2>
      <span className="muted">{items.length ? t("another") : picker ? t("first") : t("start")}</span></div>}
    <div className="tiles">{filtered.map(b => <article key={b.id}>
      <button className="card" disabled={busy} aria-label={b.title} onClick={() => picker ? run(() => propose(b.id)) : open(b.id)}>
        <Preview item={b}/><strong>{b.title}</strong><small>{t(b.owner.kind)} · {name(b)}</small>
        <small>{b.author} · {new Date(b.updatedAt).toLocaleDateString()} · v{b.revision}</small>
      </button>
      {!picker && (scope.finding ? at?.writable : places.find(p => p.id === (b.engagementId || b.owner.id))?.writable) &&
        <details><summary aria-label={t("options", b.title)}>•••</summary><div className="popup">
          <button onClick={() => begin(b)}>{t("copyAction")}</button>
          <button onClick={() => confirm(b)}>{t("deleteAction")}</button>
        </div></details>}
    </article>)}</div>
    {form && <Modal title={form.copy ? t("duplicate") : t("newBoard")} close={close}>
      <div id="create-whiteboard" onKeyDown={e => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) create(); }}>
        <label>{t("name")}<input autoFocus maxLength={120} placeholder={t("untitled")} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })}/></label>
        <label>{t("target")}<select required value={form.target} onChange={e => setForm({ ...form, target: e.target.value })}>
          <option value="" disabled>{t("pickScope")}</option>
          {targets(form.copy).map(p => <option key={p.id} value={p.id}>{t(p.kind)} · {p.name}</option>)}
        </select></label>
        {form.copy ? <small>{t("independent")}</small> : <>
          <div className="templates">{templates().map((tpl,i) => <button key={i} type="button" aria-pressed={!form.file && form.template === i}
            onClick={() => setForm({ ...form, template: i, file: undefined })}><span aria-hidden>{["＋","□ → □","◇ ┬ ◇","▣ ↴"][i]}</span>{tpl.name}</button>)}</div>
          <label className="import">{form.file?.name || t("importFile")}<input type="file" accept=".excalidraw,.json" onChange={e => {
            const file = e.target.files?.[0]; if (file) setForm({ ...form, file, title: form.title || file.name.replace(/\.(excalidraw|json)$/i,"").slice(0,120) });
          }}/></label>
        </>}
        {error && <p role="alert">{error}</p>}
        <footer><button type="button" onClick={close}>{t("cancel")}</button><button type="button" onClick={create} disabled={busy || !form.target} className="primary">{form.copy ? t("copy") : t("create")}</button></footer>
      </div>
    </Modal>}
    {remove && <Modal title={t("confirm")} close={close}>
      <p>{t("confirmText", remove.title)}</p>{error && <p role="alert">{error}</p>}
      <footer><button onClick={close}>{t("cancel")}</button><button disabled={busy} className="danger" onClick={() => run(async () => {
        await records("delete", { document: remove.id, query: { revision: remove.revision } }); close(); reload(tick + 1);
      })}>{t("delete")}</button></footer>
    </Modal>}
  </main>;
}

function App() {
  const [id, setId] = useState(picker ? "" : context.at);
  useEffect(() => { flawtrail.onGo(setId); }, []);
  return id ? <Editor key={id} id={id} close={() => flawtrail.go("", { replace: true })}/> :
    <GalleryPage open={id => context.findingId ? flawtrail.open("/plugins/whiteboards/boards?at=" + id) : flawtrail.go(id)}/>;
}
const container = document.createElement("div");
document.body.append(container);
createRoot(container).render(<App/>);
