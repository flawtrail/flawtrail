<script setup lang="ts">
// Choosing a colour. What is in the slot opens the panel, which is fetched when
// somebody does: a page with many colours only has the buttons.
import { computed, onMounted, shallowRef, watch, type Component } from "vue";
import { ark } from "@ark-ui/vue/factory";
import { $t } from "@flawtrail/i18n/say";
import { uid } from "../utils";
import type { ColorGroup, ColorPair } from "../types";

const props = withDefaults(
  defineProps<{
    /** What the colour is for. Names the panel and, together with the colour, what opens it. */
    label: string;
    /** Colours to choose again, in groups with a name. */
    swatches?: ColorGroup[];
    /** What the colour is seen with, to say whether text can be read. */
    against?: ColorPair;
    /** Lets somebody make it see-through. A colour that is so already can always be changed. */
    alpha?: boolean;
    placement?: "bottom-start" | "bottom" | "bottom-end";
  }>(),
  { swatches: () => [], placement: "bottom-start" },
);
/** #rrggbb, or #rrggbbaa for one that lets something through. */
const model = defineModel<string>({ default: "#000000" });
const open = defineModel<boolean>("open", { default: false });

const ids = { trigger: uid("color"), content: uid("color-panel") };
const Panel = shallowRef<Component>();
const fetched = () => import("./ColorPickerPanel.vue");
async function load() {
  Panel.value ??= (await fetched()).default;
}
watch(open, (is) => is && load());
onMounted(() => open.value && load());

const trigger = computed(() => ({
  id: ids.trigger,
  "aria-label": `${props.label}, ${model.value || $t("ui.color.none")}`,
  "aria-haspopup": "dialog" as const,
  "aria-expanded": open.value,
  "aria-controls": open.value ? ids.content : undefined,
  onPointerenter: fetched,
  onPointerdown: load,
  onClick: () => (open.value = !open.value),
}));
</script>

<template>
  <ark.button v-bind="trigger" as-child><slot /></ark.button>
  <component :is="Panel" v-if="Panel" v-model="model" v-model:open="open" :ids="ids" :label="label" :swatches="swatches" :against="against" :alpha="alpha" :placement="placement" />
</template>
