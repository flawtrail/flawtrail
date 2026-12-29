<script setup lang="ts">
import { Button, Menu, type ButtonSize, type ButtonVariant, type MenuEntry } from "@flawtrail/ui";

// Downloads the report: as a PDF, or as a Word file to go on writing in. Whose
// role doesn't let them have Word gets one button, for the PDF.
defineOptions({ inheritAttrs: false });
const props = withDefaults(
  defineProps<{
    /** Which report the button is for, when there are several on the page. */
    what?: string;
    size?: ButtonSize;
    variant?: ButtonVariant;
    /** This file is being made. */
    busy: boolean;
    disabled?: boolean;
    /** The PDF of a version just delivered is on its way. */
    pdfPending?: boolean;
    /** The PDF has one. A Word file never has. */
    password?: boolean;
    /** Keys for the PDF. */
    shortcut?: string;
  }>(),
  { what: undefined, size: "sm", variant: "ghost", shortcut: undefined },
);
const emit = defineEmits<{ download: [format: ReportFormat] }>();

const { can } = useMe();
const word = computed(() => can("reports.word"));
const items = computed<MenuEntry[]>(() => [
  { label: "PDF", description: props.pdfPending ? "Generating…" : props.password ? "For reading and sharing. Password protected" : "For reading and sharing", icon: "file-text", shortcut: props.shortcut, disabled: props.pdfPending, onSelect: () => emit("download", "pdf") },
  { label: "Word", description: props.password ? "For editing. Not password protected" : "For editing. The layout differs slightly", icon: "pencil-line", onSelect: () => emit("download", "docx") },
]);
</script>

<template>
  <Button v-if="!word" :size="size" :variant="variant" icon="file-down" :loading="busy || pdfPending" :disabled="disabled" :aria-label="what && `Download PDF of ${what}`" v-bind="$attrs" @click="emit('download', 'pdf')">Download PDF</Button>
  <Menu v-else :items="items" placement="bottom-end" width="w-64">
    <Button :size="size" :variant="variant" icon="file-down" icon-right="chevron-down" :loading="busy" :disabled="disabled" :aria-label="what && `Download ${what}`" v-bind="$attrs">Download</Button>
  </Menu>
</template>
