<script setup lang="ts">
import { Button, Icon, Tabs } from "@flawtrail/ui";
import { ref } from "vue";
import type { State } from "../../src/inspection";
import { TABS, useActions, type Tab } from "./actions";
import DataPart from "./DataPart.vue";
import HowTo from "./HowTo.vue";
import LayoutPart from "./LayoutPart.vue";
import PagesPart from "./PagesPart.vue";
import SelectedPart from "./SelectedPart.vue";
import StylesPart from "./StylesPart.vue";

// The inspector beside or below the pages.
defineProps<{ state: State }>();
const { ask } = useActions();
const tab = ref<Tab>("layout");
</script>

<template>
  <div class="flex h-full min-w-0 flex-col bg-panel">
    <header class="flex shrink-0 items-center gap-2 px-3 pt-2 pb-1">
      <Icon name="square-dashed-mouse-pointer" :size="16" class="text-accent" />
      <h2 class="font-semibold">Inspector</h2>
      <Button variant="ghost" size="xs" square icon="x" class="ml-auto" aria-label="Close the inspector" @click="ask({ say: 'inspect', on: false })" />
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto" tabindex="0" role="region" aria-label="What is selected">
      <template v-if="state.selected">
        <SelectedPart :it="state.selected" class="px-3 pb-2" />
        <Tabs v-model="tab" aria-label="What to see" :tabs="[...TABS]" class="sticky top-0 z-10 bg-panel" />
        <div class="isolate px-3 pt-3 pb-6">
          <div v-if="tab === 'layout'" class="flex flex-col gap-5"><LayoutPart :it="state.selected" /><PagesPart :it="state.selected" class="border-t border-line pt-4" /></div>
          <StylesPart v-else-if="tab === 'styles'" :it="state.selected" />
          <DataPart v-else :it="state.selected" />
        </div>
      </template>
      <HowTo v-else :gone="state.gone" class="px-3 pt-1 pb-6" />
    </div>
  </div>
</template>
