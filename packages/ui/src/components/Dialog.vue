<script setup lang="ts">
import { computed, useTemplateRef, watch } from "vue";
import { Dialog } from "@ark-ui/vue/dialog";
import { X } from "@lucide/vue";
import { $t } from "@flawtrail/i18n/say";
import { useCameFrom } from "../came-from";
import { useLayer } from "../layers";
import { clearSaveBar } from "../toast";

const props = withDefaults(
  defineProps<{
    title?: string;
    description?: string;
    size?: "sm" | "md" | "lg" | "xl" | "2xl";
    hideClose?: boolean;
    /** A press beside it doesn't close it, for what would be lost then. */
    stay?: boolean;
    bodyClass?: string;
  }>(),
  { size: "md", bodyClass: "px-5 pb-5" },
);
const open = defineModel<boolean>("open", { default: false });
const layer = useLayer(open);
const cameFrom = useCameFrom(open);
const buttons = useTemplateRef("buttons");
watch([open, buttons], clearSaveBar, { flush: "post" });
const widths = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl", "2xl": "max-w-6xl" } as const;
/** As it was until it is gone: what it asked about is often forgotten before it has faded out. */
const head = computed<{ title?: string; description?: string; width: string }>((was) => (open.value || !was ? { title: props.title, description: props.description, width: widths[props.size] } : was));
</script>

<template>
  <Dialog.Root v-model:open="open" :final-focus-el="cameFrom" :close-on-interact-outside="!stay" lazy-mount unmount-on-exit>
    <Dialog.Trigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </Dialog.Trigger>
    <Teleport to="body">
      <Dialog.Backdrop :style="{ zIndex: layer }" class="sk-fade fixed inset-0 bg-[var(--sk-scrim)] backdrop-blur-[1px]" />
      <Dialog.Positioner :style="{ zIndex: layer }" class="fixed inset-0 flex items-start justify-center overflow-y-auto px-2 py-[4dvh] sm:items-center sm:px-4">
        <Dialog.Content :class="['sk-float sk-dialog relative flex max-h-[92dvh] w-full min-w-0 flex-col outline-none', head.width]">
          <div v-if="head.title || !hideClose" class="flex shrink-0 items-start gap-3 px-5 pt-4 pb-3">
            <div class="min-w-0 flex-1">
              <Dialog.Title v-if="head.title" class="text-md font-semibold text-ink [overflow-wrap:anywhere]">{{ head.title }}</Dialog.Title>
              <Dialog.Description v-if="head.description" class="mt-0.5 text-sm text-muted [overflow-wrap:anywhere]">{{ head.description }}</Dialog.Description>
            </div>
            <Dialog.CloseTrigger v-if="!hideClose" class="-mr-1.5 grid size-7 shrink-0 max-sm:size-9 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" :aria-label="$t('ui.close')">
              <X :size="16" />
            </Dialog.CloseTrigger>
          </div>
          <div class="min-h-0 overflow-y-auto overscroll-contain" :class="bodyClass"><slot /></div>
          <footer v-if="$slots.footer" ref="buttons" :data-save-bar="open ? '' : undefined" class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3 sm:px-5 max-sm:[&>button]:min-h-10">
            <slot name="footer" />
          </footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Teleport>
  </Dialog.Root>
</template>
