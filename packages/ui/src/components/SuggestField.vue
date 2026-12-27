<script setup lang="ts">
import { computed, ref } from "vue";
import { Combobox, createListCollection } from "@ark-ui/vue/combobox";
import Field from "./Field.vue";
import { aboutField, uid } from "../utils";

// A line of text that offers what was written before, or what is usual. Anything else
// is fine too: to choose from a list, there is Select.
const props = defineProps<{
  suggestions: string[];
  label?: string;
  /** Its name for screen readers, when there is no label to see. */
  ariaLabel?: string;
  help?: string;
  error?: string | null;
  placeholder?: string;
  disabled?: boolean;
  maxlength?: number;
  inputClass?: string;
}>();
const model = defineModel<string>({ default: "" });
const id = uid("sf");
const root = ref<{ $el: HTMLElement } | null>(null);
defineExpose({ focus: () => root.value?.$el.querySelector("input")?.focus() });

const MOST = 50;
/** Whether they are writing. Somebody who opens the list to look sees all of it. */
const writing = ref(false);
/** "new york" finds America/New_York. */
const plain = (s: string) => s.trim().toLowerCase().replaceAll("_", " ");
const offered = computed(() => {
  const said = writing.value ? plain(model.value) : "";
  const found = props.suggestions.filter((s) => plain(s).includes(said));
  // It is there already.
  if (said && found.length === 1 && plain(found[0]!) === said) return [];
  const starts = (s: string) => Number(plain(s).startsWith(said));
  return found.sort((a, b) => starts(b) - starts(a)).slice(0, MOST);
});
const collection = computed(() => createListCollection({ items: offered.value }));
/** Asked for, by writing or with a click. It is only open with something in it: one that nobody sees would still take the next Escape. */
const wanted = ref(false);
const open = computed(() => wanted.value && !!offered.value.length);
function opens(e: { open: boolean; reason?: string }) {
  wanted.value = e.open;
  if (e.open) writing.value = e.reason === "input-change";
}

function write(v: string, reason?: string) {
  // The others are the list's own idea of what was chosen, and it only knows what it shows now.
  if (reason !== "input-change") return;
  writing.value = true;
  model.value = v;
}
</script>

<template>
  <Combobox.Root
    :collection="collection"
    :model-value="[]"
    :input-value="model"
    :ids="{ input: id }"
    :disabled="disabled"
    :positioning="{ sameWidth: true, gutter: 4 }"
    :open="open"
    :open-on-key-press="true"
    allow-custom-value
    open-on-click
    lazy-mount
    unmount-on-exit
    as-child
    @input-value-change="write($event.inputValue, $event.reason)"
    @value-change="model = $event.value[0] ?? model"
    @open-change="opens"
  >
    <Field ref="root" :label="label" :help="help" :error="error" :for="id">
      <Combobox.Control :class="['sk-input flex items-center gap-2', disabled ? 'opacity-55' : '']" :aria-invalid="error ? 'true' : undefined">
        <Combobox.Input
          autocomplete="off"
          :placeholder="placeholder"
          :maxlength="maxlength"
          :aria-label="ariaLabel"
          :aria-describedby="aboutField(id, error || help)"
          :aria-invalid="error ? 'true' : undefined"
          :class="['h-full min-w-0 flex-1 bg-transparent outline-none', inputClass]"
          @blur="!open && (wanted = false)"
        />
      </Combobox.Control>
      <Teleport to="body">
        <Combobox.Positioner>
          <Combobox.Content class="sk-float sk-pop z-[75] max-h-[min(16rem,50dvh)] overflow-y-auto p-1 outline-none">
            <Combobox.Item v-for="s in offered" :key="s" :item="s" class="sk-item">
              <Combobox.ItemText class="min-w-0 flex-1 truncate">{{ s }}</Combobox.ItemText>
            </Combobox.Item>
          </Combobox.Content>
        </Combobox.Positioner>
      </Teleport>
    </Field>
  </Combobox.Root>
</template>
