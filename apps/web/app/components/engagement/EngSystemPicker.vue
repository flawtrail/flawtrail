<script setup lang="ts">
import { Icon, Select } from "@flawtrail/ui";

// Choose several systems: the chosen ones as removable chips, the rest in a list.
const props = withDefaults(defineProps<{ systems: { id: string; key: string; name: string }[]; label?: string; help?: string; disabled?: boolean; /** What is chosen, when it isn't systems. */ thing?: string }>(), { label: undefined, help: undefined, thing: "system" });
const model = defineModel<string[]>({ default: () => [] });
const chosen = computed(() => model.value.map((id) => props.systems.find((s) => s.id === id)).filter((s): s is { id: string; key: string; name: string } => !!s));
const options = computed(() => props.systems.filter((s) => !model.value.includes(s.id)).map((s) => ({ value: s.id, label: `${s.key}  ${s.name}` })));
const add = computed(() => (chosen.value.length ? `Add another ${props.thing}` : `Add ${/^[aeiou]/.test(props.thing) ? "an" : "a"} ${props.thing}`));
const pick = ref<string | null>(null);
watch(pick, (v) => {
  if (!v) return;
  model.value = [...model.value, v];
  nextTick(() => (pick.value = null));
});
const remove = (id: string) => (model.value = model.value.filter((x) => x !== id));
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <span v-if="label" class="sk-label">{{ label }}</span>
    <div class="flex flex-wrap items-center gap-1.5">
      <span v-for="s in chosen" :key="s.id" class="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-panel pl-2 pr-1 text-sm">
        <span class="font-mono text-[0.75rem] font-medium text-ink-2">{{ s.key }}</span>
        <span class="max-w-48 truncate text-ink">{{ s.name }}</span>
        <button v-if="!disabled" type="button" class="grid size-5 place-items-center rounded text-muted hover:bg-hover hover:text-ink" :aria-label="`Remove ${s.name}`" @click="remove(s.id)">
          <Icon name="x" :size="13" />
        </button>
      </span>
      <Select v-if="!disabled && options.length" v-model="pick" :options="options" :placeholder="add" :aria-label="add" class="w-52" />
      <span v-if="disabled && !chosen.length" class="text-sm text-faint">None</span>
    </div>
    <p v-if="help" class="sk-help">{{ help }}</p>
  </div>
</template>
