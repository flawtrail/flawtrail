<script setup lang="ts">
import { Icon, Popover, Spinner } from "@flawtrail/ui";
import type { PickerItem } from "~/utils/finding-types";

// A searchable list in a popover: CWE numbers, people, systems. Type to
// filter, arrows to move, Enter to choose. `search` asks the server instead
// of filtering `items`; `custom` turns what was typed into a choice
// (a CWE number that isn't in the common list).

const props = defineProps<{
  items?: PickerItem[];
  search?: (q: string) => Promise<PickerItem[]>;
  custom?: (q: string) => PickerItem | null;
  value?: string | null;
  placeholder?: string;
  clearLabel?: string;
  empty?: string;
  width?: string;
}>();
const emit = defineEmits<{ select: [value: string | null] }>();
const open = ref(false);
const q = ref("");
const remote = ref<PickerItem[]>([]);
const loading = ref(false);
const failed = ref(false);
const active = ref(0);
const input = ref<HTMLInputElement | null>(null);
const listId = useId();

let timer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;
watch([open, q], ([o]) => {
  if (!o) return;
  active.value = 0;
  if (!props.search) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    const mine = ++seq;
    loading.value = true;
    try {
      const r = await props.search!(q.value.trim()).catch(() => null);
      if (mine !== seq) return;
      failed.value = !r;
      remote.value = r ?? [];
    } finally {
      if (mine === seq) loading.value = false;
    }
  }, q.value ? 180 : 0);
});
watch(open, (o) => {
  if (o) {
    q.value = "";
    void nextTick(() => input.value?.focus());
  }
});

const list = computed<PickerItem[]>(() => {
  const term = q.value.trim().toLowerCase();
  const base = props.search ? remote.value : (props.items ?? []).filter((i) => !term || i.label.toLowerCase().includes(term) || i.value.toLowerCase().includes(term) || i.hint?.toLowerCase().includes(term));
  const extra = term && props.custom ? props.custom(q.value.trim()) : null;
  return extra && !base.some((b) => b.value === extra.value) ? [extra, ...base].slice(0, 80) : base.slice(0, 80);
});
const rows = computed(() => [...(props.value && props.clearLabel ? [{ value: "\u0000", label: props.clearLabel, icon: "x" } as PickerItem] : []), ...list.value]);

function choose(i: PickerItem) {
  emit("select", i.value === "\u0000" ? null : i.value);
  open.value = false;
}
function onKey(e: KeyboardEvent) {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    active.value = Math.min(rows.value.length - 1, active.value + 1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    active.value = Math.max(0, active.value - 1);
  } else if (e.key === "Enter") {
    e.preventDefault();
    const r = rows.value[active.value];
    if (r) choose(r);
  }
}
</script>

<template>
  <Popover v-model:open="open" placement="bottom-start" :content-class="`${width ?? 'w-80'} p-0`">
    <slot />
    <template #content>
      <div class="flex items-center gap-2 border-b border-line px-3">
        <Icon name="search" :size="14" class="text-faint" />
        <input
          ref="input"
          v-model="q"
          type="text"
          :placeholder="placeholder ?? 'Search'"
          :aria-label="placeholder ?? 'Search'"
          class="h-9 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint"
          role="combobox"
          :aria-expanded="!!rows.length"
          aria-autocomplete="list"
          :aria-controls="rows.length ? listId : undefined"
          :aria-activedescendant="rows.length ? `${listId}-${active}` : undefined"
          @keydown="onKey"
        />
        <Spinner v-if="loading" :size="13" />
      </div>
      <ul v-if="rows.length" :id="listId" class="sk-scroll max-h-72 overflow-y-auto p-1" role="listbox" aria-label="Choices">
        <li
          v-for="(r, i) in rows"
          :id="`${listId}-${i}`"
          :key="r.value"
          role="option"
          :aria-selected="r.value === value"
          :class="['flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm', i === active ? 'bg-hover text-ink outline-2 -outline-offset-2 outline-(--sk-focus)' : 'text-ink-2']"
          @mouseenter="active = i"
          @mousedown.prevent="choose(r)"
        >
          <Icon v-if="r.icon" :name="r.icon" :size="14" class="shrink-0 text-muted" />
          <span :class="['min-w-0 flex-1 truncate', r.mono && 'font-mono text-xs']">{{ r.label }}</span>
          <span v-if="r.hint" class="max-w-[45%] shrink-0 truncate text-xs text-faint">{{ r.hint }}</span>
          <Icon v-if="r.value === value" name="check" :size="14" class="shrink-0 text-accent" />
        </li>
      </ul>
      <p v-else-if="!loading" role="status" class="px-3 py-4 text-center text-sm text-muted">{{ failed ? "Couldn't search. Try again." : (empty ?? "Nothing matches.") }}</p>
    </template>
  </Popover>
</template>
