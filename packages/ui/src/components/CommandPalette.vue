<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Dialog } from "@ark-ui/vue/dialog";
import { ChevronLeft, ChevronRight, CornerDownLeft, Search, X } from "@lucide/vue";
import { fuzzyFilter } from "@flawtrail/core";
import { $t } from "@flawtrail/i18n/say";
import Icon from "./Icon.vue";
import Kbd from "./Kbd.vue";
import Spinner from "./Spinner.vue";
import type { CommandItem } from "../types";

// What is put on it, such as the language, is for the dialog.
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    commands: CommandItem[];
    /** Extra results for the current query (e.g. server search), shown after matching commands. */
    remote?: CommandItem[];
    remoteLoading?: boolean;
    placeholder?: string;
    /** What the field and the dialog are called, for screen readers. */
    label?: string;
    groupOrder?: string[];
  }>(),
  { remote: () => [], groupOrder: () => [] },
);
const emit = defineEmits<{ query: [q: string] }>();
const open = defineModel<boolean>("open", { default: false });

const query = ref("");
const stack = ref<{ title: string; items: CommandItem[]; placeholder?: string }[]>([]);
const active = ref(0);
const input = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);

const page = computed(() => stack.value[stack.value.length - 1] ?? null);
const source = computed(() => page.value?.items ?? props.commands);

const results = computed(() => {
  const matched = fuzzyFilter(source.value, query.value, (c) => [c.label, c.hint, ...(c.keywords ?? []), c.group], 60);
  const all = page.value ? matched : [...matched, ...props.remote.filter((r) => !matched.some((m) => m.id === r.id))];
  if (!query.value.trim() && !page.value) {
    // Group in a stable order when not searching.
    const order = props.groupOrder;
    return [...all].sort((a, b) => {
      const ia = order.indexOf(a.group);
      const ib = order.indexOf(b.group);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }
  return all;
});

const grouped = computed(() => {
  const groups: { label: string; items: { item: CommandItem; index: number }[] }[] = [];
  results.value.forEach((item, index) => {
    let g = groups.find((x) => x.label === item.group);
    if (!g) groups.push((g = { label: item.group, items: [] }));
    g.items.push({ item, index });
  });
  // Flatten indices in display order.
  let i = 0;
  for (const g of groups) for (const it of g.items) it.index = i++;
  return groups;
});
const flat = computed(() => grouped.value.flatMap((g) => g.items.map((x) => x.item)));

watch(query, (q) => {
  active.value = 0;
  if (list.value) list.value.scrollTop = 0;
  if (!page.value) emit("query", q);
});
watch(open, (o) => {
  if (o) {
    query.value = "";
    stack.value = [];
    active.value = 0;
    void nextTick(() => input.value?.focus());
  }
});

async function choose(item: CommandItem | undefined) {
  if (!item) return;
  if (item.children) {
    const items = await item.children();
    stack.value.push({ title: item.label, items, placeholder: item.childrenPlaceholder });
    query.value = "";
    active.value = 0;
    await nextTick();
    input.value?.focus();
    return;
  }
  const keep = await item.run?.();
  if (keep !== false) open.value = false;
}

function move(delta: number) {
  const n = flat.value.length;
  if (!n) return;
  active.value = (active.value + delta + n) % n;
  void nextTick(() => list.value?.querySelector<HTMLElement>(`[data-index="${active.value}"]`)?.scrollIntoView({ block: "nearest" }));
}

function goBack() {
  stack.value.pop();
  query.value = "";
  active.value = 0;
  input.value?.focus();
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    move(1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    move(-1);
  } else if (e.key === "Enter") {
    e.preventDefault();
    void choose(flat.value[active.value]);
  } else if (e.key === "Backspace" && !query.value && stack.value.length) {
    e.preventDefault();
    goBack();
  }
}
</script>

<template>
  <Dialog.Root v-model:open="open" lazy-mount unmount-on-exit>
    <Teleport to="body">
      <Dialog.Backdrop class="sk-fade fixed inset-0 z-[90] bg-[var(--sk-scrim)] backdrop-blur-[3px]" />
      <Dialog.Positioner class="fixed inset-0 z-[91] flex items-start justify-center p-3 sm:pt-[14vh]">
        <Dialog.Content class="sk-float sk-dialog flex max-h-[80dvh] sm:max-h-[min(580px,72vh)] w-full max-w-[620px] flex-col overflow-hidden outline-none" :aria-label="label ?? $t('ui.palette.title')" v-bind="$attrs">
          <div class="flex h-14 shrink-0 items-center gap-2.5 border-b border-line px-4">
            <button v-if="page" type="button" class="flex h-9 shrink-0 items-center gap-1 rounded-md bg-active px-2 text-xs font-semibold text-accent" :aria-label="$t('ui.palette.back')" @click="goBack">
              <ChevronLeft :size="16" /><span class="hidden sm:inline">{{ page.title }}</span>
            </button>
            <Search v-else :size="18" class="shrink-0 text-accent" />
            <input
              ref="input"
              v-model="query"
              :placeholder="page?.placeholder ?? placeholder ?? $t('ui.palette.placeholder')"
              :aria-label="label ?? $t('ui.palette.label')"
              class="h-full min-w-0 flex-1 bg-transparent text-[1rem] outline-none sm:text-md"
              role="combobox"
              :aria-expanded="!!flat.length"
              :aria-controls="flat.length ? 'sk-palette-list' : undefined"
              aria-autocomplete="list"
              :aria-activedescendant="flat[active] ? `sk-cmd-${active}` : undefined"
              @keydown="onKeydown"
            />
            <Spinner v-if="remoteLoading" :size="14" class="text-faint" />
            <Dialog.CloseTrigger class="grid size-9 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" :aria-label="$t('ui.palette.close')">
              <X :size="17" />
            </Dialog.CloseTrigger>
          </div>
          <div role="status" :class="flat.length ? 'sr-only' : 'px-4.5 py-11.5 text-center text-sm text-muted'">
            <template v-if="flat.length">{{ query.trim() ? $t("ui.palette.found", { count: flat.length }) : "" }}</template>
            <template v-else-if="remoteLoading">{{ $t("ui.palette.searching") }}</template>
            <template v-else>{{ $t("ui.palette.nothing", { query }) }}</template>
          </div>
          <div v-if="flat.length" id="sk-palette-list" ref="list" role="listbox" :aria-label="page?.title ?? label ?? $t('ui.palette.label')" class="relative min-h-0 flex-1 overflow-y-auto p-1.5">
            <div v-for="(g, n) in grouped" :key="g.label" role="group" :aria-labelledby="`sk-palette-group-${n}`" class="mb-1">
              <div :id="`sk-palette-group-${n}`" class="px-2.5 pt-3 pb-1.5 text-2xs font-semibold tracking-wider text-muted uppercase">{{ g.label }}</div>
              <div
                v-for="{ item, index } in g.items"
                :id="`sk-cmd-${index}`"
                :key="item.id"
                role="option"
                :data-index="index"
                :aria-selected="index === active"
                class="sk-item min-h-11 cursor-pointer gap-3 px-3 max-sm:py-2 aria-selected:bg-accent-soft aria-selected:text-accent sm:min-h-10"
                @mousemove="active = index"
                @click="choose(item)"
              >
                <!-- The parts stand close together: without a comma they would be read as one word. -->
                <Icon v-if="item.icon" :name="item.icon" :size="16" class="text-muted" />
                <!-- On a phone what it is about stands below, so that the name isn't cut. -->
                <span class="flex min-w-0 flex-1 max-sm:flex-col sm:items-center sm:gap-3">
                  <span class="min-w-0 text-sm max-sm:line-clamp-2 sm:flex-1 sm:truncate">
                    <template v-if="item.within"><span class="text-muted">{{ item.within }}</span><span class="sr-only">, </span><ChevronRight :size="13" class="mx-1 inline text-faint" aria-hidden="true" /></template>
                    <span :class="(item.within || item.detail) && 'font-semibold text-ink'">{{ item.label }}</span>
                    <span v-if="item.detail" class="ml-2 text-muted"><span class="sr-only">, </span>{{ item.detail }}</span>
                  </span>
                  <span v-if="item.hint" class="truncate text-xs text-faint sm:max-w-[40%]"><span class="sr-only">, </span>{{ item.hint }}</span>
                </span>
                <span v-if="item.shortcut" class="max-sm:hidden pointer-coarse:hidden"><span class="sr-only">, </span><Kbd :shortcut="item.shortcut" /></span>
                <ChevronRight v-if="item.children" :size="14" class="text-faint" />
              </div>
            </div>
          </div>
          <div class="hidden h-10 shrink-0 items-center gap-4 border-t border-line px-4 text-xs text-muted sm:flex">
            <span class="inline-flex items-center gap-1.5"><kbd class="sk-kbd">↑</kbd><kbd class="sk-kbd">↓</kbd> {{ $t("ui.palette.move") }}</span>
            <span class="inline-flex items-center gap-1.5"><kbd class="sk-kbd"><CornerDownLeft :size="10" /></kbd> {{ $t("ui.palette.open") }}</span>
            <span v-if="page" class="inline-flex items-center gap-1.5"><kbd class="sk-kbd">⌫</kbd> {{ $t("ui.palette.goBack") }}</span>
            <span class="ml-auto inline-flex items-center gap-1.5"><kbd class="sk-kbd">Esc</kbd> {{ $t("ui.palette.toClose") }}</span>
          </div>
        </Dialog.Content>
      </Dialog.Positioner>
    </Teleport>
  </Dialog.Root>
</template>
