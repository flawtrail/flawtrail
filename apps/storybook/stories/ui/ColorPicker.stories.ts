import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { show } from "../show";

const meta: Meta = { title: "UI/Color picker" };
export default meta;

const GROUPS = [
  { label: "This theme", colors: ["#1f5a6e", "#d9952f", "#7d8b87", "#172026", "#232b30", "#ffffff", "#6f9aa8", "#3e6b52", "#a3b5bb", "#8a5a2b"] },
  { label: "Used lately", colors: ["#5b3fd6", "#0f6e75"] },
];

/** Whatever is in the slot opens it: a swatch, a button, or the swatch of a ColorField. */
export const Openers = show(
  `<div class="flex items-center gap-4">
    <ColorPicker v-model="color" label="Colour of the stripe"><button type="button" class="size-9 rounded-full" :style="{ background: color }" /></ColorPicker>
    <ColorPicker v-model="color" label="Highlight"><Button icon="highlighter">Highlight</Button></ColorPicker>
    <ColorField v-model="color" aria-label="Cover" class="w-40" />
  </div>`,
  () => ({ color: ref("#5b3fd6") }),
);

export const Open = show(`<ColorPicker v-model="color" open label="Primary" :swatches="GROUPS"><Button>Primary</Button></ColorPicker>`, () => ({ GROUPS, color: ref("#1f5a6e") }));

/** With `against` it says whether the two can be used together. Without, whether white or black reads best. */
export const Against = show(
  `<div class="grid max-w-md gap-5">
    <ColorField v-model="text" label="Body text on white, enough" :against="page" />
    <ColorField v-model="large" label="Enough for a heading" :against="page" />
    <ColorField v-model="faint" label="Too little" :against="page" />
    <ColorField v-model="header" label="A table header with white text" :against="{ is: 'text', color: '#ffffff', label: 'the header text' }" />
  </div>`,
  () => ({ page: { is: "background", color: "#ffffff", label: "the page" }, text: ref("#42485e"), large: ref("#8a8fa3"), faint: ref("#c6cada"), header: ref("#14365d") }),
);
export const TooLittle = show(`<ColorPicker v-model="color" open label="Secondary text" :against="{ is: 'background', color: '#ffffff', label: 'the page' }"><Button>Secondary text</Button></ColorPicker>`, () => ({ color: ref("#c6cada") }));

/** Only where what is chosen can be stored with it. */
export const Transparency = show(`<ColorPicker v-model="color" open alpha label="Veil"><Button>Veil: {{ color }}</Button></ColorPicker>`, () => ({ color: ref("#5b3fd680") }));

export const NothingChosen = show(`<ColorPicker v-model="color" open label="Line"><Button>Line: {{ color || "none" }}</Button></ColorPicker>`, () => ({ color: ref("") }));

export const InADialog = show(
  `<Button @click="open = true">Open dialog</Button>
  <Dialog v-model:open="open" title="New label"><ColorField v-model="color" label="Background" :swatches="GROUPS" /></Dialog>`,
  () => ({ GROUPS, open: ref(false), color: ref("#6b4a8a") }),
);
