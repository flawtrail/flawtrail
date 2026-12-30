<script setup lang="ts">
import { Button, Field, Menu, type MenuEntry } from "@flawtrail/ui";

// Some of many, in an order of their own: the columns of a list, the facts at the top of a page.
const props = defineProps<{ label: string; help?: string; choices: { value: string; label: string }[]; add: string; max?: number }>();
const model = defineModel<string[]>({ required: true });
const nameOf = (v: string) => props.choices.find((c) => c.value === v)?.label;
/** What isn't there any more keeps its place until somebody saves, and nobody has to see it. */
const chosen = computed(() => model.value.filter((v) => nameOf(v)));
const left = computed(() => props.choices.filter((c) => !model.value.includes(c.value)));
const full = computed(() => !!props.max && chosen.value.length >= props.max);
const said = ref("");
function move(from: number, to: number) {
  if (to < 0 || to >= chosen.value.length) return;
  const v = chosen.value[from]!;
  model.value = moved(chosen.value, from, to);
  said.value = $t("inventory.settings.movedTo", { name: nameOf(v)!, place: to + 1, of: chosen.value.length });
}
const row = useReorder(move);
const menu = (i: number): MenuEntry[] => [
  { label: $t("inventory.settings.up"), icon: "arrow-up", disabled: i === 0, onSelect: () => move(i, i - 1) },
  { label: $t("inventory.settings.down"), icon: "arrow-down", disabled: i === chosen.value.length - 1, onSelect: () => move(i, i + 1) },
];
const box = useTemplateRef<HTMLElement>("box");
/** What had the focus is gone, so the one that took its place gets it. */
async function drop(i: number) {
  model.value = chosen.value.filter((_, at) => at !== i);
  await nextTick();
  const all = box.value?.querySelectorAll<HTMLElement>("[data-take-off]") ?? [];
  (all[Math.min(i, all.length - 1)] ?? box.value?.querySelector<HTMLElement>("[data-add] button"))?.focus();
}
const more = computed<MenuEntry[]>(() => left.value.map((c) => ({ label: c.label, onSelect: () => (model.value = [...chosen.value, c.value]) })));
</script>

<template>
  <Field :label="label" :help="help">
    <div ref="box" class="flex flex-col items-start gap-2">
      <ol v-if="chosen.length" class="w-full max-w-md divide-y divide-line rounded-md border border-line">
        <li v-for="(v, i) in chosen" :key="v" v-bind="row(i)" :class="['flex items-center gap-1 py-1 pr-1 pl-1 text-sm', row(i).class]">
          <Menu :items="menu(i)"><Button variant="ghost" size="xs" square icon="grip-vertical" class="cursor-grab text-faint" :aria-label="$t('inventory.settings.move', { name: nameOf(v)! })" /></Menu>
          <span class="min-w-0 flex-1 [overflow-wrap:anywhere] text-ink">{{ nameOf(v) }}</span>
          <Button data-take-off variant="ghost" size="xs" square icon="x" :aria-label="$t('inventory.settings.takeOff', { name: nameOf(v)! })" @click="drop(i)" />
        </li>
      </ol>
      <span v-if="more.length" data-add><Menu :items="more"><Button size="xs" icon="plus" :disabled="full">{{ add }}</Button></Menu></span>
      <p class="sr-only" aria-live="polite">{{ said }}</p>
    </div>
  </Field>
</template>
