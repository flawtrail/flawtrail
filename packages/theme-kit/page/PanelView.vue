<script setup lang="ts">
import { Button, Tabs } from "@flawtrail/ui";
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { isShown, type Shown, type Wish } from "../src/inspection";
import { provideActions, TABS, type Tab } from "./inspector/actions";
import DataPart from "./inspector/DataPart.vue";
import HowTo from "./inspector/HowTo.vue";
import LayoutPart from "./inspector/LayoutPart.vue";
import PagesPart from "./inspector/PagesPart.vue";
import SelectedPart from "./inspector/SelectedPart.vue";
import StylesPart from "./inspector/StylesPart.vue";

declare function acquireVsCodeApi(): { postMessage: (m: unknown) => void; getState: () => unknown; setState: (s: unknown) => void };
const code = acquireVsCodeApi();
const say = (wish: Wish) => code.postMessage(wish);
provideActions({ ask: say, open: (source) => say({ say: "open", source: { ...source } }) });

const shown = shallowRef<Shown | null>(null);
// The page is made again each time the panel comes back.
const kept = TABS.find((t) => t.value === code.getState())?.value;
const tab = ref<Tab>(kept ?? "layout");
watch(tab, (t) => code.setState(t));

const heard = (e: MessageEvent) => {
  if (e.origin === origin && isShown(e.data)) shown.value = e.data;
};
function escape(e: KeyboardEvent) {
  const { state } = shown.value ?? {};
  if (e.key !== "Escape" || !state?.inspecting) return;
  say(state.selected || state.gone ? { say: "clear" } : { say: "inspect", on: false });
}
onMounted(() => {
  addEventListener("message", heard);
  addEventListener("keydown", escape);
  say({ say: "ready" });
});
onBeforeUnmount(() => (removeEventListener("message", heard), removeEventListener("keydown", escape)));
</script>

<template>
  <main v-if="shown" class="@container h-full overflow-y-auto">
    <div v-if="shown.name === null" class="p-4 text-sm text-ink-2"><p>Open the preview of a theme to inspect its pages.</p></div>
    <div v-else-if="!shown.state.inspecting" class="flex flex-col items-start gap-3 p-4 text-sm text-ink-2">
      <p>See where something on a page comes from, how large it is on paper, and why it is on that page.</p>
      <Button icon="square-dashed-mouse-pointer" @click="say({ say: 'inspect', on: true })">Inspect</Button>
    </div>
    <HowTo v-else-if="!shown.state.selected" :gone="shown.state.gone" class="p-4" />
    <div v-else class="grid min-h-full @3xl:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]">
      <SelectedPart :it="shown.state.selected" class="p-4 pb-2 @3xl:border-r @3xl:border-line @3xl:pb-4" />
      <div class="min-w-0">
        <Tabs v-model="tab" aria-label="What to see" :tabs="[...TABS]" class="sticky top-0 z-10 bg-panel" />
        <div class="isolate px-4 pt-3 pb-4">
          <div v-if="tab === 'layout'" class="grid gap-x-6 gap-y-5 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <LayoutPart :it="shown.state.selected" />
            <PagesPart :it="shown.state.selected" class="@3xl:border-l @3xl:border-line @3xl:pl-6" />
          </div>
          <StylesPart v-else-if="tab === 'styles'" :it="shown.state.selected" />
          <DataPart v-else :it="shown.state.selected" />
        </div>
      </div>
    </div>
  </main>
</template>
