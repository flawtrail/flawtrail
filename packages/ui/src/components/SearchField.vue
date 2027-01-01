<script setup lang="ts" generic="T extends { id: string; label: string }">
import { computed, nextTick, ref } from "vue";
import { Combobox, createListCollection } from "@ark-ui/vue/combobox";
import { $t } from "@flawtrail/i18n/say";
import Icon from "./Icon.vue";

// A search box that offers something while one writes: filters, or what was meant. What is written stays what is
// searched for until somebody takes one of these, with the arrow keys and Enter or with a click.
const props = defineProps<{
  items: readonly T[];
  /** Its name, and what stands in it while it is empty. */
  label: string;
  /** Above the items. */
  help?: string;
  /** Show results in the flow of a dialog so they remain inside its focus trap. */
  inline?: boolean;
  placeholder?: string;
  autofocus?: boolean;
  /** The key that leads here. */
  shortcut?: string;
  maxlength?: number;
}>();
const model = defineModel<string>({ default: "" });
/** Whether somebody wants to see the items. They are only there when there are any. */
const wanted = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ write: [text: string]; take: [item: T]; enter: [] }>();

const box = ref<{ $el: HTMLElement } | null>(null);
const input = () => box.value?.$el.querySelector("input");
/** To the end of what is there, to go on writing. */
const focus = () => void nextTick(() => {
  const field = input();
  field?.focus();
  field?.setSelectionRange(field.value.length, field.value.length);
});
defineExpose({ focus });

const collection = computed(() => createListCollection({ items: props.items as T[], itemToValue: (i) => i.id, itemToString: (i) => i.label }));
const open = computed(() => wanted.value && !!props.items.length);
const marked = ref<string | null>(null);
function write(text: string, reason?: string) {
  // The others are the list's own idea of what was chosen.
  if (reason !== "input-change") return;
  model.value = text;
  wanted.value = true;
  emit("write", text);
}
function take(id: string | undefined) {
  const item = props.items.find((i) => i.id === id);
  if (!item) return;
  // Whoever takes it may want to go on, and opens it again.
  wanted.value = false;
  emit("take", item);
}
function enter(e: KeyboardEvent) {
  if (e.isComposing || (open.value && marked.value && props.items.some(i => i.id === marked.value))) return;
  if (props.inline) {
    e.preventDefault();
    if (open.value) take(props.items[0]?.id);
    return;
  }
  wanted.value = false;
  emit("enter");
}
function empty() {
  model.value = "";
  emit("write", "");
  emit("enter");
  focus();
}
</script>

<template>
  <Combobox.Root
    ref="box"
    :collection="collection"
    :model-value="[]"
    :input-value="model"
    :open="open"
    :positioning="{ gutter: 4, placement: 'bottom-start' }"
    allow-custom-value
    open-on-click
    :close-on-select="false"
    lazy-mount
    unmount-on-exit
    @input-value-change="write($event.inputValue, $event.reason)"
    @value-change="take($event.value[0])"
    @highlight-change="marked = $event.highlightedValue"
    @open-change="wanted = $event.open"
  >
    <Combobox.Control class="sk-input flex items-center gap-2">
      <Icon name="search" :size="15" class="-ml-0.5 shrink-0 text-faint" />
      <Combobox.Input autocomplete="off" spellcheck="false" :autofocus="autofocus" :placeholder="placeholder ?? label" :aria-label="label" :maxlength="maxlength" class="h-full min-w-0 flex-1 bg-transparent text-ellipsis outline-none" @keydown.enter="enter" />
      <button v-if="model" type="button" class="-mr-1 grid size-5 shrink-0 place-items-center rounded text-muted hover:bg-hover hover:text-ink max-sm:size-8" :aria-label="$t('ui.search.empty')" @click="empty"><Icon name="x" :size="12" /></button>
      <span v-else-if="shortcut" class="max-lg:hidden" aria-hidden="true"><kbd class="sk-kbd">{{ shortcut }}</kbd></span>
    </Combobox.Control>
    <Teleport to="body" :disabled="inline">
      <component :is="inline ? 'div' : Combobox.Positioner">
        <Combobox.Content class="max-h-[min(24rem,60dvh)] overflow-y-auto p-1 outline-none"
          :class="inline ? 'mt-1 rounded-md border border-line bg-panel' : 'sk-float sk-pop z-[75] w-[min(26rem,calc(100vw-2rem))]'">
          <p v-if="help" class="px-2 pt-1.5 pb-1 text-xs text-muted">{{ help }}</p>
          <Combobox.Item v-for="i in items" :key="i.id" :item="i" class="sk-item"><slot name="item" :item="i">{{ i.label }}</slot></Combobox.Item>
        </Combobox.Content>
      </component>
    </Teleport>
  </Combobox.Root>
</template>
