<script setup lang="ts">
import { isOwnWidget, sameLayout, widgetsIn, type Column, type DashboardLayout, type WidgetId } from "@flawtrail/core";
import { Button, Icon } from "@flawtrail/ui";

// The home page while somebody arranges it. Widgets are dragged, or moved with
// their buttons or the arrow keys. Nothing is kept until they press Done.
const props = defineProps<{ home: HomePage; save: (layout: DashboardLayout) => Promise<unknown> }>();
const emit = defineEmits<{ done: [layout: DashboardLayout, data: HomeData]; cancel: [] }>();

const layout = ref<DashboardLayout>(props.home.layout);
const data = shallowRef<HomeData>(props.home.widgets);
const { about } = useWidgets();
const used = computed(() => widgetsIn(layout.value));
const isStandard = computed(() => sameLayout(layout.value, props.home.standard));

/** What the widgets show that weren't on the page before. Those of plugins ask for it themselves. */
async function load() {
  const missing = used.value.filter(isOwnWidget).filter((id) => data.value[id] === undefined);
  if (!missing.length) return;
  const more = await api<{ widgets: HomeData }>("/api/home", { query: { widgets: missing.join() } }).catch(() => null);
  if (more) data.value = { ...data.value, ...more.widgets };
}

const root = useTemplateRef("root");
const said = ref("");
const tileOf = (id: WidgetId) => root.value?.querySelector(`[data-widget="${id}"]`);
/** After a move the widget is another element, so its button is focused again. */
async function show(id: WidgetId, button = "grab") {
  const column = columnOf(layout.value, id);
  said.value = $t(column === "main" ? "home.edit.placeWide" : "home.edit.placeNarrow", { widget: about(id).label, place: layout.value[column].findIndex((w) => w.id === id) + 1, of: layout.value[column].length });
  await nextTick();
  const tile = tileOf(id);
  const find = (name: string) => tile?.querySelector<HTMLButtonElement>(`[data-do="${name}"]:not(:disabled)`);
  (find(button) ?? find("grab"))?.focus({ preventScroll: true });
  tile?.scrollIntoView({ block: "nearest" });
}
function change(next: DashboardLayout, id: WidgetId, button?: string) {
  layout.value = next;
  void show(id, button);
}
const { drag, grab } = useWidgetDrag(() => root.value, (id, column, at) => change(placeWidget(layout.value, id, column, at), id));

function remove(id: WidgetId) {
  const next = used.value[used.value.indexOf(id) + 1] ?? used.value[used.value.indexOf(id) - 1];
  layout.value = removeWidget(layout.value, id);
  if (next) void show(next);
  said.value = $t("home.edit.removed", { widget: about(id).label });
}

const gallery = ref(false);
let added: WidgetId | null = null;
function add(id: WidgetId) {
  layout.value = placeWidget(layout.value, id, about(id).column);
  said.value = $t("home.edit.added", { widget: about(id).label });
  added = id;
  void load();
}
// The window gives the focus back to its button first.
watch(gallery, (open) => {
  if (open || !added) return;
  const last = added;
  added = null;
  tileOf(last)?.scrollIntoView({ block: "nearest" });
  setTimeout(() => show(last), 250);
});
function standard() {
  layout.value = props.home.standard;
  said.value = $t("home.edit.standardBack");
  void load();
}

const saving = ref(false);
async function done() {
  saving.value = true;
  try {
    await props.save(layout.value);
    emit("done", layout.value, data.value);
  } catch {
    // The message is on the screen, and nothing they did is lost.
  } finally {
    saving.value = false;
  }
}

const ends = (id: WidgetId) => ({ first: used.value[0] === id, last: used.value.at(-1) === id });
const place = (id: WidgetId, column: Column) => placeWidget(layout.value, id, column === "main" ? "side" : "main", 0);
</script>

<template>
  <div ref="root">
    <div class="sticky top-0 z-10 -mx-2 mb-5 flex flex-wrap items-center gap-2 border-b border-line bg-bg px-2 py-3">
      <h1 class="mr-auto font-display text-lg font-extrabold tracking-[-0.03em] text-ink">{{ $t("home.edit.title") }}</h1>
      <span class="flex gap-2 max-sm:order-last max-sm:w-full max-sm:*:flex-1">
        <Button size="md" icon="plus" class="max-sm:min-h-10" @click="gallery = true">{{ $t("home.edit.add") }}</Button>
        <Button size="md" variant="ghost" icon="rotate-ccw" class="max-sm:min-h-10" :disabled="isStandard" @click="standard">{{ $t("home.edit.standard") }}</Button>
      </span>
      <Button size="md" variant="ghost" @click="emit('cancel')">{{ $t("app.common.cancel") }}</Button>
      <Button size="md" variant="primary" :loading="saving" :disabled="!used.length" @click="done">{{ $t("app.common.done") }}</Button>
    </div>

    <HomeBoard :layout="layout" :data="data" editing>
      <template #default="{ widget, column }">
        <HomeTile
          :widget="widget"
          :column="column"
          :data="data"
          v-bind="ends(widget.id)"
          :dragged="drag?.id === widget.id"
          @grab="grab($event, widget.id)"
          @step="(by, from) => change(stepWidget(layout, widget.id, by), widget.id, from)"
          @aside="(from) => change(place(widget.id, column), widget.id, from)"
          @resize="(half) => change(resizeWidget(layout, widget.id, half), widget.id, 'half')"
          @remove="remove(widget.id)"
        />
      </template>
      <template #empty="{ column }">
        <p class="rounded-3xl border border-dashed border-line-strong px-6 py-10 text-center text-sm text-muted">{{ $t(column === "main" ? "home.edit.emptyWide" : "home.edit.emptyNarrow") }}</p>
      </template>
    </HomeBoard>

    <p class="sr-only" role="status">{{ said }}</p>
    <HomeGallery v-model:open="gallery" :offered="home.offered" :used="used" @add="add" />
    <Teleport v-if="drag" to="body">
      <div class="pointer-events-none fixed z-50 rounded-full bg-accent" :style="drag.line" />
      <div class="pointer-events-none fixed top-0 left-0 z-50 flex items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2 text-sm font-medium text-ink shadow-float" :style="{ transform: `translate(${drag.x + 14}px, ${drag.y + 10}px)` }"><Icon :name="about(drag.id).icon" :size="16" class="text-accent" />{{ about(drag.id).label }}</div>
    </Teleport>
  </div>
</template>
