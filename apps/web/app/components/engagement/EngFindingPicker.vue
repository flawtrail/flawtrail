<script setup lang="ts">
import { TextField } from "@flawtrail/ui";

// Search an engagement's findings and pick one (merge targets, checklist links).
export interface PickableFinding { id: string; ref: string | null; title: string; severity: string; state?: string | null }

const props = withDefaults(defineProps<{ findings: PickableFinding[]; placeholder?: string; empty?: string }>(), { placeholder: "Search findings", empty: "No findings match." });
const emit = defineEmits<{ pick: [id: string] }>();
const query = ref("");
const active = ref(0);
const list = ref<HTMLElement | null>(null);
const id = useId();
const matches = computed(() => {
  const q = query.value.trim().toLowerCase();
  return props.findings.filter((f) => !q || f.title.toLowerCase().includes(q) || (f.ref ?? "").toLowerCase().includes(q)).slice(0, 80);
});
watch(query, () => (active.value = 0));
function move(d: number) {
  if (!matches.value.length) return;
  active.value = (active.value + d + matches.value.length) % matches.value.length;
  nextTick(() => list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
}
function choose() {
  const f = matches.value[active.value];
  if (f) emit("pick", f.id);
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <TextField v-model="query" icon="search" :placeholder="placeholder" :aria-label="placeholder" :choices="matches.length ? { list: id, active: `${id}-${active}` } : {}" autofocus @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @enter="choose" />
    <p v-if="!matches.length" role="status" class="px-2 py-6 text-center text-sm text-muted">{{ empty }}</p>
    <div v-else :id="id" ref="list" class="sk-scroll -mx-1 max-h-72 overflow-y-auto px-1" role="listbox" aria-label="Findings">
      <button
        v-for="(f, i) in matches"
        :id="`${id}-${i}`"
        :key="f.id"
        type="button"
        tabindex="-1"
        role="option"
        :aria-selected="i === active"
        class="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-hover aria-selected:bg-active aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-(--sk-focus)"
        @mousemove="active = i"
        @click="emit('pick', f.id)"
      >
        <SeverityBadge :severity="f.severity" variant="square" />
        <RefTag :value="f.ref" class="w-9 shrink-0" />
        <span class="min-w-0 flex-1 truncate text-ink">{{ f.title }}</span>
        <FindingStateBadge v-if="f.state && f.state !== 'draft'" :state="f.state" size="xs" />
      </button>
    </div>
  </div>
</template>
