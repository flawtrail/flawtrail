<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Component } from "vue";
import { Dialog as ArkDialog } from "@ark-ui/vue/dialog";
import { ArrowUpRight, CircleAlert, Crop, Droplets, Info, MousePointer2, RectangleHorizontal, Redo2, Square, Trash2, Undo2, X, ZoomIn, ZoomOut } from "@lucide/vue";
import Button from "./Button.vue";
import Dialog from "./Dialog.vue";
import Kbd from "./Kbd.vue";
import Spinner from "./Spinner.vue";
import Tooltip from "./Tooltip.vue";
import { useLayer } from "../layers";
import { EDGE, PictureError, blurCanvas, blurredBlocks, closePicture, edgeWidth, markedUp, openPicture, type OpenPicture } from "../picture/canvas";
import {
  MARK_COLORS,
  arrowShape,
  boundsOf,
  colored,
  grown,
  handlesOf,
  inOrder,
  inside,
  lineWidth,
  markAt,
  moved,
  pixelsOf,
  placed,
  resized,
  settled,
  withMark,
  within,
  type Handle,
  type Mark,
  type MarkKind,
  type Point,
} from "../picture/marks";

// Hide parts of a picture, and point at others. Black out is the tool at hand
// when it opens: drag over the password and save. What is saved is a new flat
// picture; the marks only exist while this is open.

const props = withDefaults(
  defineProps<{
    /** Fetches the picture. It may take a while. */
    load: () => Promise<Blob>;
    /** Of the file that comes out. Its ending is replaced. */
    name?: string;
    title?: string;
    /** On the button that saves. */
    action?: string;
    /** The picture may also be used as it is: `save` then gets null. */
    optional?: boolean;
    maxBytes?: number;
    /** What people should know before they save. */
    notes?: { text: string; warning?: boolean }[];
    /** Stays open, with every mark, when this fails. */
    save: (file: File | null) => Promise<void>;
  }>(),
  { name: "picture", title: "Black out or mark up", action: "Save", maxBytes: 25 * 1024 * 1024 },
);
const emit = defineEmits<{ close: [] }>();

type Tool = MarkKind | "select";
const TOOLS: { id: Tool; label: string; key: string; icon: Component; solid?: boolean; hint: string }[] = [
  { id: "blackout", label: "Black out", key: "B", icon: RectangleHorizontal, solid: true, hint: "Drag over what nobody should see, or click two corners. It is removed from the saved picture, not just covered." },
  { id: "blur", label: "Blur", key: "L", icon: Droplets, hint: "Use Black out for passwords. A blur still shows roughly which colours were there." },
  { id: "box", label: "Box", key: "R", icon: Square, hint: "Drag around what matters, or click two corners." },
  { id: "arrow", label: "Arrow", key: "A", icon: ArrowUpRight, hint: "Drag towards what it should point at, or click where it starts and where it ends." },
  { id: "crop", label: "Crop", key: "C", icon: Crop, hint: "Drag over the part to keep, or click two corners. The rest isn't in the saved picture." },
  { id: "select", label: "Select", key: "V", icon: MousePointer2, hint: "Click a mark to move it, change its size or delete it." },
];
const NAMES: Record<MarkKind, string> = { blackout: "Black out", blur: "Blur", box: "Box", arrow: "Arrow", crop: "Crop" };

const open = ref(true);
const layer = useLayer(open);
const picture = shallowRef<OpenPicture | null>(null);
const failed = ref("");
const error = ref("");
const busy = ref(false);
/** Said to screen readers. */
const said = ref("");
const stage = ref<HTMLElement | null>(null);
const sheet = ref<HTMLElement | null>(null);
const saveButton = ref<{ $el: HTMLElement } | null>(null);

let gone = false;
onMounted(async () => {
  try {
    const p = await openPicture(await props.load());
    if (gone) return closePicture(p);
    picture.value = p;
    await nextTick();
    startZoom();
    (props.optional ? saveButton.value?.$el : stage.value)?.focus();
  } catch (e) {
    failed.value = e instanceof Error && e.message ? e.message : "That picture couldn't be opened.";
  }
});
onBeforeUnmount(() => {
  gone = true;
  if (picture.value) closePicture(picture.value);
});

// ── Marks ───────────────────────────────────────────────────────────
const tool = ref<Tool>("blackout");
const color = ref<string>(MARK_COLORS[0].value);
const marks = shallowRef<Mark[]>([]);
const past = shallowRef<Mark[][]>([]);
const future = shallowRef<Mark[][]>([]);
const selectedId = ref<number | null>(null);
/** The mark being drawn, moved or resized, until it is let go. */
const live = shallowRef<Mark | null>(null);
let nextId = 1;
let step = { name: "", at: 0 };

const shown = computed(() => {
  return live.value ? withMark(marks.value, live.value) : marks.value;
});
const selected = computed(() => shown.value.find((m) => m.id === selectedId.value) ?? null);

/** `name`: the same key again and again is one step back. */
function change(next: Mark[], name = "") {
  const goesOn = !!name && name === step.name && Date.now() - step.at < 900;
  if (!goesOn) past.value = [...past.value, marks.value];
  step = { name, at: Date.now() };
  future.value = [];
  marks.value = next;
}
function put(mark: Mark, name = "") {
  const m = settled(mark, picture.value!);
  change(withMark(marks.value, m), name);
  selectedId.value = m.id;
}
function travel(from: typeof past, to: typeof past, word: string) {
  const target = from.value.at(-1);
  if (!target || live.value) return;
  from.value = from.value.slice(0, -1);
  to.value = [...to.value, marks.value];
  marks.value = target;
  step = { name: "", at: 0 };
  if (!target.some((m) => m.id === selectedId.value)) deselect();
  said.value = `${word}. ${count(target.length)}.`;
}
const undo = () => travel(past, future, "Undone");
const redo = () => travel(future, past, "Redone");
const count = (n: number) => (n === 1 ? "1 mark" : `${n} marks`);

function removeSelected() {
  const m = selected.value;
  if (!m || live.value) return;
  change(marks.value.filter((x) => x.id !== m.id));
  deselect();
  said.value = `${NAMES[m.kind]} deleted. ${count(marks.value.length)}.`;
}
/** Focus goes back to the picture when it was on the mark. */
function deselect() {
  if (sheet.value?.contains(document.activeElement)) stage.value?.focus();
  selectedId.value = null;
}
function choose(t: Tool) {
  tool.value = t;
  started.value = null;
  deselect();
  said.value = `${TOOLS.find((x) => x.id === t)!.label}. ${hint.value}`;
}
/** The limits of a blur stay in sight as long as there is one. */
const warns = computed(() => tool.value === "blur" || shown.value.some((m) => m.kind === "blur"));
const hint = computed(() => TOOLS.find((t) => t.id === (warns.value ? "blur" : tool.value))!.hint);
function paint(value: string) {
  color.value = value;
  const m = selected.value;
  if (m && colored(m.kind) && m.color !== value) put({ ...m, color: value });
}
const paints = computed(() => {
  const kind = selected.value?.kind ?? tool.value;
  return kind !== "select" && colored(kind);
});
const activeColor = computed(() => (selected.value && colored(selected.value.kind) ? selected.value.color : color.value));

const label = (m: Mark, i: number) => {
  const b = boundsOf(m);
  return m.kind === "arrow" ? `Mark ${i + 1}: arrow pointing at ${m.to.x}, ${m.to.y}` : `Mark ${i + 1}: ${NAMES[m.kind].toLowerCase()}, ${b.width} by ${b.height} pixels at ${b.x}, ${b.y}`;
};

/** What each blur looks like, small: the picture on screen stretches it. */
const blurs = computed(() => {
  const out = new Map<number, string>();
  if (!picture.value || !shown.value.some((m) => m.kind === "blur")) return out;
  for (const [id, blocks] of blurredBlocks(picture.value, shown.value)) out.set(id, blurCanvas(blocks, 48, 48).toDataURL());
  return out;
});
const line = computed(() => (picture.value ? lineWidth(picture.value) : 1));
const points = (m: Mark) => arrowShape(m, line.value).map((p) => `${p.x},${p.y}`).join(" ");

// ── Zoom ────────────────────────────────────────────────────────────
const EDGE_ROOM = 24;
/** Under the picture, for the buttons that lie over it. */
const BUTTON_ROOM = 60;
const view = ref({ width: 0, height: 0 });
const zoom = ref<number | "fit">("fit");
const room = computed(() => ({ width: Math.max(40, view.value.width - EDGE_ROOM * 2), height: Math.max(40, view.value.height - EDGE_ROOM - BUTTON_ROOM) }));
const fit = computed(() => {
  const p = picture.value;
  return p ? Math.min(2, room.value.width / p.width, room.value.height / p.height) : 1;
});
const scale = computed(() => (zoom.value === "fit" ? fit.value : zoom.value));
const least = computed(() => Math.min(fit.value, 0.1));

const watcher = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
function measure() {
  if (stage.value) view.value = { width: stage.value.clientWidth, height: stage.value.clientHeight };
}
watch(stage, (el, old) => {
  if (old) watcher?.unobserve(old);
  if (el) watcher?.observe(el);
  measure();
});
onBeforeUnmount(() => watcher?.disconnect());

/** A whole page captured as one long picture would be a thin strip: that one starts as wide as there is room. */
function startZoom() {
  measure();
  const wide = Math.min(1, room.value.width / picture.value!.width);
  zoom.value = fit.value < wide / 3 ? wide : "fit";
}
const middle = (): Point => {
  const r = stage.value!.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
const pointAt = (client: Point): Point => {
  const r = sheet.value!.getBoundingClientRect();
  return { x: (client.x - r.left) / scale.value, y: (client.y - r.top) / scale.value };
};
/** Zoom so that `p` in the picture ends up under `client` on the screen. */
async function zoomTo(value: number, client = middle(), p = pointAt(client)) {
  zoom.value = Math.min(Math.max(value, least.value), 8);
  await nextTick();
  const r = sheet.value?.getBoundingClientRect();
  if (!r || !stage.value) return;
  stage.value.scrollLeft += r.left + p.x * scale.value - client.x;
  stage.value.scrollTop += r.top + p.y * scale.value - client.y;
}
function onWheel(e: WheelEvent) {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  void zoomTo(scale.value * Math.exp(-e.deltaY / 300), { x: e.clientX, y: e.clientY });
}
/** The part of the picture that can be seen. */
function inView() {
  const s = stage.value!.getBoundingClientRect();
  const p = picture.value!;
  const a = inside(pointAt({ x: s.left, y: s.top }), p);
  const b = inside(pointAt({ x: s.right, y: s.bottom }), p);
  return { ...a, width: Math.max(1, b.x - a.x), height: Math.max(1, b.y - a.y) };
}

// ── Mouse, touch and pen ────────────────────────────────────────────
type Drag = { start: Point; from: Point; moved: boolean } & (
  | { does: "draw"; kind: MarkKind }
  | { does: "move"; mark: Mark }
  /** `off`: how far from the handle's point it was taken hold of. */
  | { does: "resize"; mark: Mark; handle: Handle; off: Point }
  | { does: "pan"; left: number; top: number }
);
let drag: Drag | null = null;
/** Where a mark starts that is made with two clicks, for whoever can't drag. */
const started = shallowRef<Point | null>(null);
let pinch: { apart: number; scale: number; at: Point } | null = null;
const fingers = new Map<number, Point>();
/** Less than this is a click, with the hand not quite still. */
const STILL = 4;

const clientOf = (e: PointerEvent): Point => ({ x: e.clientX, y: e.clientY });
function letGo() {
  drag = null;
  started.value = null;
  live.value = null;
}

function onDown(e: PointerEvent) {
  if (!picture.value || busy.value) return;
  if (e.pointerType === "touch") {
    fingers.set(e.pointerId, clientOf(e));
    if (fingers.size === 2) {
      // The first finger had started something. Two fingers mean zoom.
      letGo();
      const [a, b] = [...fingers.values()] as [Point, Point];
      pinch = { apart: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: scale.value, at: pointAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) };
    }
    if (fingers.size > 1) return;
  }
  if (e.button !== 0 || !e.isPrimary) return;
  e.preventDefault();
  stage.value!.focus({ preventScroll: true });
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  const start = clientOf(e);
  const from = pointAt(start);
  const base = { start, from, moved: false };
  const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset.handle as Handle | undefined;
  // With a tool in hand the next mark may start right beside the last one: a list is hidden line by line.
  const slack = (tool.value === "select" ? 6 : 2) / scale.value;
  const m = selected.value;
  const held = m && (markAt([m], from, slack) ?? (m.kind === "crop" && tool.value === "crop" && within(from, boundsOf(m)) ? m : null));
  const { at } = (selected.value && handlesOf(selected.value).find((h) => h.id === handle)) ?? { at: from };
  if (selected.value && handle) drag = { ...base, does: "resize", mark: selected.value, handle, off: { x: from.x - at.x, y: from.y - at.y } };
  else if (held) drag = { ...base, does: "move", mark: held };
  else if (tool.value !== "select") drag = { ...base, does: "draw", kind: tool.value };
  else {
    const under = markAt(marks.value, from, slack);
    selectedId.value = under?.id ?? null;
    drag = under ? { ...base, does: "move", mark: under } : { ...base, does: "pan", left: stage.value!.scrollLeft, top: stage.value!.scrollTop };
  }
}

function onMove(e: PointerEvent) {
  const client = clientOf(e);
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, client);
  if (pinch) {
    const [a, b] = [...fingers.values()];
    if (a && b) void zoomTo((pinch.scale * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.apart, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, pinch.at);
    return;
  }
  const p = picture.value;
  if (!drag || !p || !e.isPrimary) return;
  const dx = client.x - drag.start.x;
  const dy = client.y - drag.start.y;
  if (!drag.moved && Math.hypot(dx, dy) < STILL) return;
  drag.moved = true;
  started.value = null;
  const at = pointAt(client);
  if (drag.does === "draw") {
    selectedId.value = null;
    live.value = { id: live.value?.id ?? nextId++, kind: drag.kind, color: color.value, from: inside(drag.from, p), to: inside(at, p) };
  } else if (drag.does === "move") live.value = moved(drag.mark, at.x - drag.from.x, at.y - drag.from.y, p);
  else if (drag.does === "resize") live.value = resized(drag.mark, drag.handle, { x: at.x - drag.off.x, y: at.y - drag.off.y }, p);
  else {
    stage.value!.scrollLeft = drag.left - dx;
    stage.value!.scrollTop = drag.top - dy;
  }
}

function onUp(e: PointerEvent) {
  fingers.delete(e.pointerId);
  if (pinch) {
    if (!fingers.size) pinch = null;
    return;
  }
  if (!drag || !e.isPrimary) return;
  const held = drag;
  const { does, moved: far, from } = held;
  const start = started.value;
  const mark = live.value;
  letGo();
  if (far && mark) add(mark, does === "draw");
  else if (!far && does === "draw" && start) {
    const end = inside(from, picture.value!);
    if (Math.hypot(end.x - start.x, end.y - start.y) * scale.value >= STILL) add({ id: nextId++, kind: held.kind, color: color.value, from: start, to: end });
  } else if (!far && does === "draw") {
    selectedId.value = markAt(marks.value, from, 6 / scale.value)?.id ?? null;
    if (selectedId.value) return;
    started.value = inside(from, picture.value!);
    said.value = "Started. Click where it ends.";
  }
}
function add(mark: Mark, isNew = true) {
  put(mark);
  if (isNew) said.value = `${NAMES[mark.kind]} added. ${count(marks.value.length)}.`;
}
function onCancel(e: PointerEvent) {
  fingers.delete(e.pointerId);
  if (!fingers.size) pinch = null;
  letGo();
}

// ── Keyboard ────────────────────────────────────────────────────────
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function addInView() {
  if (tool.value === "select") {
    said.value = "Choose a tool first: B, L, R, A or C.";
    return;
  }
  put({ id: nextId++, kind: tool.value, color: color.value, ...placed(tool.value, inView()) });
  said.value = `${NAMES[tool.value]} added in the middle. Arrow keys move it, Shift with arrow keys changes its size.`;
  // The keyboard moves on from the mark itself, so that Tab leads to the next one.
  void nextTick(() => sheet.value?.querySelector<HTMLElement>(`[data-mark="${selectedId.value}"]`)?.focus());
}

/** Follow a mark that the keyboard moved out of sight. */
function showSelected() {
  void nextTick(() => sheet.value?.querySelector(`[data-mark="${selectedId.value}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
}

function onKey(e: KeyboardEvent) {
  // Nothing on the page behind may hear these. Tab belongs to the dialog.
  if (e.key !== "Tab") e.stopPropagation();
  if (!picture.value || busy.value) return e.key === "Escape" ? askToClose() : undefined;
  const key = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  const onPicture = !!stage.value?.contains(e.target as Node);
  const done = () => e.preventDefault();

  if (e.key === "Escape") {
    done();
    if (live.value || started.value) letGo();
    else if (selected.value) deselect();
    else askToClose();
  } else if (onPicture && selected.value && ARROWS[e.key]) {
    done();
    // As far as it looks on the screen, or by one pixel.
    const far = mod || e.altKey ? 1 : Math.max(1, Math.round(10 / scale.value));
    const [x, y] = ARROWS[e.key]!;
    const by = e.shiftKey ? grown : moved;
    put(by(selected.value, x * far, y * far, picture.value), `${e.shiftKey ? "size" : "place"} ${selected.value.id}`);
    showSelected();
  } else if (mod && key === "z") {
    done();
    if (e.shiftKey) redo();
    else undo();
  } else if (mod && key === "y") {
    done();
    redo();
  } else if (mod && e.key === "Enter") {
    done();
    void finish();
  } else if (mod || e.altKey) return;
  else if (e.key === "Delete" || e.key === "Backspace") {
    done();
    removeSelected();
  } else if (e.key === "Enter" && e.target === stage.value) {
    done();
    addInView();
  } else if (e.key === "+" || e.key === "=") void zoomTo(scale.value * 1.25);
  else if (e.key === "-") void zoomTo(scale.value / 1.25);
  else if (e.key === "0") zoom.value = "fit";
  else if (e.key === "1") void zoomTo(1);
  else {
    const t = TOOLS.find((t) => t.key.toLowerCase() === key);
    if (t) choose(t.id);
  }
}

// ── Saving and leaving ──────────────────────────────────────────────
const asking = ref(false);
function askToClose() {
  if (busy.value) return;
  if (marks.value.length) asking.value = true;
  else open.value = false;
}
/** For whoever put the editor there: the page wants to go somewhere else. */
defineExpose({ leave: askToClose });
function throwAway() {
  asking.value = false;
  open.value = false;
}

const ready = computed(() => !!picture.value && (props.optional || marks.value.length > 0));
async function finish() {
  if (!ready.value || busy.value || live.value) return;
  busy.value = true;
  error.value = "";
  // Let the button show that it is working: a large picture keeps the browser busy.
  await new Promise((r) => setTimeout(r, 30));
  try {
    await props.save(marks.value.length ? await markedUp(picture.value!, marks.value, { name: props.name, maxBytes: props.maxBytes }) : null);
    open.value = false;
  } catch (e) {
    error.value = e instanceof PictureError || (e instanceof Error && e.message) ? (e as Error).message : "Couldn't save. Try again.";
  } finally {
    busy.value = false;
  }
}

const advice = computed(() => {
  const list: { text: string; warning?: boolean }[] = [];
  if (picture.value?.moved) list.push({ text: "This picture is animated. If you edit it, only the first frame is kept.", warning: true });
  return [...list, ...(props.notes ?? [])];
});

// ── Drawing the overlay ─────────────────────────────────────────────
const share = (n: number, of: number) => `${(n / of) * 100}%`;
function place(m: Mark) {
  const p = picture.value!;
  const b = m.kind === "arrow" ? boundsOf(m) : pixelsOf(m, p);
  return { left: share(b.x, p.width), top: share(b.y, p.height), width: share(b.width, p.width), height: share(b.height, p.height) };
}
/** What a crop leaves out. */
function around(m: Mark) {
  const p = picture.value!;
  const r = pixelsOf(m, p);
  return `M0 0H${p.width}V${p.height}H0ZM${r.x} ${r.y}h${r.width}v${r.height}h${-r.width}Z`;
}
const CURSOR: Record<Handle, string> = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", from: "grab", to: "grab" };
/** Those of an arrow lie past its ends: what it points at stays in sight. */
const holds = computed(() => {
  const m = selected.value;
  const p = picture.value;
  if (!m || !p) return [];
  const b = boundsOf(m);
  const length = Math.hypot(m.to.x - m.from.x, m.to.y - m.from.y) || 1;
  const small = { x: b.width * scale.value < 60, y: b.height * scale.value < 60 };
  return handlesOf(m.kind === "arrow" ? m : settled(m, p))
    .filter(({ id }) => !(small.x && (id === "n" || id === "s")) && !(small.y && (id === "e" || id === "w")))
    .map(({ id, at }) => {
      const past = id === "to" ? 50 / length : id === "from" ? -50 / length : 0;
      const [x, y] = [(m.to.x - m.from.x) * past, (m.to.y - m.from.y) * past];
      return { id, style: { left: share(at.x, p.width), top: share(at.y, p.height), transform: `translate(${x - 50}%, ${y - 50}%)`, cursor: CURSOR[id] } };
    });
});
</script>

<template>
  <ArkDialog.Root :open="open" lazy-mount unmount-on-exit :close-on-escape="false" :close-on-interact-outside="false" @exit-complete="emit('close')">
    <Teleport to="body">
      <ArkDialog.Backdrop :style="{ zIndex: layer }" class="sk-fade fixed inset-0 bg-[var(--sk-scrim)] backdrop-blur-[1px]" />
      <ArkDialog.Positioner :style="{ zIndex: layer }" class="fixed inset-0 flex items-center justify-center sm:p-4">
        <ArkDialog.Content
          class="sk-float sk-dialog relative flex h-dvh w-full min-w-0 flex-col overflow-hidden outline-none max-sm:rounded-none sm:h-[min(94dvh,68rem)] sm:max-w-[96rem]"
          @keydown="onKey"
        >
          <header class="flex shrink-0 items-start gap-3 px-4 pb-2 pt-3 sm:px-5 sm:pt-4">
            <div class="min-w-0 flex-1">
              <ArkDialog.Title class="text-md font-semibold text-ink">{{ title }}</ArkDialog.Title>
              <!-- Two lines on a phone whatever it says, so that the picture doesn't jump. -->
              <ArkDialog.Description :class="['text-sm max-sm:min-h-[2lh]', warns ? 'text-warning' : 'text-muted']">{{ hint }}</ArkDialog.Description>
            </div>
            <button type="button" class="-mr-1.5 grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink max-sm:size-9" aria-label="Close" :disabled="busy" @click="askToClose">
              <X :size="16" />
            </button>
          </header>

          <div class="flex shrink-0 items-center gap-1 border-line px-2 py-1.5 max-sm:order-3 max-sm:justify-between max-sm:border-t sm:border-b sm:px-4 sm:pb-2.5">
            <div role="toolbar" aria-label="Tools" class="flex items-center gap-0.5 max-sm:min-w-0 max-sm:flex-1 sm:gap-1">
              <Tooltip v-for="t in TOOLS" :key="t.id" :content="t.label" :shortcut="t.key">
                <button
                  type="button"
                  :class="[
                    'flex items-center justify-center rounded-md font-medium transition-colors disabled:opacity-50 max-sm:h-12 max-sm:min-w-0 max-sm:flex-auto max-sm:flex-col max-sm:whitespace-nowrap max-sm:gap-0.5 max-sm:text-2xs sm:h-8 sm:gap-1.5 sm:px-2.5 sm:text-sm',
                    tool === t.id ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:bg-hover hover:text-ink',
                  ]"
                  :aria-pressed="tool === t.id"
                  :aria-keyshortcuts="t.key"
                  :disabled="!picture || busy"
                  @click="choose(t.id)"
                >
                  <component :is="t.icon" :size="16" :fill="t.solid ? 'currentColor' : 'none'" aria-hidden="true" />
                  {{ t.label }}
                </button>
              </Tooltip>
            </div>
            <span class="flex-1 max-sm:hidden" />
            <div class="flex items-center gap-0.5">
              <Tooltip content="Undo" shortcut="Mod+Z"><Button variant="ghost" square class="max-sm:size-9" :icon="Undo2" aria-label="Undo" :disabled="!past.length || busy" @click="undo" /></Tooltip>
              <Tooltip content="Redo" shortcut="Mod+Shift+Z"><Button variant="ghost" square class="max-sm:size-9" :icon="Redo2" aria-label="Redo" :disabled="!future.length || busy" @click="redo" /></Tooltip>
              <Tooltip content="Delete the selected mark" shortcut="Delete"><Button variant="ghost" square class="max-sm:size-9" :icon="Trash2" aria-label="Delete the selected mark" :disabled="!selected || busy" @click="removeSelected" /></Tooltip>
            </div>
          </div>

          <div class="relative min-h-0 flex-1 bg-sunken">
            <div v-if="failed" class="absolute inset-0 grid place-items-center p-6" role="alert">
              <p class="flex max-w-md items-start gap-2 text-sm text-ink-2"><CircleAlert :size="16" class="mt-0.5 shrink-0 text-danger" />{{ failed }}</p>
            </div>
            <div v-else-if="!picture" class="absolute inset-0 grid place-items-center" role="status" aria-label="Opening the picture"><Spinner :size="22" /></div>
            <template v-else>
              <div
                ref="stage"
                tabindex="0"
                role="application"
                aria-label="Picture"
                aria-description="Choose a tool and press Enter to add a mark in the middle. Arrow keys move the selected mark, Shift with arrow keys changes its size, Delete removes it. Tab goes through the marks."
                class="sk-scroll absolute inset-0 touch-none overflow-auto outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                @wheel="onWheel"
              >
                <!-- touchstart: or a quick stroke counts as a fling, and the browser swallows the tap on a button right after it. -->
                <div
                  :class="['flex min-h-full w-max min-w-full items-center justify-center select-none', tool === 'select' ? 'cursor-default' : 'cursor-crosshair']"
                  :style="{ padding: `${EDGE_ROOM}px ${EDGE_ROOM}px ${BUTTON_ROOM}px` }"
                  @pointerdown="onDown"
                  @pointermove="onMove"
                  @pointerup="onUp"
                  @pointercancel="onCancel"
                  @touchstart.prevent
                  @contextmenu.prevent
                >
                  <div ref="sheet" class="relative shrink-0 shadow-panel" :style="{ width: `${Math.floor(picture.width * scale)}px`, height: `${Math.floor(picture.height * scale)}px` }">
                    <img :src="picture.url" alt="" draggable="false" class="pointer-events-none size-full max-w-none" />
                    <svg :viewBox="`0 0 ${picture.width} ${picture.height}`" preserveAspectRatio="none" class="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
                      <template v-for="m in inOrder(shown)" :key="m.id">
                        <image v-if="m.kind === 'blur'" :href="blurs.get(m.id)" v-bind="pixelsOf(m, picture)" preserveAspectRatio="none" />
                        <rect v-else-if="m.kind === 'blackout'" v-bind="pixelsOf(m, picture)" fill="#000" shape-rendering="crispEdges" />
                        <template v-else-if="m.kind === 'box'">
                          <rect v-bind="pixelsOf(m, picture)" fill="none" :stroke="EDGE" :stroke-width="line + edgeWidth(line) * 2" stroke-linejoin="round" />
                          <rect v-bind="pixelsOf(m, picture)" fill="none" :stroke="m.color" :stroke-width="line" stroke-linejoin="round" />
                        </template>
                        <template v-else-if="m.kind === 'crop'">
                          <path :d="around(m)" fill="#000" fill-opacity="0.6" fill-rule="evenodd" />
                          <rect v-bind="pixelsOf(m, picture)" fill="none" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke" />
                        </template>
                        <polygon v-else :points="points(m)" :fill="m.color" :stroke="EDGE" :stroke-width="edgeWidth(line) * 2" stroke-linejoin="round" paint-order="stroke" />
                      </template>
                    </svg>
                    <button v-for="(m, i) in marks" :key="m.id" type="button" :data-mark="m.id" :aria-label="label(m, i)" :aria-pressed="m.id === selectedId" class="pointer-events-none absolute outline-none" :style="place(m)" @focus="selectedId = m.id" />
                    <span v-if="started" class="pointer-events-none absolute -ml-[5px] -mt-[5px] size-2.5 rounded-full border border-white bg-accent shadow-[0_0_0_1px_rgb(0_0_0/0.35)]" :style="{ left: share(started.x, picture.width), top: share(started.y, picture.height) }" />
                    <template v-if="selected">
                      <div v-if="selected.kind !== 'arrow'" class="absolute cursor-move shadow-[0_0_0_1px_#fff,0_0_0_3px_var(--sk-accent)]" :style="place(selected)" />
                      <span v-for="h in holds" :key="h.id" :data-handle="h.id" :class="['absolute grid place-items-center', tool === 'select' ? 'size-6 pointer-coarse:size-10' : 'size-4 pointer-coarse:size-7']" :style="h.style">
                        <span class="size-2.5 rounded-full border border-white bg-accent shadow-[0_0_0_1px_rgb(0_0_0/0.35)] pointer-coarse:size-3.5" />
                      </span>
                    </template>
                  </div>
                </div>
              </div>

              <div v-if="paints" role="group" aria-label="Colour" class="sk-float absolute bottom-2.5 left-2.5 flex items-center gap-0.5 p-1">
                <button v-for="c in MARK_COLORS" :key="c.value" type="button" class="grid size-7 place-items-center rounded-md hover:bg-hover pointer-coarse:size-9" :aria-label="c.name" :title="c.name" :aria-pressed="activeColor === c.value" @click="paint(c.value)">
                  <span :class="['size-4 rounded-full', activeColor === c.value ? 'ring-2 ring-ink ring-offset-2 ring-offset-raised' : 'ring-1 ring-inset ring-black/15']" :style="{ background: c.value }" />
                </button>
              </div>
              <div role="group" aria-label="Zoom" class="sk-float absolute bottom-2.5 right-2.5 flex items-center gap-0.5 p-1">
                <Button variant="ghost" size="xs" square class="pointer-coarse:hidden" :icon="ZoomOut" aria-label="Zoom out" @click="zoomTo(scale / 1.25)" />
                <Tooltip content="Fit to window" shortcut="0"><Button variant="ghost" size="xs" class="pointer-coarse:h-9" :pressed="zoom === 'fit'" @click="zoom = 'fit'">Fit</Button></Tooltip>
                <Tooltip content="Actual size" shortcut="1"><Button variant="ghost" size="xs" class="tabular-nums pointer-coarse:h-9" :pressed="scale === 1 && zoom !== 'fit'" aria-label="100%, actual size" @click="zoomTo(1)">100%</Button></Tooltip>
                <Button variant="ghost" size="xs" square class="pointer-coarse:hidden" :icon="ZoomIn" aria-label="Zoom in" @click="zoomTo(scale * 1.25)" />
              </div>
            </template>
          </div>

          <footer class="flex shrink-0 flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t border-line px-4 py-3 max-sm:order-4 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
            <div class="flex min-w-0 flex-1 flex-col gap-1 text-sm max-sm:basis-full">
              <p v-if="error" class="flex items-start gap-1.5 text-danger" role="alert"><CircleAlert :size="14" class="mt-0.5 shrink-0" />{{ error }}</p>
              <p v-for="n in advice" :key="n.text" class="flex items-start gap-1.5 text-ink-2">
                <component :is="n.warning ? CircleAlert : Info" :size="14" :class="['mt-0.5 shrink-0', n.warning ? 'text-warning' : 'text-muted']" />{{ n.text }}
              </p>
              <p v-if="picture && !advice.length" class="flex flex-wrap items-center gap-x-1.5 text-xs text-muted pointer-coarse:hidden">
                <Kbd shortcut="Enter" /> adds a mark, <Kbd shortcut="ArrowUp" /><Kbd shortcut="ArrowDown" /> move it, <Kbd shortcut="Shift" /> with them changes its size
              </p>
            </div>
            <div class="flex items-center gap-2 max-sm:w-full max-sm:[&>button]:h-10 max-sm:[&>button]:flex-1">
              <Button variant="ghost" :disabled="busy" @click="askToClose">Cancel</Button>
              <Button ref="saveButton" variant="primary" :loading="busy" :disabled="!ready" @click="finish">{{ action }}</Button>
            </div>
          </footer>
          <p class="sr-only" aria-live="polite">{{ said }}</p>
        </ArkDialog.Content>
      </ArkDialog.Positioner>
    </Teleport>
  </ArkDialog.Root>

  <Dialog v-model:open="asking" size="sm" title="Discard your changes?">
    <p class="text-sm text-ink-2">The original picture isn't changed.</p>
    <template #footer>
      <Button variant="ghost" @click="asking = false">Keep editing</Button>
      <Button variant="danger" @click="throwAway">Discard</Button>
    </template>
  </Dialog>
</template>
