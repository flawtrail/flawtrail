<script setup lang="ts">
import { Icon, Popover, TextField } from "@flawtrail/ui";
import type { FoundParty } from "~/utils/parties";

// Choose one person, by typing their name. It looks like the other fields of a form.
const props = defineProps<{ label: string; help?: string; /** Only who can know of this customer's systems, or "own". */ customer?: string }>();
const person = defineModel<{ id: string; name: string; title: string } | null>({ required: true });

const open = ref(false);
const query = ref("");
const found = ref<FoundParty[]>([]);
const searching = ref(false);
const failed = ref(false);
let asked = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
async function find() {
  const mine = ++asked;
  const list = await findParties(query.value.trim(), { customer: props.customer, groups: false }).catch(() => null);
  if (mine !== asked) return;
  failed.value = !list;
  found.value = (list ?? []).slice(0, 20);
  searching.value = false;
}
watch(open, (now) => {
  if (!now) return;
  query.value = "";
  searching.value = true;
  void find();
});
watch(query, () => {
  clearTimeout(timer);
  searching.value = true;
  timer = setTimeout(find, 180);
});
onBeforeUnmount(() => clearTimeout(timer));
function pick(p: FoundParty) {
  person.value = { id: p.id, name: p.name, title: p.title ?? "" };
  open.value = false;
}
const id = useId();
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <span :id="`${id}-label`" class="sk-label">{{ label }}</span>
    <div class="relative">
      <Popover v-model:open="open" content-class="w-[min(24rem,calc(100vw-2rem))] p-2">
        <button type="button" class="sk-input flex h-9 w-full items-center gap-2 px-3 text-left text-sm" :aria-describedby="help ? `${id}-help` : undefined">
          <PersonAvatar v-if="person" :person="person" :size="20" />
          <span :class="['min-w-0 flex-1 truncate', !person && 'text-faint']">{{ person?.name ?? "Choose a person" }}</span>
          <span class="sr-only">. {{ label }}</span>
          <Icon name="chevron-down" :size="14" class="shrink-0 text-muted" />
        </button>
        <template #content>
          <TextField v-model="query" icon="search" placeholder="Find a person" aria-label="Find a person" autofocus @enter="found[0] && pick(found[0])" />
          <ul class="sk-scroll mt-1 max-h-64 overflow-y-auto">
            <li v-for="p in found" :key="p.id">
              <button type="button" class="sk-item w-full" @click="pick(p)">
                <PersonAvatar :person="p" :size="20" />
                <span class="min-w-0 flex-1 text-left">
                  <span class="block truncate text-sm">{{ p.name }}</span>
                  <span v-if="p.hint" class="block truncate text-xs text-muted">{{ p.hint }}</span>
                </span>
                <Icon v-if="p.id === person?.id" name="check" :size="14" class="text-accent" />
              </button>
            </li>
            <li v-if="!found.length" class="px-2 py-2 text-sm text-muted">{{ searching ? "Loading…" : failed ? "Couldn't search. Try again." : "No matches." }}</li>
          </ul>
        </template>
      </Popover>
    </div>
    <p v-if="help" :id="`${id}-help`" class="sk-help">{{ help }}</p>
  </div>
</template>
