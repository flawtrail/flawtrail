<script setup lang="ts">
import { Icon } from "@flawtrail/ui";
import type { PickerItem } from "~/utils/finding-types";
import type { FoundParty, Party } from "~/utils/parties";

// Who fixes a finding: people and groups. Each change is sent on its own, so that
// two owners who change it at the same time don't undo each other's.
const props = defineProps<{ fixers: Party[]; editable: boolean; /** Only of this customer, or "own". */ customer?: string }>();
const emit = defineEmits<{ add: [party: Party]; remove: [party: Party] }>();
const found = ref<FoundParty[]>([]);

async function search(q: string): Promise<PickerItem[]> {
  const there = new Set(props.fixers.map(partyKey));
  found.value = (await findParties(q, { customer: props.customer }).catch(() => [])).filter((p) => !there.has(partyKey(p)));
  return found.value.map((p) => ({ value: partyKey(p), label: p.name, hint: p.fixes ? p.hint : "Can only read", icon: p.kind === "group" ? "users-round" : "user-round" }));
}
function add(key: string | null) {
  const p = found.value.find((x) => partyKey(x) === key);
  if (!p) return;
  if (!p.fixes) toast.info(`${p.name} can read this finding, but not work on the fix.`, { description: "Their role doesn't allow it. An administrator can give them another one, like Developer." });
  emit("add", { kind: p.kind, id: p.id, name: p.name });
}
</script>

<template>
  <ul class="flex flex-col">
    <li v-for="p in fixers" :key="partyKey(p)" class="sk-fact-line group/row text-sm">
      <span class="flex min-w-0 flex-1"><PersonCard :person="p" :size="18" /></span>
      <button v-if="editable" type="button" class="grid h-(--fact-line) w-5 shrink-0 place-items-center rounded text-faint opacity-0 max-lg:w-9 max-lg:opacity-100 pointer-coarse:w-9 pointer-coarse:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover/row:opacity-100" :aria-label="`${p.name} no longer fixes it`" @click="emit('remove', p)">
        <Icon name="x" :size="12" />
      </button>
    </li>
    <li v-if="editable">
      <FindingSearchPicker :search="search" placeholder="Search people and groups" empty="Nobody by that name." @select="add">
        <button type="button" class="inline-flex h-(--fact-line) items-center gap-1 text-sm text-muted hover:text-ink"><Icon name="plus" :size="13" />{{ fixers.length ? "Add another" : "Ask someone to fix it" }}</button>
      </FindingSearchPicker>
    </li>
    <li v-else-if="!fixers.length" class="sk-fact-line text-sm text-faint"><span>Nobody yet</span></li>
  </ul>
</template>
