<script setup lang="ts">
import { ASK_LIMITS } from "@flawtrail/core";
import { Button, Icon, Popover, TextField } from "@flawtrail/ui";

// What to test: systems in Flawtrail, and by name what isn't there yet. All of
// them belong to the same customer, so after the first one only those are offered.
interface Choice { id: string; key: string; name: string; customerId: string | null; customer: string | null }
const props = defineProps<{ systems: Choice[]; label?: string }>();
const ids = defineModel<string[]>({ required: true });
const names = defineModel<string[]>("names", { required: true });

const open = ref(false);
const query = ref("");
watch(open, () => (query.value = ""));
const chosen = computed(() => ids.value.flatMap((id) => props.systems.find((s) => s.id === id) ?? []));
const left = computed(() => props.systems.filter((s) => !ids.value.includes(s.id) && (!chosen.value.length || s.customerId === chosen.value[0]!.customerId)));
const wanted = computed(() => query.value.trim());
const found = computed(() => {
  const q = wanted.value.toLowerCase();
  return left.value.filter((s) => !q || s.name.toLowerCase().includes(q) || s.key.toLowerCase().includes(q));
});
const known = computed(() => [...props.systems.map((s) => s.name), ...names.value].some((n) => n.toLowerCase() === wanted.value.toLowerCase()));
const full = computed(() => ids.value.length + names.value.length >= ASK_LIMITS.systems);

function add(s: Choice) {
  ids.value = [...ids.value, s.id];
  open.value = false;
}
function addName() {
  if (!wanted.value || known.value) return;
  names.value = [...names.value, wanted.value.slice(0, ASK_LIMITS.name)];
  open.value = false;
}
function enter() {
  if (found.value.length) add(found.value[0]!);
  else addName();
}
</script>

<template>
  <div class="flex flex-col gap-1.5" role="group" :aria-label="label ?? 'System'">
    <span class="sk-label">{{ label ?? "System" }}</span>
    <div class="flex flex-wrap items-center gap-2">
      <span v-for="s in chosen" :key="s.id" class="chip">
        <Icon name="server" :size="14" class="shrink-0" />
        <span class="truncate">{{ s.name }}</span>
        <button type="button" class="off" :aria-label="`Remove ${s.name}`" @click="ids = ids.filter((id) => id !== s.id)"><Icon name="x" :size="14" /></button>
      </span>
      <span v-for="n in names" :key="n" class="chip">
        <Icon name="server" :size="14" class="shrink-0" />
        <span class="truncate">{{ n }}</span>
        <span class="shrink-0 text-xs text-muted">new</span>
        <button type="button" class="off" :aria-label="`Remove ${n}`" @click="names = names.filter((x) => x !== n)"><Icon name="x" :size="14" /></button>
      </span>
      <Popover v-if="!full" v-model:open="open" content-class="w-80 p-2">
        <Button variant="secondary" icon="plus" class="max-sm:min-h-10">Add</Button>
        <template #content>
          <TextField v-model="query" icon="search" placeholder="Find a system, or write a new name" aria-label="Find a system" autofocus :maxlength="ASK_LIMITS.name" @enter="enter" />
          <ul class="sk-scroll mt-1 max-h-64 overflow-y-auto">
            <li v-for="s in found.slice(0, 50)" :key="s.id">
              <button type="button" class="sk-item w-full" @click="add(s)">
                <Icon name="server" :size="14" class="shrink-0 text-muted" />
                <span class="min-w-0 flex-1 text-left">
                  <span class="block truncate text-sm">{{ s.name }}</span>
                  <span v-if="s.customer" class="block truncate text-xs text-muted">{{ s.customer }}</span>
                </span>
                <span class="font-mono text-xs text-muted">{{ s.key }}</span>
              </button>
            </li>
            <li v-if="wanted && !known">
              <button type="button" class="sk-item w-full" @click="addName">
                <Icon name="plus" :size="14" class="shrink-0 text-muted" />
                <span class="min-w-0 flex-1 text-left text-sm [overflow-wrap:anywhere]">Add “{{ wanted }}”, which isn't in Flawtrail yet</span>
              </button>
            </li>
            <li v-else-if="!found.length" class="px-2 py-2 text-sm text-muted">{{ wanted ? "That one is there already." : "Write the name of what to test." }}</li>
          </ul>
        </template>
      </Popover>
    </div>
  </div>
</template>

<style scoped>
.chip {
  display: inline-flex;
  max-width: 100%;
  min-height: 2.25rem;
  align-items: center;
  gap: 0.5rem;
  border: 1px solid var(--sk-accent);
  border-radius: var(--sk-radius-md);
  background: var(--sk-panel);
  padding: 0 0.375rem 0 0.625rem;
  color: var(--sk-ink);
  font-size: 0.8125rem;
}
.off {
  display: grid;
  place-items: center;
  width: 1.5rem;
  height: 1.5rem;
  flex-shrink: 0;
  border-radius: var(--sk-radius-sm);
  color: var(--sk-muted);
}
.off:hover { background: var(--sk-hover); color: var(--sk-ink); }
</style>
