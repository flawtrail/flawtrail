<script setup lang="ts">
import { Button, Dialog, Icon, Menu, toast } from "@flawtrail/ui";
import type { Root } from "react-dom/client";
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { drawing, engine, exportDrawing, node, symbolFile, type Board, type Engine, type Shape } from "./drawing";
import { useBoardSession } from "./session";

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();
const { url, board, title, saving, dirty, problem, offline, change, start, save, restore } = useBoardSession(props.id);
const container = ref<HTMLDivElement>();
const failure = ref("");
const { dark } = useAppearance();
const tools = ref(false);
const selected = ref(0);
const ready = ref(false);
const historyOpen = ref(false);
const linksOpen = ref(false);
const search = ref("");
const history = shallowRef<{ id: string; revision: number; author: string; title: string; createdAt: string }[]>([]);
const links = shallowRef<{ type: string; name: string; path: string }[]>([]);
const records = computed(() => links.value.filter(l => l.name.toLowerCase().includes(search.value.toLowerCase())));
const status = computed(() => problem.value ? $t('plugins.boards.retrySave') : offline.value ? $t('plugins.boards.offline') : !board.value?.writable ? $t('plugins.boards.readOnly') : saving.value ? $t('plugins.boards.saving') : dirty.value ? $t('plugins.boards.unsaved') : $t('plugins.boards.saved'));
let root: Root | undefined;
let api: ExcalidrawImperativeAPI;
let sdk: Engine;
function fit() {
  if (api?.getSceneElements().length) api.scrollToContent(undefined, { fitToContent: true, viewportZoomFactor: 0.85 });
}
watch(tools, (_, __, cleanup) => {
  // Excalidraw reads its dimensions in a resize observer after Vue has
  // attached the palette. Wait for that layout before centring the diagram.
  api.refresh();
  const timer = setTimeout(fit, 180);
  cleanup(() => clearTimeout(timer));
}, { flush: "post" });

async function close() {
  if (await save()) emit("close");
}
async function download(format: "png" | "svg" | "excalidraw") {
  try {
    const blob = await exportDrawing(drawing(api), format);
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = title.value + "." + format;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
  } catch (e) { toast.error(errorMessage(e)); }
}
async function showHistory() {
  try {
    if (!await save()) return;
    history.value = await $fetch(url + "/history");
    historyOpen.value = true;
  } catch (e) { toast.error(errorMessage(e)); }
}
async function revert(id: string) {
  try {
    await restore(id);
    historyOpen.value = false;
    toast.success($t('plugins.boards.restored'));
  } catch (e) { toast.error(errorMessage(e)); }
}
async function add(item: Shape, event: MouseEvent) {
  const icon = (event.currentTarget as HTMLElement).querySelector("svg");
  const symbol = icon && await symbolFile(icon, item.color).catch(() => null);
  if (!container.value) return;
  const { width, height, scrollX, scrollY, zoom } = api.getAppState();
  const x = width / (2 * zoom.value) - scrollX - 90;
  let y = height / (2 * zoom.value) - scrollY - 40;
  const existing = api.getSceneElements();
  while (existing.some(e => e.type !== "arrow" && e.type !== "line" && e.x < x + 185 && e.x + e.width > x - 5 && e.y < y + 100 && e.y + e.height > y - 5)) y += 115;
  const card = node(item.name, x, y, item.color);
  const groupIds = [crypto.randomUUID()];
  if (symbol) api.addFiles([symbol]);
  const elements = sdk.convertToExcalidrawElements(symbol ? [
    { ...card, height: 94, groupIds, label: { ...card.label, verticalAlign: "bottom", fontSize: 17 } },
    { type: "image", x: x + 72, y: y + 14, width: 36, height: 36, fileId: symbol.id, status: "saved", groupIds },
  ] : [card]);
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...elements],
    appState: { selectedElementIds: Object.fromEntries(elements.filter(e => e.type !== "text").map(e => [e.id, true])) },
    captureUpdate: sdk.CaptureUpdateAction.IMMEDIATELY,
  });
  api.setActiveTool({ type: "selection" });
  if (window.innerWidth < 768) tools.value = false;
}
async function chooseLink() {
  try {
    search.value = "";
    links.value = await $fetch(url + "/links");
    linksOpen.value = true;
  } catch (e) { toast.error(errorMessage(e)); }
}
function link(path: string | null) {
  const ids = api.getAppState().selectedElementIds;
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map(e => ids[e.id] ? sdk.newElementWith(e, { link: path }) : e),
    captureUpdate: sdk.CaptureUpdateAction.IMMEDIATELY,
  });
  linksOpen.value = false;
}

onMounted(async () => {
  if (import.meta.server) return;
  try {
    const [result, lib, { createRoot }, { createElement }] = await Promise.all([
      $fetch<Board>(url), engine(), import("react-dom/client"), import("react"),
    ]);
    if (!container.value) return;
    board.value = result;
    title.value = result.title;
    sdk = lib;
    const scene = result.content;
    const options: ExcalidrawProps = {
      initialData: {
        elements: scene.elements, files: scene.files, scrollToContent: true,
        appState: { viewBackgroundColor: scene.background, currentItemFontFamily: 2 },
      },
      theme: dark.value ? "dark" : "light",
      viewModeEnabled: !result.writable,
      autoFocus: true,
      validateEmbeddable: false,
      UIOptions: { canvasActions: { export: false, loadScene: false, saveToActiveFile: false, saveAsImage: false, toggleTheme: false } },
      excalidrawAPI: value => { api = value; },
      onLinkOpen(element, event) {
        event.preventDefault();
        if (element.link && /^\/(systems|findings|api\/assets)\/[\w-]+$/.test(element.link)) window.open(element.link, "_blank", "noopener,noreferrer");
      },
      onChange(_elements, state) {
        if (!api) return;
        selected.value = Object.keys(state.selectedElementIds).length;
        if (!ready.value) {
          start(api, sdk);
          ready.value = true;
          requestAnimationFrame(fit);
        } else change();
      },
    };
    root = createRoot(container.value);
    root.render(createElement(lib.Excalidraw, options));
  } catch (e) { failure.value = errorMessage(e); }
});
onBeforeUnmount(() => root?.unmount());
</script>

<template>
  <Teleport to="body">
    <section class="fixed inset-0 z-[51] flex flex-col bg-panel text-ink" :aria-label="$t('plugins.boards.editor')">
      <header class="flex shrink-0 items-center gap-1.5 border-b border-line px-2 py-2 sm:gap-3 sm:px-4">
        <Button square icon="arrow-left" variant="ghost" :aria-label="$t('plugins.boards.back')" @click="close" />
        <div v-if="board" class="min-w-0 flex-1">
          <p class="truncate pl-1 text-xs text-ink-2">{{ board.label }}</p>
          <input v-model="title" class="w-full max-w-md truncate rounded border border-transparent bg-transparent px-1 text-sm font-semibold hover:border-line focus:border-accent focus:outline-none" :aria-label="$t('plugins.boards.titleField')"
            maxlength="120" :readonly="!board.writable" @input="change(true)" @blur="title = title.trim() || $t('plugins.boards.untitled')" @keydown.enter="($event.target as HTMLInputElement).blur()" />
        </div>
        <template v-if="ready">
          <button type="button" role="status" class="flex items-center gap-1.5 text-xs" :class="problem ? 'text-danger' : 'text-ink-2'" :title="problem || status" :aria-label="status" @click="save">
            <Icon :name="problem ? 'alert-circle' : dirty || offline ? 'cloud' : 'check'" />
            <span class="hidden sm:inline">{{ status }}</span>
          </button>
          <Button v-if="board?.writable" icon="shapes" :pressed="tools" :aria-label="$t('plugins.boards.library')" @click="tools = !tools"><span class="hidden md:inline">{{ $t('plugins.boards.shapes') }}</span></Button>
          <Button v-if="board?.writable && selected" icon="link" :aria-label="$t('plugins.boards.linkSelection')" @click="chooseLink"><span class="hidden md:inline">{{ $t('plugins.boards.link') }}</span></Button>
          <Button icon="history" variant="ghost" :aria-label="$t('plugins.boards.versions')" @click="showHistory"><span class="hidden lg:inline">{{ $t('plugins.boards.history') }}</span></Button>
          <Menu placement="bottom-end" :items="[
            { label: $t('plugins.boards.png'), icon: 'image', onSelect: () => download('png') },
            { label: $t('plugins.boards.svg'), icon: 'shapes', onSelect: () => download('svg') },
            { label: $t('plugins.boards.file'), icon: 'download', onSelect: () => download('excalidraw') },
          ]">
            <Button icon="download" variant="primary" :aria-label="$t('plugins.boards.exportBoard')"><span class="hidden sm:inline">{{ $t('plugins.boards.export') }}</span></Button>
          </Menu>
        </template>
      </header>
      <p v-if="failure || problem" role="alert" class="bg-sunken px-4 py-2 text-sm text-danger">{{ failure || problem }}</p>
      <div class="relative flex min-h-0 flex-1">
        <div ref="container" class="h-full min-w-0 flex-1" />
        <p v-if="!ready && !failure" class="pointer-events-none absolute inset-0 grid place-items-center text-sm text-ink-2">{{ $t('plugins.boards.opening') }}</p>
        <aside v-if="tools" class="absolute inset-y-0 right-0 z-10 w-64 overflow-y-auto border-l border-line bg-panel p-4 shadow-lg md:static md:shadow-none">
          <div class="flex items-center justify-between text-sm font-semibold">{{ $t('plugins.boards.library') }}<Button icon="x" square variant="ghost" :aria-label="$t('plugins.boards.closeLibrary')" @click="tools = false" /></div>
          <p class="mt-1 text-xs text-ink-2">{{ $t('plugins.boards.hint') }}</p>
          <details v-for="group in board?.libraries" :key="group.name" class="mt-4 border-t border-line pt-3" :open="group.name === 'Networking'">
            <summary class="cursor-pointer text-sm font-medium">{{ group.name }}</summary>
            <div class="mt-3 grid grid-cols-2 gap-2">
              <button v-for="item in group.items" :key="item.name" type="button" class="flex min-h-20 flex-col items-center justify-center gap-2 rounded-lg border border-line p-2 text-xs hover:border-accent hover:bg-sunken" @click="add(item, $event)">
                <Icon :name="item.icon" :size="21" :style="{ color: item.color }" />{{ item.name }}
              </button>
            </div>
          </details>
        </aside>
      </div>
    </section>
  </Teleport>

  <Dialog v-model:open="historyOpen" :title="$t('plugins.boards.versions')">
    <p class="text-sm text-ink-2">{{ history.length ? $t('plugins.boards.restoreHint') : $t('plugins.boards.noHistory') }}</p>
    <div v-for="v in history" :key="v.id" class="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
      <div class="min-w-0 text-sm"><p class="truncate font-medium">v{{ v.revision }} · {{ v.title }}</p><p class="text-xs text-ink-2">{{ v.author }} · {{ formatDate(v.createdAt) }}, {{ formatTime(v.createdAt) }}</p></div>
      <Button v-if="board?.writable" :disabled="saving" @click="revert(v.id)">{{ $t('plugins.boards.restore') }}</Button>
    </div>
  </Dialog>
  <Dialog v-model:open="linksOpen" :title="$t('plugins.boards.linkSelection')">
    <input v-model="search" type="search" class="sk-input h-9 w-full px-3 text-sm" :placeholder="$t('plugins.boards.find')" :aria-label="$t('plugins.boards.searchRecords')" />
    <p v-if="!records.length" class="mt-4 text-sm text-ink-2">{{ $t('plugins.boards.noRecords') }}</p>
    <button v-for="l in records" :key="l.path" class="mt-1 flex w-full items-center gap-3 rounded-md p-2 text-left text-sm hover:bg-sunken" @click="link(l.path)">
      <span class="text-xs text-muted">{{ l.type }}</span><span class="truncate">{{ l.name }}</span>
    </button>
    <template #footer><Button variant="ghost" @click="link(null)">{{ $t('plugins.boards.unlink') }}</Button></template>
  </Dialog>
</template>
