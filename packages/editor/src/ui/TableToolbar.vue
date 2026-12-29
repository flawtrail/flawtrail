<script setup lang="ts">
import type { Editor } from "@tiptap/core";
import { BubbleMenu } from "@tiptap/vue-3/menus";
import { Icon, Menu, Tooltip } from "@flawtrail/ui";
import type { MenuEntry } from "@flawtrail/ui";
import { computed, ref } from "vue";
import { hasHeader, resizeColumn } from "../selection";
import { toolbarKeys } from "./toolbar";

// Row/column controls, shown above a table while the cursor is in it.

const props = defineProps<{ editor: Editor }>();

/** Empty until it shows, like the other toolbar. */
const shown = ref(false);
const shouldShow = ({ editor }: { editor: Editor }) => (shown.value = editor.isEditable && editor.isActive("table"));

function tableRect() {
  const { view, state } = props.editor;
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === "table") {
      const dom = view.nodeDOM($from.before(d)) as HTMLElement | null;
      const el = dom?.querySelector("table") ?? dom;
      if (el) return { getBoundingClientRect: () => el.getBoundingClientRect(), getClientRects: () => el.getClientRects() };
    }
  }
  return null;
}

const c = () => props.editor.chain().focus();
const rows = computed<MenuEntry[]>(() => [
  { label: "Insert row above", icon: "arrow-up", onSelect: () => c().addRowBefore().run() },
  { label: "Insert row below", icon: "arrow-down", onSelect: () => c().addRowAfter().run() },
  { label: "Header row", icon: "panel-top", checked: hasHeader(props.editor, "row"), onSelect: () => c().toggleHeaderRow().run() },
  { separator: true },
  { label: "Delete row", icon: "trash-2", danger: true, onSelect: () => c().deleteRow().run() },
]);
const cols = computed<MenuEntry[]>(() => [
  { label: "Insert column left", icon: "arrow-left", onSelect: () => c().addColumnBefore().run() },
  { label: "Insert column right", icon: "arrow-right", onSelect: () => c().addColumnAfter().run() },
  { label: "Header column", icon: "panel-left", checked: hasHeader(props.editor, "column"), onSelect: () => c().toggleHeaderColumn().run() },
  { separator: true },
  { label: "Wider column", icon: "plus", disabled: !resizeColumn(props.editor, 1, true), onSelect: () => void resizeColumn(props.editor, 1) },
  { label: "Narrower column", icon: "minus", disabled: !resizeColumn(props.editor, -1, true), onSelect: () => void resizeColumn(props.editor, -1) },
  { separator: true },
  { label: "Delete column", icon: "trash-2", danger: true, onSelect: () => c().deleteColumn().run() },
]);
const cells = computed<MenuEntry[]>(() => [
  { label: "Merge cells", icon: "combine", disabled: !props.editor.can().mergeCells(), onSelect: () => c().mergeCells().run() },
  { label: "Split cell", icon: "split", disabled: !props.editor.can().splitCell(), onSelect: () => c().splitCell().run() },
  { separator: true },
  { label: "Align left", icon: "align-left", onSelect: () => c().setCellAttribute("align", null).run() },
  { label: "Centre", icon: "align-center", onSelect: () => c().setCellAttribute("align", "center").run() },
  { label: "Align right", icon: "align-right", onSelect: () => c().setCellAttribute("align", "right").run() },
]);
</script>

<template>
  <BubbleMenu
    :editor="editor"
    :should-show="shouldShow"
    plugin-key="flawtrailTable"
    :get-referenced-virtual-element="tableRect"
    :options="{ placement: 'top-start', offset: 6 }"
  >
    <div v-if="shown" class="sk-ed-float sk-ed-bubble" role="toolbar" aria-label="Table" @mousedown.prevent @keydown="toolbarKeys(editor, $event)">
      <Menu :items="rows" placement="bottom-start">
        <button type="button" class="sk-ed-tb sk-ed-tb-text"><Icon name="rows-3" :size="14" /> Row</button>
      </Menu>
      <Menu :items="cols" placement="bottom-start">
        <button type="button" class="sk-ed-tb sk-ed-tb-text"><Icon name="columns-3" :size="14" /> Column</button>
      </Menu>
      <Menu :items="cells" placement="bottom-start">
        <button type="button" class="sk-ed-tb sk-ed-tb-text"><Icon name="grid-3x3" :size="14" /> Cell</button>
      </Menu>
      <span class="sk-ed-tb-sep" />
      <Tooltip content="Delete table">
        <button type="button" class="sk-ed-tb" aria-label="Delete table" @click="c().deleteTable().run()"><Icon name="trash-2" :size="15" /></button>
      </Tooltip>
    </div>
  </BubbleMenu>
</template>
