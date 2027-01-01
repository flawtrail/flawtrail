import { createApp, h, ref, shallowRef, nextTick, toRaw, type VNode } from "vue";
import { flawtrail } from "@flawtrail/plugin-kit/view";
import { lightCover, levels, type Audience, type Brief, type Slide } from "../src/deck.ts";
import { compile } from "./slidev.ts";
import { change, slides as slidesFor, fontFamily, fonts, palettes, type Action, type Brand, type Deck } from "../src/editor.ts";
import type { DocumentVersion } from "@flawtrail/plugin-kit";
import "./style.css";
import "./editor.css";

const icons = {
  add: "M5 12h14M12 5v14", copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  history: "M3 4v6h6M4 10a8.5 8.5 0 1 1 1 7M12 7v5l3 2",
  palette: "M12 3a9 9 0 1 0 0 18c3 0 0-4 3-5 3 0 6 0 6-5 0-5-4-8-9-8zM8 10h.1M12 7h.1M16 10h.1M7 14h.1",
  trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  check: "M4 12l5 5L20 6", undo: "M4 4v6h6M4 10c4-9 16-7 16 2a8 8 0 0 1-14 5",
  play: "M6 4l13 8-13 8z", exit: "M6 6l12 12M6 18L18 6", next: "M9 5l7 7-7 7", previous: "M15 5l-7 7 7 7",
  save: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4", refresh: "M20 4v6h-6M4 20v-6h6M5 8a8 8 0 0 1 14-1l1 3M4 14l1 3a8 8 0 0 0 14-1",
  link: "M10 6H5v13h13v-5M12 12l8-8m-7 0h7v7", lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3",
  pen: "M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3", up: "M5 15l7-7 7 7", down: "M5 9l7 7 7-7",
};
const icon = (name: keyof typeof icons) => h("svg", { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none",
  stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": true }, [h("path", { d: icons[name] })]);
function button(label: string, action: () => void, contents: (VNode | string)[], cls = "", attrs = {}) {
  return h("button", { type: "button", class: cls, title: label, "aria-label": label, onClick: action, ...attrs }, contents);
}
const num = (i: number) => String(i + 1).padStart(2, "0");
const ribbon = (theme: Brand["theme"]) => h("svg", { class: "ribbon", viewBox: "0 0 480 480", fill: "none", "aria-hidden": true }, [
  h("defs", [h("linearGradient", { id: "silk", x2: ".85", y2: "1" }, ({
    Orbit: ["#7ef3fd", "#9893ff", "#ba80ff", "#ffabbf"], Lagoon: ["#6bf8ff", "#50e0bc", "#90eee2", "#fff1ae"],
    Ember: ["#ffc497", "#ee958c", "#fa83a6", "#ffe3ae"], Graphite: ["#c5d9f8", "#739eff", "#9fb3d1", "#d9efff"],
  })[theme].map((color, i) =>
    h("stop", { offset: i / 3, "stop-color": color })))]),
  h("g", { stroke: "url(#silk)", "stroke-width": "1.4" }, Array.from({ length: 55 }, (_, j) => h("ellipse", {
    cx: 240 + Math.cos(j * .072) * 46, cy: 237 + Math.sin(j * .072) * 42, rx: 185 - j * .68, ry: 68 + j * .87,
    transform: "rotate(" + (j * 2.25 - 60) + " 240 240)",
  }))),
]);

type Note = { text: string; finding: string | null };
type Defaults = { brand?: Brand; revision: number; writable: boolean };
type Data = { brief: Brief; deck: Deck; revision: number; writable: boolean; defaults: Defaults; notes: Record<string, Note> };
type Decks = Record<Audience, Awaited<ReturnType<typeof compile>>>;
const decks = shallowRef<Decks>();
const data = ref<Data>();
const mode = ref<Audience>("executive");
const index = ref(0), presenting = ref(false), expanded = ref(false), collapsed = ref(false), loading = ref(false);
const message = ref(""), saveState = ref(""), dirty = new Map<string, Note>();
let timer: number | undefined, running: Promise<boolean> | undefined;
async function drain() {
  saveState.value = "Saving…";
  try {
    while (dirty.size) {
      const [section, note] = dirty.entries().next().value!;
      await flawtrail.call("saveNote", { section, ...note });
      if (dirty.get(section) === note) dirty.delete(section);
    }
    saveState.value = "Saved";
    watchChanges();
    return true;
  } catch {
    saveState.value = "Unsaved";
    return false;
  }
}
function flush() {
  clearTimeout(timer);
  if (!dirty.size) return Promise.resolve(true);
  return running ??= drain().finally(() => { running = undefined; });
}
function edit(section: string, text: string) {
  const note = { text, finding: section === "Key finding" ? data.value!.brief.lead!.id : null };
  data.value!.notes[section] = note;
  dirty.set(section, note);
  saveState.value = "Saving…";
  watchChanges();
  clearTimeout(timer);
  timer = window.setTimeout(flush, 550);
}
async function load() {
  if (loading.value) return;
  loading.value = true;
  message.value = "";
  try {
    if (!await flush()) return;
    const source = await flawtrail.call<Data>("deck");
    const { executive, technical } = compileDeck(source.deck);
    const previous = decks.value?.[mode.value].slides[index.value]?.section;
    index.value = Math.max(0, executive.slides.findIndex(s => s.section === previous));
    pending.value = [];
    data.value = source;
    conflict.value = false;
    watchChanges();
    decks.value = { executive, technical };
    saveState.value = "";
  } catch (error) {
    message.value = "Could not load this debrief. " + (error instanceof Error ? error.message : "");
  } finally { loading.value = false; }
}
function go(i: number) {
  const length = decks.value?.[mode.value].slides.length ?? 0;
  if (i >= 0 && i < length) {
    index.value = i;
    reveal();
  }
}
function present(value: boolean, fromHost = false) {
  expanded.value = false;
  if (!fromHost) void flawtrail.focusMode(value ? () => present(false, true) : null).then(() => {
    expanded.value = value && presenting.value;
  }).catch(() => {
    if (value) flawtrail.toast("Presenting inside this tab. Focus mode is unavailable.", "error");
  });
  presenting.value = value;
  window.scrollTo(0, 0);
  requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(value ? ".pager button:not(:disabled)" : ".present")?.focus({ preventScroll: true }));
}
window.addEventListener("keydown", e => {
  if (panel.value || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey || !decks.value) return;
  if (e.key === "Escape" && presenting.value) present(false);
  else if (e.key === "ArrowRight" || e.key === "PageDown") go(index.value + 1);
  else if (e.key === "ArrowLeft" || e.key === "PageUp") go(index.value - 1);
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(decks.value[mode.value].slides.length - 1);
  else return;
  e.preventDefault();
});
let touch: Touch | undefined;
function swipe(e: TouchEvent) {
  const start = touch, end = e.changedTouches[0];
  touch = undefined;
  if (!start || !end) return;
  const dx = start.clientX - end.clientX;
  if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(start.clientY - end.clientY) * 1.4) go(index.value + Math.sign(dx));
}
const pending = shallowRef<Action[]>([]), conflict = ref(false);
const panel = ref<"theme" | "history" | "remove" | "default" | "reload" | null>(null);
const preview = shallowRef<Deck>();
const selectedVersion = ref(0);
const versions = shallowRef<DocumentVersion[]>([]);
const problem = ref("");
const update = ref("");
let clearUpdate: number | undefined;
function announce(text: string) {
  update.value = text;
  clearTimeout(clearUpdate);
  clearUpdate = window.setTimeout(() => { update.value = ""; }, 3800);
}
const design = ref<Brand>();
const compileDeck = (deck: Deck) => ({
  executive: compile(deck.brief, "executive", deck), technical: compile(deck.brief, "technical", deck),
});
const pageAt = () => data.value!.deck.pages[index.value]!;
const noteKey = () => pageAt().section === "Custom" ? pageAt().id : pageAt().section;
const reason = (e: unknown) => e instanceof Error ? e.message : "Unable to save the changes.";
function reveal() {
  void nextTick(() => {
    const active = document.querySelector<HTMLElement>(".thumb[aria-current]");
    if (active && active.parentElement!.scrollWidth > active.parentElement!.clientWidth)
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}
function watchChanges() {
  flawtrail.unsaved(pending.value.length || dirty.size ? async () => await flush() && await saveChanges() : null);
}
function replace(deck: Deck, selected: string) {
  const ready = data.value!;
  const rendered = compileDeck(deck);
  if (deck.brief.lead?.id !== ready.brief.lead?.id) delete ready.notes["Key finding"];
  ready.deck = deck;
  ready.brief = deck.brief;
  decks.value = rendered;
  const i = deck.pages.findIndex(p => p.id === selected);
  index.value = i < 0 ? Math.min(index.value, deck.pages.length - 1) : i;
  reveal();
}
function apply(action: Action) {
  if (!data.value?.writable || loading.value) return false;
  update.value = "";
  try {
    if (pending.value.length >= 100) throw new Error("Save this version before making more changes.");
    const copy = structuredClone(toRaw(data.value.deck));
    change(copy, action);
    replace(copy, action.newId ?? pageAt().id);
    pending.value = [...pending.value, action];
    message.value = "";
    watchChanges();
    return true;
  } catch (e) {
    if (panel.value) problem.value = reason(e);
    else message.value = reason(e);
    return false;
  }
}
type Result = { conflict: true } | { conflict: false; deck: Deck; revision: number };
async function persist(op: "save" | "restore" | "refresh", version?: number) {
  const ready = data.value!;
  if (loading.value || conflict.value) return false;
  loading.value = true;
  try {
    const result = await flawtrail.call<Result>(op, { revision: ready.revision, actions: pending.value, version });
    if (result.conflict) {
      conflict.value = true;
      panel.value = null;
      message.value = "A newer version exists. Download your draft before reloading.";
      return false;
    }
    replace(result.deck, pageAt().id);
    ready.revision = result.revision;
    pending.value = [];
    watchChanges();
    message.value = "";
    panel.value = null;
    if (op !== "save") announce(op === "refresh" ? "Linked fields updated" : "Version restored");
    return true;
  } catch (e) {
    if (panel.value) problem.value = reason(e);
    else message.value = reason(e);
    return false;
  } finally { loading.value = false; }
}
async function saveChanges() {
  finish();
  return pending.value.length === 0 || await persist("save");
}
async function refreshFindings() {
  if (!await saveChanges()) return;
  if (!data.value?.writable) return load();
  await persist("refresh");
}
function add(duplicate = false) {
  const newId = "custom-" + Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join("-");
  if (apply({ op: duplicate ? "duplicate" : "add", slide: pageAt().id, newId }) && !duplicate) {
    void nextTick(() => begin("title"));
  }
}
function openPanel(name: typeof panel.value) {
  problem.value = "";
  panel.value = name;
  void nextTick(() => {
    const dialog = document.querySelector("dialog");
    if (dialog && !dialog.open) dialog.showModal();
  });
}
async function history() {
  if (loading.value) return;
  try {
    versions.value = await flawtrail.call<DocumentVersion[]>("history");
    selectedVersion.value = 0;
    preview.value = undefined;
    openPanel("history");
  } catch (e) { message.value = reason(e); }
}
async function inspect(version: number) {
  selectedVersion.value = version;
  preview.value = undefined;
  problem.value = "";
  try {
    const deck = await flawtrail.call<Deck>("preview", { version });
    if (version === selectedVersion.value) preview.value = deck;
  } catch (e) { problem.value = reason(e); }
}

const field = ref(""), draft = ref("");
function begin(key: string) {
  if (presenting.value || loading.value || !data.value?.writable) return;
  const slide = decks.value![mode.value].slides[index.value]!;
  draft.value = key === "title" ? slide.title : key === "body" ? slide.body : slide.lines[Number(key)] ?? "";
  field.value = key;
  void nextTick(() => {
    const input = document.querySelector<HTMLTextAreaElement>(".inline");
    input?.focus();
    input?.select();
  });
}
function finish() {
  const key = field.value;
  if (!key) return;
  field.value = "";
  const text = draft.value.trim();
  const slide = decks.value![mode.value].slides[index.value]!;
  const action: Action = { op: "edit", slide: pageAt().id, audience: mode.value };
  if (key === "title" || key === "body") {
    if (text === slide[key] || (key === "title" && !text)) return;
    action[key] = text;
  } else {
    const i = Number(key);
    if (text === (slide.lines[i] ?? "")) return;
    action.lines = [...slide.lines];
    if (text) action.lines[i] = text;
    else action.lines.splice(i, 1);
  }
  apply(action);
}
function inline(key: string, value: string) {
  const tag = key === "title" ? "h2" : key === "body" ? "p" : "span";
  if (presenting.value || !data.value?.writable) return value ? h(tag, value) : null;
  const label = key === "title" ? "Slide title" : key === "body" ? "Description" : "Bullet " + (Number(key) + 1);
  if (field.value === key) return h("textarea", {
    key, class: ["inline", tag], "aria-label": label, maxlength: key === "body" ? 280 : 120, value: draft.value,
    onInput: (e: Event) => { draft.value = (e.target as HTMLTextAreaElement).value; },
    onBlur: finish,
    onKeydown: (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") { e.stopPropagation(); field.value = ""; }
      if (e.key === "Enter") { e.preventDefault(); finish(); }
    },
  });
  return h(tag, { tabindex: 0, title: "Edit " + label.toLowerCase(), class: ["editable", !value && "empty"],
    onClick: () => begin(key), onKeydown: (e: KeyboardEvent) => { if (e.key === "Enter") begin(key); } }, value || "Add description");
}
function sheet(slide: Slide, brief: Brief) {
  const brand = data.value!.deck.brand;
  const dark = slide.section === "Opening" || slide.section === "Close";
  const summary = slide.section === "Summary" && !pageAt()[mode.value].lines;
  const accent = brand.accent;
  const row = (line: string, i: number) => h("div", { class: "line" }, [
    h("b", slide.section === "Key finding" && i < 2 ? (i ? "Details" : "Status") : num(i)),
    inline(String(i), line.replace(/Due (\d{4})-(\d{2})-(\d{2})$/, "Due $1‑$2‑$3").replace(/CWE-(\d+)/g, "CWE‑$1")),
  ]);
  const rows = summary ? levels.filter(l => brief.counts[l]).map(level =>
    h("div", { class: "bar " + level }, [h("b", level), h("span", [h("i", { style: { width: (brief.counts[level] / Math.max(...Object.values(brief.counts))) * 100 + "%" } })]), h("strong", String(brief.counts[level]))])) :
    slide.lines.map(row);
  if (field.value === String(slide.lines.length)) rows.push(row("", slide.lines.length));
  const dense = slide.body.length + slide.lines.join("").length + slide.title.length;
  const bright = lightCover(brand.background);
  return h("article", {
    class: ["slide", dark && "dark", dark && bright && "bright", slide.title.length > 46 && "long",
      slide.title.length > 76 && "longer", dense > 310 && "dense", dense > 515 && "compact"],
    style: { "--night": brand.background, "--tone": accent, fontFamily: fontFamily[brand.font] },
    key: pageAt().id + mode.value, "aria-live": "polite",
    onTouchstart: (e: TouchEvent) => { touch = !field.value && e.touches.length === 1 ? e.touches[0] : undefined; }, onTouchend: swipe,
  }, [
    dark && h("div", { class: "art" }, [ribbon(brand.theme)]),
    h("div", { class: "kicker" }, [brand.logo && h("img", { src: brand.logo, alt: "Customer logo" }),
      (brand.name || "Flawtrail") + "   /   " + (dark ? mode.value : slide.section === "Custom" ? "Briefing" : slide.section)]),
    h("div", { class: "copy" }, [inline("title", slide.title), inline("body", slide.body), rows.length > 0 && h("div", { class: "rows" }, rows)]),
    h("div", { class: "folio" }, [h("span", brief.code + "   /   Confidential"), h("span", num(index.value))]),
  ]);
}
function tools(slide: Slide, count: number) {
  const page = pageAt(), id = page.id;
  const move = (by: number) => apply({ op: "move", slide: id, position: index.value + 1 + by });
  const manual = page.section !== "Custom" && Object.keys(page[mode.value]).length;
  return h("div", { class: "editbar" }, [
    button("Edit slide title", () => begin("title"), [icon("pen"), "Edit"], "editTitle"),
    slide.section !== "Summary" && button("Add bullet", () => begin(String(slide.lines.length)), [icon("add"), "Bullet"], "", { disabled: slide.lines.length >= 5 }),
    !!manual && button("Reset slide to findings", () => apply({ op: "reset", slide: id, audience: mode.value }), [icon("undo")], "icon"),
    h("span", { class: "grow" }),
    button("Move slide earlier", () => move(-1), [icon("previous")], "icon", { disabled: !index.value }),
    button("Move slide later", () => move(1), [icon("next")], "icon", { disabled: index.value === count - 1 }),
    button("Duplicate slide", () => add(true), [icon("copy")], "icon"),
    button("Delete slide", () => openPanel("remove"), [icon("trash")], "icon", { disabled: count === 1 }),
  ]);
}
function speaker(slide: Slide, notes: Data["notes"]) {
  return h("section", { class: "notes" }, [
    h("div", { class: "row" }, [icon("pen"), h("label", { for: "note" }, "Speaker notes"),
      saveState.value === "Unsaved" ? button("Retry saving", flush, ["Retry saving"], "retry") : h("small", { role: "status" }, saveState.value),
      h("small", { class: "private" }, [icon("lock"), "Private"]),
      button(collapsed.value ? "Expand notes" : "Collapse notes", () => { collapsed.value = !collapsed.value; }, [icon(collapsed.value ? "down" : "up")], "icon", { "aria-expanded": !collapsed.value })]),
    !collapsed.value && h("textarea", { id: "note", value: notes[noteKey()]?.text ?? "", disabled: loading.value, maxlength: 1800,
      placeholder: "Add a reminder for this slide. Only you can see it.", onInput: (e: Event) => edit(noteKey(), (e.target as HTMLTextAreaElement).value), onBlur: flush }),
  ]);
}
function customize() {
  design.value = { ...data.value!.deck.brand };
  openPanel("theme");
}
async function logo(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  const target = design.value;
  if (!file || !target) return;
  try {
    if (file.size > 6 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error();
    const image = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 320 / image.width, 144 / image.height);
      for (let factor = scale; factor >= scale / 4; factor *= .7) {
        canvas.width = Math.max(1, Math.round(image.width * factor));
        canvas.height = Math.max(1, Math.round(image.height * factor));
        canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
        const src = canvas.toDataURL("image/png");
        if (src.length <= 36000) { target.logo = src; problem.value = ""; return; }
      }
      throw new Error();
    } finally { image.close(); }
  } catch { problem.value = "Choose a PNG, JPEG or WebP logo under 6 MB."; }
}
function sample(brand: Brand, title: string) {
  return h("div", { class: "sample", style: { background: brand.background, fontFamily: fontFamily[brand.font], color: lightCover(brand.background) ? "#17182c" : "white" } }, [
    h("div", { class: "orb", style: { background: "repeating-radial-gradient(ellipse, transparent 0 4px, " + brand.accent + " 4px 6px)" } }),
    h("div", { class: "stamp" }, [brand.logo && h("img", { src: brand.logo, alt: "Brand preview" }), brand.name || "Flawtrail"]),
    h("strong", title),
  ]);
}
async function applyDesign(saveDefault = false) {
  const value = design.value!;
  if (!apply({ ...value, op: "brand" })) return;
  if (!saveDefault) { panel.value = null; return; }
  const ready = data.value!;
  if (!await saveChanges()) return;
  try {
    loading.value = true;
    ready.defaults = await flawtrail.call<Defaults>("defaults", { revision: ready.revision, version: ready.defaults.revision });
    announce("Customer default saved");
  } catch (e) { message.value = reason(e); }
  finally { loading.value = false; }
}
function themeEditor() {
  const b = design.value!, ready = data.value!;
  const colour = (label: string, key: "accent" | "background") => h("label", { class: "colour" }, [label,
    h("span", [h("input", { type: "color", value: b[key], "aria-label": label, onInput: (e: Event) => { b[key] = (e.target as HTMLInputElement).value; } }), b[key].toUpperCase()])]);
  return [
    sample(b, decks.value![mode.value].slides[0]!.title),
    h("div", { class: "themes" }, (Object.keys(palettes) as Brand["theme"][]).map(name =>
      button(name, () => Object.assign(b, palettes[name], { theme: name }),
        [h("i", { style: { background: "linear-gradient(130deg," + palettes[name].background + " 52%," + palettes[name].accent + " 52%)" } }), name],
        "swatch", { "aria-pressed": b.theme === name }))),
    h("label", ["Customer label", h("input", { type: "text", maxlength: 60, value: b.name, placeholder: ready.brief.customer,
      onInput: (e: Event) => { b.name = (e.target as HTMLInputElement).value; } })]),
    h("div", { class: "row logo" }, [h("label", { class: "picker" }, [icon("add"), b.logo ? "Replace logo" : "Upload logo",
      h("input", { type: "file", "aria-label": "Upload logo", accept: "image/png,image/jpeg,image/webp", onChange: logo })]),
      b.logo ? button("Remove logo", () => { b.logo = ""; }, ["Remove"]) : h("small", "PNG, JPEG or WebP")]),
    h("div", { class: "colours" }, [colour("Accent", "accent"), colour("Cover", "background")]),
    h("label", ["Typeface", h("select", { value: b.font, onChange: (e: Event) => { b.font = (e.target as HTMLSelectElement).value as Brand["font"]; } },
      fonts.map(font => h("option", { value: font }, font)))]),
    h("div", { class: "row defaults" }, [
      ready.defaults?.brand && button("Use customer default", () => { design.value = { ...ready.defaults.brand! }; }, ["Use customer default"], "source"),
      ready.defaults?.writable && button("Set customer default", () => openPanel("default"), ["Set customer default"], "source"),
    ]),
    button("Apply design", () => applyDesign(), [icon("check"), "Apply design"], "primary"),
  ];
}
function historyView() {
  const current = data.value!.revision;
  const saved = preview.value;
  return [
    !versions.value.length && h("p", "Your first saved edit will appear here."),
    h("div", { class: "versions" }, versions.value.map(v => button("Version " + v.revision, () => inspect(v.revision), [
      h("b", "v" + v.revision), h("span", [v.author, h("small", new Date(v.updatedAt).toLocaleString())]),
      v.revision === current ? h("small", "Current") : icon("next"),
    ], "version", { "aria-pressed": v.revision === selectedVersion.value }))),
    saved && h("section", { class: "snapshot" }, [
      sample(saved.brand, slidesFor(saved, mode.value)[0]!.title),
      h("ol", slidesFor(saved, mode.value).map(s => h("li", [h("strong", s.title), h("p", s.body), ...s.lines.map(l => h("small", l))]))),
      selectedVersion.value < current && data.value!.writable && h("div", [
        h("small", pending.value.length ? "Save your draft before restoring." : "Restoring creates a new version."),
        button("Restore version " + selectedVersion.value, () => persist("restore", selectedVersion.value),
          [icon("history"), "Restore version " + selectedVersion.value], "primary", { disabled: !!pending.value.length || loading.value }),
      ]),
    ]),
  ];
}
function modal() {
  const name = panel.value;
  if (!name) return null;
  const titles = { theme: "Design & branding", history: "Version history", remove: "Delete this slide?", reload: "Discard local edits?", default: "Set customer default?" };
  const close = () => { panel.value = null; };
  const content = name === "theme" ? themeEditor() : name === "history" ? historyView() :
    name === "default" ? [
      h("p", "Save the deck and use this design for new presentations for " + data.value!.brief.customer + ". Existing versions stay unchanged."),
      button("Save customer default", () => applyDesign(true), ["Save customer default"], "primary", { disabled: loading.value }),
    ] : name === "reload" ? [
      h("p", "This reloads the latest saved presentation and discards your local changes."),
      button("Discard and reload", () => { close(); void load(); }, ["Discard and reload"], "primary"),
    ] : [
      h("p", "This removes the slide from both audiences. Earlier saved versions remain available."),
      button("Confirm deletion", () => { apply({ op: "remove", slide: pageAt().id }); close(); }, ["Delete slide"], "primary delete"),
    ];
  return h("dialog", { "aria-label": titles[name], onCancel: close }, [
    h("div", { class: "modalhead" }, [h("h2", titles[name]), button("Close dialog", close, [icon("exit")], "icon")]),
    problem.value && h("p", { class: "error", role: "alert" }, problem.value),
    ...content,
  ]);
}
function view() {
  const ready = data.value, deck = decks.value?.[mode.value];
  const error = message.value && h("div", { class: "error", role: "alert" }, [message.value, conflict.value ? button("Reload latest", () => openPanel("reload"), ["Reload latest"]) :
    button("Dismiss", () => { message.value = ""; if (!ready) void load(); }, [ready ? "Dismiss" : "Try again"])]);
  if (!ready || !deck) return error || h("p", { role: "status" }, "Preparing your debrief…");
  const { brief } = ready, { slides } = deck;
  const at = index.value, slide = slides[at]!, show = presenting.value;
  const finding = slide.section === "Key finding" && brief.lead;
  const title = finding ? "Finding " + (finding.ref || "overview") : "Engagement overview";
  const link = finding ? "/findings/" + finding.id : "/engagements/" + brief.id;
  const toggle = (a: Audience, text: string) => button(text, () => { mode.value = a; }, [text], "", { "aria-pressed": mode.value === a });
  const download = async () => {
    try { await flawtrail.download("slides.md", deck.source); }
    catch { flawtrail.toast("Could not download slides.md. Try again.", "error"); }
  };
  const disabled = loading.value || !ready.writable;
  const brand = ready.deck.brand;
  return h("main", { class: show ? "presenting" : "edit", style: { "--night": brand.background, "--tone": brand.accent } }, [
    !show && error,
    !show && h("header", [
      h("div", { class: "name" }, [h("h1", "Engagement debrief"), h("small", { role: "status" }, update.value || (brief.code + "  ·  " + slides.length + " slides  ·  " + (ready.revision ? "v" + ready.revision : "Live") + (pending.value.length ? "  ·  Unsaved" : "")))]),
      h("div", { class: "actions" }, [
        h("div", { class: "switch", role: "group", "aria-label": "Audience" }, [toggle("executive", "Executive"), toggle("technical", "Technical")]),
        button("Refresh findings", refreshFindings, [icon("refresh")], "icon refresh", { disabled: loading.value }),
        button("Download slides.md", download, [icon("save")], "icon download"),
        button("Present", () => present(true), [icon("play"), "Present"], "present"),
      ]),
    ]),
    !show && h("div", { class: "strip" }, [
      ready.writable && button("Add slide", () => add(), [icon("add"), "Slide"], "outline", { disabled }),
      ready.writable && button("Design and branding", customize, [h("i", { class: "chip" }), "Design"], "", { disabled }),
      button("Version history", history, [icon("history"), "History"], "", { disabled: loading.value }),
      h("span", { class: "grow" }),
      ready.writable ? button("Save version", saveChanges, [icon("check"), pending.value.length || field.value ? "Save" : ready.revision ? "Saved" : "Save"],
        "commit", { disabled: disabled || (!pending.value.length && !field.value) || conflict.value }) : h("small", "Read only"),
    ]),
    h("div", { class: "desk" }, [
      !show && h("nav", { "aria-label": "Slides" }, [
        h("div", { class: "railTitle" }, ["Slides", h("small", num(slides.length - 1))]),
        ...slides.map((s, i) => button("Slide " + (i + 1) + " · " + s.section, () => go(i), [
          h("span", { class: ["mini", (s.section === "Opening" || s.section === "Close") && "night"] }, [h("strong", s.title), h("i")]),
          h("span", { class: "caption" }, [num(i), h("span", s.section === "Custom" ? s.title : s.section)])], "thumb", { "aria-current": at === i ? "step" : undefined })),
      ]),
      h("div", { class: "stage" }, [
        !show && ready.writable && tools(slide, slides.length),
        h("div", { class: "canvas" }, [sheet(slide, brief)]),
        h("div", { class: "row controls" }, [
          show ? expanded.value ? h("span", { class: "section" }, slide.section) :
            button("Exit presentation", () => present(false), [icon("exit"), "Exit"], "exit") :
            button(title, () => flawtrail.open(link), [icon("link"), title], "source"),
          h("div", { class: "pager" }, [button("Previous slide", () => go(at - 1), [icon("previous")], "icon", { disabled: at === 0 }),
            h("span", (at + 1) + " / " + slides.length),
            button("Next slide", () => go(at + 1), [icon("next")], "icon", { disabled: at === slides.length - 1 })]),
        ]),
        !show && speaker(slide, ready.notes),
      ]),
    ]),
    !show && modal(),
  ]);
}

await flawtrail.ready;
const root = document.createElement("div");
document.body.appendChild(root);
createApp({ render: view }).mount(root);
void load();
