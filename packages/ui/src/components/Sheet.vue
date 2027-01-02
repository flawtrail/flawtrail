<script setup lang="ts">
import { computed, useTemplateRef, watch } from "vue";
import { Dialog } from "@ark-ui/vue/dialog";
import { X } from "@lucide/vue";
import { $t } from "@flawtrail/i18n/say";
import { useCameFrom } from "../came-from";
import { useLayer } from "../layers";
import { clearSaveBar } from "../toast";

const props = withDefaults(defineProps<{
  side?: "right" | "left" | "bottom";
  title?: string;
  /** Its name for screen readers, when it has no title. */
  label?: string;
  widthClass?: string;
}>(), {
  side: "right",
  widthClass: "w-[min(92vw,380px)]",
});
const open = defineModel<boolean>("open", { default: false });
const layer = useLayer(open);
const cameFrom = useCameFrom(open);
// Messages stand above one from below, also when what it shows has arrived and it is higher.
const body = useTemplateRef<HTMLElement>("body");
watch([open, body], (_, __, stop) => {
  clearSaveBar();
  if (props.side !== "bottom" || !open.value || !body.value) return;
  const sizes = new ResizeObserver(clearSaveBar);
  sizes.observe(body.value);
  stop(() => sizes.disconnect());
}, { flush: "post" });
const placement = computed(() =>
  props.side === "bottom"
    ? "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-lg sk-sheet-bottom"
    : props.side === "left"
      ? `inset-y-0 left-0 ${props.widthClass} sk-sheet-left`
      : `inset-y-0 right-0 ${props.widthClass} sk-sheet-right`,
);
</script>

<template>
  <Dialog.Root v-model:open="open" :final-focus-el="cameFrom" lazy-mount unmount-on-exit>
    <Teleport to="body">
      <Dialog.Backdrop :style="{ zIndex: layer }" class="sk-fade fixed inset-0 bg-[var(--sk-scrim)]" />
      <Dialog.Positioner :style="{ zIndex: layer }" class="fixed inset-0 pointer-events-none">
        <Dialog.Content :data-bottom-sheet="side === 'bottom' && open ? '' : undefined" :aria-label="title ? undefined : label" :class="['pointer-events-auto fixed flex max-w-full flex-col bg-panel shadow-float outline-none', placement]">
          <div v-if="side === 'bottom'" class="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line-strong" />
          <div v-if="title" :class="['flex min-h-12 shrink-0 items-center gap-2 border-b border-line py-1.5 pr-4', side === 'right' ? 'pl-5' : 'pl-4']">
            <Dialog.Title class="flex-1 text-sm font-semibold [overflow-wrap:anywhere]">{{ title }}</Dialog.Title>
            <Dialog.CloseTrigger class="grid size-7 shrink-0 place-items-center max-sm:size-10 rounded-md text-muted hover:bg-hover hover:text-ink" :aria-label="$t('ui.close')">
              <X :size="16" />
            </Dialog.CloseTrigger>
          </div>
          <div ref="body" class="min-h-0 flex-1 overflow-y-auto"><slot /></div>
        </Dialog.Content>
      </Dialog.Positioner>
    </Teleport>
  </Dialog.Root>
</template>
