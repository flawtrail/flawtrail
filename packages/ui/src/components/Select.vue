<script setup lang="ts" generic="T extends string">
import { computed } from "vue";
import { Select, createListCollection } from "@ark-ui/vue/select";
import { Check, ChevronDown, ChevronsUpDown } from "@lucide/vue";
import { $t } from "@flawtrail/i18n/say";
import Icon from "./Icon.vue";
import type { SelectOption } from "../types";
import { uid } from "../utils";

const props = withDefaults(
  defineProps<{
    options: SelectOption<T>[];
    label?: string;
    /** Its name for screen readers, when there is no label to see. */
    ariaLabel?: string;
    help?: string;
    error?: string | null;
    placeholder?: string;
    disabled?: boolean;
    size?: "xs" | "sm";
    /** "words" stands in a sentence, in its type: what is chosen is part of the text. */
    variant?: "input" | "quiet" | "words";
    contentClass?: string;
  }>(),
  { size: "sm", variant: "input", contentClass: "min-w-[min(var(--reference-width),28rem)]" },
);
const model = defineModel<T | null | undefined>();
const helpId = uid("select-help");

const collection = computed(() =>
  createListCollection({
    items: props.options,
    itemToValue: (o) => o.value,
    itemToString: (o) => o.label,
    isItemDisabled: (o) => !!o.disabled,
  }),
);
/** Options in a row with the same heading. */
const groups = computed(() => {
  const found: { label: string; options: SelectOption<T>[] }[] = [];
  for (const o of props.options) {
    const last = found.at(-1);
    if (last && last.label === (o.group ?? "")) last.options.push(o);
    else found.push({ label: o.group ?? "", options: [o] });
  }
  return found;
});
const selected = computed(() => props.options.find((o) => o.value === model.value));
const arr = computed({
  get: () => (model.value ? [model.value as string] : []),
  set: (v: string[]) => {
    model.value = (v[0] ?? null) as T | null;
  },
});
</script>

<template>
  <Select.Root v-model="arr" :collection="collection" :disabled="disabled" :positioning="{ sameWidth: false, gutter: 4 }" lazy-mount unmount-on-exit as-child>
    <component :is="variant === 'words' ? 'span' : 'div'" :class="variant === 'words' ? 'relative' : 'relative flex flex-col gap-1.5'">
      <Select.Label v-if="label || ariaLabel" :class="label ? 'sk-label' : 'sr-only'">{{ label || ariaLabel }}</Select.Label>
      <Select.Control v-if="variant === 'words'" as-child>
        <span>
          <Select.Trigger class="sk-words" :aria-describedby="error || help ? helpId : undefined" :aria-invalid="error ? 'true' : undefined">{{ selected?.label ?? placeholder ?? $t("ui.select") }}<ChevronDown class="sk-words-mark" aria-hidden="true" /></Select.Trigger>
        </span>
      </Select.Control>
      <Select.Control v-else>
        <Select.Trigger
          :aria-describedby="error || help ? helpId : undefined"
          :aria-invalid="error ? 'true' : undefined"
          :class="[
            'flex w-full items-center gap-2 text-left',
            variant === 'input' ? 'sk-input' : 'h-7 rounded-md px-2 text-sm hover:bg-hover',
            size === 'xs' ? 'h-7 text-xs' : '',
          ]"
        >
          <span v-if="selected?.swatch" class="size-3.5 shrink-0 rounded-xs ring-1 ring-black/10" :style="{ background: selected.swatch }" />
          <Icon v-else-if="selected?.icon" :name="selected.icon" :size="14" class="text-muted" />
          <span :class="['min-w-0 flex-1 truncate', selected ? '' : 'text-faint']" :style="selected?.font ? { fontFamily: selected.font } : undefined">
            {{ selected?.label ?? placeholder ?? $t("ui.select") }}
          </span>
          <ChevronsUpDown :size="13" class="shrink-0 text-faint" />
        </Select.Trigger>
      </Select.Control>
      <p v-if="error" :id="helpId" class="sk-error" role="alert">{{ error }}</p>
      <p v-else-if="help" :id="helpId" class="sk-help">{{ help }}</p>
      <Teleport to="body">
        <Select.Positioner>
          <Select.Content :class="['sk-float sk-pop z-[75] max-h-[min(20rem,70dvh)] max-w-[calc(100vw-1rem)] overflow-y-auto p-1 outline-none', contentClass]">
            <component :is="g.label ? Select.ItemGroup : 'div'" v-for="(g, i) in groups" :key="i">
              <Select.ItemGroupLabel v-if="g.label" class="px-2 pt-2 pb-1 text-xs font-medium text-muted">{{ g.label }}</Select.ItemGroupLabel>
              <Select.Item v-for="o in g.options" :key="o.value" :item="o" :class="['sk-item', variant === 'words' && 'min-h-11 px-3 text-body']">
                <span v-if="o.swatch" class="size-3.5 shrink-0 rounded-xs ring-1 ring-black/10" :style="{ background: o.swatch }" />
                <Icon v-else-if="o.icon" :name="o.icon" :size="15" class="text-muted" />
                <span class="min-w-0 flex-1">
                  <Select.ItemText class="block truncate" :style="o.font ? { fontFamily: o.font } : undefined">{{ o.label }}</Select.ItemText>
                  <span v-if="o.description" class="block truncate text-xs text-muted">{{ o.description }}</span>
                </span>
                <Select.ItemIndicator><Check :size="14" class="text-accent" /></Select.ItemIndicator>
              </Select.Item>
            </component>
          </Select.Content>
        </Select.Positioner>
      </Teleport>
      <Select.HiddenSelect />
    </component>
  </Select.Root>
</template>
