<script setup lang="ts">
import { AWAY_KINDS, AWAY_KIND_KEYS, AWAY_NAME_MAX, awayTitle, type Away, type AwayKind } from "@flawtrail/core";
import { Button, DatePicker, Icon, Select, TextField } from "@flawtrail/ui";

export interface AwayItem extends Away { id: string; /** The plugin that brings it; null when somebody added it here. */ from: string | null }

// When one person can't be booked for a test: what it is and the dates. There
// is nowhere to write why somebody is on holiday.
const props = defineProps<{ items: AwayItem[]; /** Whose, when it isn't one's own. */ person?: { id: string; name: string } }>();
const emit = defineEmits<{ changed: [] }>();

const KINDS = AWAY_KIND_KEYS.map((value) => ({ value, label: AWAY_KINDS[value].label }));
const kind = ref<AwayKind>("holiday");
const name = ref("");
const start = ref<string | null>("");
const end = ref<string | null>("");
const busy = ref(false);
const YEAR = { day: "numeric", month: "short", year: "numeric" } as const;
const days = (a: AwayItem) => (a.start === a.end ? formatDate(a.start, YEAR) : `${formatDate(a.start)} – ${formatDate(a.end, YEAR)}`);
const taken = computed(() => props.items.map((a) => ({ start: a.start, end: a.end, note: awayTitle(a) })));

async function add() {
  if (!start.value || busy.value) return;
  busy.value = true;
  try {
    // One day only counts too.
    await api("/api/away", { method: "POST", body: { person: props.person?.id, kind: kind.value, name: AWAY_KINDS[kind.value].named ? name.value : "", start: start.value, end: end.value || start.value } });
    [name.value, start.value, end.value] = ["", "", ""];
    toast.success("Added");
    emit("changed");
  } finally {
    busy.value = false;
  }
}
async function remove(a: AwayItem) {
  await api(`/api/away/${a.id}`, { method: "DELETE" });
  toast.success(`${awayTitle(a)} removed`);
  emit("changed");
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <ul v-if="items.length" class="divide-y divide-line rounded-sm border border-line" :aria-label="person ? `When ${person.name} is away` : 'When you are away'">
      <li v-for="a in items" :key="a.id" class="flex items-center gap-3 py-1.5 pr-1.5 pl-3 text-sm">
        <Icon :name="AWAY_KINDS[a.kind].icon" :size="15" class="shrink-0 text-muted" />
        <div class="flex min-w-0 flex-1 flex-wrap gap-x-2">
          <span class="text-ink [overflow-wrap:anywhere]">{{ awayTitle(a) }}</span>
          <span class="text-muted tabular-nums">{{ days(a) }}</span>
        </div>
        <span v-if="a.from" class="py-1.5 pr-1.5 text-xs text-muted [overflow-wrap:anywhere]">From {{ a.from }}</span>
        <Button v-else variant="ghost" size="sm" icon="x" square class="max-sm:size-9" :aria-label="`Remove ${awayTitle(a)}, ${days(a)}`" @click="remove(a)" />
      </li>
    </ul>
    <p v-else class="text-sm text-muted">Nothing added.</p>
    <div class="flex flex-col gap-2">
      <div class="flex gap-2">
        <Select v-model="kind" :options="KINDS" aria-label="Kind" class="w-36 shrink-0" />
        <TextField v-if="AWAY_KINDS[kind].named" v-model="name" size="sm" :maxlength="AWAY_NAME_MAX" aria-label="Which one" :placeholder="kind === 'conference' ? 'Like DEF CON' : 'Which one'" class="min-w-0 flex-1" />
      </div>
      <div class="flex items-center gap-2">
        <DatePicker v-model="start" v-model:end="end" range :taken="taken" aria-label="Days away" placeholder="First and last day" class="min-w-0 flex-1" />
        <Button variant="secondary" :disabled="!start" :loading="busy" @click="add">Add</Button>
      </div>
    </div>
  </div>
</template>
