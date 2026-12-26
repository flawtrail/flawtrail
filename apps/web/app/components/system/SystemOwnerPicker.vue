<script lang="ts">
export interface PickedOwner {
  id: string;
  name: string;
  title?: string;
  role: "owner" | "technical";
}
</script>

<script setup lang="ts">
import { Avatar, Button, Icon, Segmented, TextField } from "@flawtrail/ui";

// Owners of a system. An owner decides and can accept risk; a technical
// contact fixes and asks for retests. The first person added is the owner.

const props = defineProps<{ /** Only people of this customer, or "own". */ customer?: string }>();
const model = defineModel<PickedOwner[]>({ required: true });
watch(() => props.customer, () => ((query.value = ""), (results.value = [])));
const query = ref("");
const results = ref<{ id: string; name: string; title: string; vendor: string | null }[]>([]);
const searching = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

watch(query, (q) => {
  clearTimeout(timer);
  if (q.trim().length < 2) {
    results.value = [];
    return;
  }
  timer = setTimeout(async () => {
    searching.value = true;
    try {
      const r = await api<{ items: typeof results.value }>("/api/people", { query: { q: q.trim(), customer: props.customer } });
      results.value = r.items.filter((p) => !model.value.some((o) => o.id === p.id)).slice(0, 6);
    } catch {
      results.value = [];
    } finally {
      searching.value = false;
    }
  }, 180);
});

function add(p: { id: string; name: string; title: string }) {
  const role = model.value.some((o) => o.role === "owner") ? "technical" : "owner";
  model.value = [...model.value, { id: p.id, name: p.name, title: p.title, role }];
  query.value = "";
  results.value = [];
}
function remove(id: string) {
  model.value = model.value.filter((o) => o.id !== id);
}
function setRole(id: string, role: "owner" | "technical") {
  model.value = model.value.map((o) => (o.id === id ? { ...o, role } : o));
}
const roleOptions = [
  { label: "Owner", value: "owner" as const, title: "Decides on fixes and can accept risk" },
  { label: "Technical", value: "technical" as const, title: "Fixes findings and asks for retests" },
];
</script>

<template>
  <div class="flex flex-col gap-2">
    <ul v-if="model.length" class="divide-y divide-line rounded-md border border-line">
      <li v-for="o in model" :key="o.id" class="flex items-center gap-2.5 px-2.5 py-1.5">
        <Avatar :name="o.name" :size="22" />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm text-ink">{{ o.name }}</span>
          <span v-if="o.title" class="block truncate text-xs text-muted">{{ o.title }}</span>
        </span>
        <Segmented :model-value="o.role" :options="roleOptions" size="xs" @update:model-value="(v) => v && setRole(o.id, v)" />
        <Button size="xs" variant="ghost" square icon="x" :aria-label="`Remove ${o.name}`" @click="remove(o.id)" />
      </li>
    </ul>
    <div class="relative">
      <TextField v-model="query" icon="user-plus" placeholder="Add a person by name or title" aria-label="Add an owner" autocomplete="off" />
      <ul v-if="results.length" class="sk-float absolute inset-x-0 top-full z-10 mt-1 p-1" role="listbox" aria-label="People">
        <li v-for="p in results" :key="p.id">
          <button type="button" class="sk-item w-full" role="option" @click="add(p)">
            <Avatar :name="p.name" :size="20" />
            <span class="min-w-0 flex-1 text-left">
              <span class="block truncate text-sm">{{ p.name }}</span>
              <span class="block truncate text-xs text-muted">{{ p.title }}<template v-if="p.vendor">, {{ p.vendor }}</template></span>
            </span>
          </button>
        </li>
      </ul>
      <p v-else-if="query.trim().length >= 2 && !searching" class="mt-1 text-xs text-muted">Nobody matches “{{ query.trim() }}”.</p>
    </div>
    <p v-if="model.length && (!customer || customer === OWN_CUSTOMER) && !model.some((o) => o.role === 'owner')" class="flex items-center gap-1.5 text-xs text-warning">
      <Icon name="triangle-alert" :size="13" />Without an owner, nobody can accept risk on this system.
    </p>
  </div>
</template>
