import { createApp, h, ref, shallowRef, type VNode } from "vue";
import { flawtrail } from "@flawtrail/plugin-kit/view";
import { levels, type Audience, type Brief, type Section, type Slide } from "../src/deck.ts";
import { compile } from "./slidev.ts";
import "./style.css";

const icons = {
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
const ribbon = () => h("svg", { class: "ribbon", viewBox: "0 0 480 480", fill: "none", "aria-hidden": true }, [
  h("defs", [h("linearGradient", { id: "silk", x2: ".85", y2: "1" }, ["#7ef3fd", "#9893ff", "#ba80ff", "#ffabbf"].map((color, i) =>
    h("stop", { offset: i / 3, "stop-color": color })))]),
  h("g", { stroke: "url(#silk)", "stroke-width": "1.4" }, Array.from({ length: 55 }, (_, j) => h("ellipse", {
    cx: 240 + Math.cos(j * .072) * 46, cy: 237 + Math.sin(j * .072) * 42, rx: 185 - j * .68, ry: 68 + j * .87,
    transform: "rotate(" + (j * 2.25 - 60) + " 240 240)",
  }))),
]);

type Note = { text: string; finding: string | null };
type Data = { brief: Brief; notes: Partial<Record<Section, Note>> };
type Decks = Record<Audience, Awaited<ReturnType<typeof compile>>>;
const decks = shallowRef<Decks>();
const data = ref<Data>();
const mode = ref<Audience>("executive");
const index = ref(0), presenting = ref(false), expanded = ref(false), collapsed = ref(false), loading = ref(false);
const message = ref(""), saveState = ref(""), dirty = new Map<Section, Note>();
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
    flawtrail.unsaved(null);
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
function edit(section: Section, text: string) {
  const note = { text, finding: section === "Key finding" ? data.value!.brief.lead!.id : null };
  data.value!.notes[section] = note;
  dirty.set(section, note);
  saveState.value = "Saving…";
  flawtrail.unsaved(flush);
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
    const [executive, technical] = await Promise.all([compile(source.brief, "executive"), compile(source.brief, "technical")]);
    const previous = decks.value?.[mode.value].slides[index.value]?.section;
    index.value = Math.max(0, executive.slides.findIndex(s => s.section === previous));
    data.value = source;
    decks.value = { executive, technical };
    saveState.value = "";
  } catch (error) {
    message.value = "Could not load this debrief. " + (error instanceof Error ? error.message : "");
  } finally { loading.value = false; }
}
function go(i: number) {
  const length = decks.value?.[mode.value].slides.length ?? 0;
  if (i >= 0 && i < length) index.value = i;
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
  if (e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey || !decks.value) return;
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
function sheet(slide: Slide, brief: Brief) {
  const dark = slide.section === "Opening" || slide.section === "Close";
  const summary = slide.section === "Summary";
  const rows = summary ? levels.filter(l => brief.counts[l]).map(level =>
    h("div", { class: "bar " + level }, [h("b", level), h("span", [h("i", { style: { width: (brief.counts[level] / Math.max(...Object.values(brief.counts))) * 100 + "%" } })]), h("strong", String(brief.counts[level]))])) :
    slide.lines.map((line, i) => h("div", { class: "line" }, [h("b", slide.section === "Action plan" ? num(i) : i ? "Details" : "Status"), h("span", line.replace(/Due (\d{4})-(\d{2})-(\d{2})$/, "Due $1‑$2‑$3").replace(/CWE-(\d+)/g, "CWE‑$1"))]));
  return h("article", { class: ["slide", dark && "dark", slide.title.length > 46 && "long", slide.title.length > 76 && "longer"],
    key: slide.section + mode.value, "aria-live": "polite", onTouchstart: (e: TouchEvent) => { touch = e.touches.length === 1 ? e.touches[0] : undefined; }, onTouchend: swipe }, [
    dark && h("div", { class: "art" }, [ribbon()]),
    h("div", { class: "kicker" }, "Flawtrail   /   " + (dark ? mode.value : slide.section)),
    h("div", { class: "copy" }, [h("h2", slide.title), slide.body && h("p", slide.body), rows.length > 0 && h("div", { class: "rows" }, rows)]),
    h("div", { class: "folio" }, [h("span", brief.code + "   /   Confidential"), h("span", num(index.value))]),
  ]);
}
function speaker(slide: Slide, notes: Data["notes"]) {
  return h("section", { class: "notes" }, [
    h("div", { class: "row" }, [icon("pen"), h("label", { for: "note" }, "Speaker notes"),
      saveState.value === "Unsaved" ? button("Retry saving", flush, ["Retry saving"], "retry") : h("small", { role: "status" }, saveState.value),
      h("small", { class: "private" }, [icon("lock"), "Private"]),
      button(collapsed.value ? "Expand notes" : "Collapse notes", () => { collapsed.value = !collapsed.value; }, [icon(collapsed.value ? "down" : "up")], "icon", { "aria-expanded": !collapsed.value })]),
    !collapsed.value && h("textarea", { id: "note", value: notes[slide.section]?.text ?? "", disabled: loading.value, maxlength: 1800,
      placeholder: "Add a reminder for this slide. Only you can see it.", onInput: (e: Event) => edit(slide.section, (e.target as HTMLTextAreaElement).value), onBlur: flush }),
  ]);
}
function view() {
  const ready = data.value, deck = decks.value?.[mode.value];
  const error = message.value && h("div", { class: "error", role: "alert" }, [message.value, button("Try again", load, ["Try again"])]);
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
  return h("main", { class: show ? "presenting" : "edit" }, [
    !show && error,
    !show && h("header", [
      h("div", { class: "name" }, [h("h1", "Engagement debrief"), h("small", brief.code + "  ·  " + slides.length + " slides  ·  Slidev")]),
      h("div", { class: "actions" }, [
        h("div", { class: "switch", role: "group", "aria-label": "Audience" }, [toggle("executive", "Executive"), toggle("technical", "Technical")]),
        button("Refresh findings", load, [icon("refresh")], "icon refresh", { disabled: loading.value }),
        button("Download slides.md", download, [icon("save")], "icon download"),
        button("Present", () => present(true), [icon("play"), "Present"], "present"),
      ]),
    ]),
    h("div", { class: "desk" }, [
      !show && h("nav", { "aria-label": "Slides" }, [
        h("div", { class: "railTitle" }, ["Slides", h("small", num(slides.length - 1))]),
        ...slides.map((s, i) => button("Slide " + (i + 1) + " · " + s.section, () => go(i), [
          h("span", { class: ["mini", (i === 0 || i === slides.length - 1) && "night"] }, [h("strong", s.section), h("i")]),
          h("span", { class: "caption" }, [num(i), h("span", s.section)])], "thumb", { "aria-current": at === i ? "step" : undefined })),
      ]),
      h("div", { class: "stage" }, [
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
  ]);
}

await flawtrail.ready;
const root = document.createElement("div");
document.body.appendChild(root);
createApp({ render: view }).mount(root);
void load();
