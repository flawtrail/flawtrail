<script setup lang="ts">
import { TextField } from "@flawtrail/ui";
import type { FoundParty, Party } from "~/utils/parties";

// Find a person or a group by typing, and add them to a list beside it.
const props = defineProps<{ label: string; placeholder: string; /** Only of this customer, or "own". */ customer?: string; /** People only. */ people?: boolean; /** Groups only. */ only?: "groups"; /** Already in the list. */ except: Pick<Party, "kind" | "id">[] }>();
const emit = defineEmits<{ pick: [party: FoundParty] }>();
const query = ref("");
const results = ref<FoundParty[]>([]);
const active = ref(0);
const searching = ref(false);
const failed = ref(false);
const listId = useId();
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;

watch(() => props.customer, () => ((query.value = ""), (results.value = [])));
watch(query, (q) => {
  clearTimeout(timer);
  const mine = ++asked;
  if (q.trim().length < 2) {
    results.value = [];
    searching.value = false;
    return;
  }
  searching.value = true;
  timer = setTimeout(async () => {
    const found = await findParties(q.trim(), { customer: props.customer, groups: !props.people }).catch(() => null);
    if (mine !== asked) return;
    failed.value = !found;
    const there = new Set(props.except.map(partyKey));
    results.value = (found ?? []).filter((p) => !there.has(partyKey(p)) && (!props.only || p.kind === "group")).slice(0, 6);
    active.value = 0;
    searching.value = false;
  }, 180);
});
function pick(p: FoundParty) {
  emit("pick", p);
  query.value = "";
}
function onKey(e: KeyboardEvent) {
  if (!results.value.length) return;
  const n = results.value.length;
  if (e.key === "ArrowDown") active.value = (active.value + 1) % n;
  else if (e.key === "ArrowUp") active.value = (active.value + n - 1) % n;
  else if (e.key === "Enter") pick(results.value[active.value]!);
  else if (e.key === "Escape") query.value = "";
  else return;
  e.preventDefault();
  e.stopPropagation();
}
</script>

<template>
  <!-- What it finds pushes down what comes after: it is used at the end of dialogs, which would cut off a list on top. -->
  <div @keydown="onKey">
    <TextField v-model="query" icon="user-plus" :placeholder="placeholder" :aria-label="label" :choices="results.length ? { list: listId, active: `${listId}-${active}` } : {}" autocomplete="off" />
    <ul v-if="results.length" :id="listId" class="mt-1 rounded-md border border-line bg-panel p-1" role="listbox" :aria-label="people ? 'People' : 'People and groups'">
      <li v-for="(p, i) in results" :id="`${listId}-${i}`" :key="partyKey(p)" role="option" :aria-selected="i === active" class="sk-item" @mouseenter="active = i" @click="pick(p)">
        <PersonAvatar :person="p" :size="20" />
        <span class="min-w-0 flex-1 text-left">
          <span class="block truncate text-sm">{{ p.name }}</span>
          <span v-if="p.hint" class="block truncate text-xs text-muted">{{ p.kind === "group" ? `Group, ${p.hint}` : p.hint }}</span>
        </span>
      </li>
    </ul>
    <p v-else-if="query.trim().length >= 2 && !searching" role="status" class="mt-1 text-xs text-muted">{{ failed ? "Couldn't search. Try again." : `No other matches for “${query.trim()}”.` }}</p>
  </div>
</template>
