<script setup lang="ts">
import { computed } from "vue";
import type { Editor } from "@tiptap/core";
import { componentTitle, type FieldDefinition } from "@flawtrail/core";
import { Button, Icon, Tooltip } from "@flawtrail/ui";
import { useEditorEnv } from "../context";
import { moveNode, neighbour, setNodeAttrs, type SelectedNode } from "../selection";
import ComponentPropsForm from "./ComponentPropsForm.vue";

// Properties of the selected component, in the side panel.

const props = defineProps<{ editor: Editor; node: SelectedNode; fieldDefs?: FieldDefinition[] }>();
const env = useEditorEnv();

const name = computed(() => String(props.node.attrs.name ?? ""));
const def = computed(() => env.components.value.find((c) => c.name === name.value));
const values = computed(() => (props.node.attrs.props as Record<string, unknown>) ?? {});

function update(next: Record<string, unknown>) {
  setNodeAttrs(props.editor, props.node.pos, { props: next });
}

function duplicate() {
  const node = props.editor.state.doc.nodeAt(props.node.pos);
  if (!node) return;
  const at = props.node.pos + node.nodeSize;
  props.editor.chain().insertContentAt(at, node.toJSON()).setNodeSelection(at).run();
}

function remove() {
  props.editor.chain().focus().deleteSelection().run();
}

function reset() {
  update({});
}
</script>

<template>
  <div class="flex flex-col">
    <header class="flex items-start gap-3 border-b border-line px-4 py-3.5">
      <span class="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-sunken text-ink-2">
        <Icon :name="def?.icon ?? 'puzzle'" :size="15" />
      </span>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ def?.label ?? componentTitle(name) }}</p>
        <p v-if="def?.description" class="mt-0.5 text-xs text-muted">{{ def.description }}</p>
      </div>
      <div class="flex shrink-0 items-center">
        <template v-if="node.type === 'componentBlock'">
          <Tooltip content="Move up">
            <Button variant="ghost" size="xs" square icon="arrow-up" aria-label="Move up" :disabled="!neighbour(editor, node.pos, -1)" @click="moveNode(editor, node.pos, -1)" />
          </Tooltip>
          <Tooltip content="Move down">
            <Button variant="ghost" size="xs" square icon="arrow-down" aria-label="Move down" :disabled="!neighbour(editor, node.pos, 1)" @click="moveNode(editor, node.pos, 1)" />
          </Tooltip>
        </template>
        <Tooltip content="Duplicate">
          <Button variant="ghost" size="xs" square icon="copy" aria-label="Duplicate" @click="duplicate" />
        </Tooltip>
        <Tooltip content="Remove from document">
          <Button variant="ghost" size="xs" square icon="trash-2" aria-label="Remove" @click="remove" />
        </Tooltip>
      </div>
    </header>
    <div v-if="def" class="px-4 py-4">
      <ComponentPropsForm v-if="def.args.length" :args="def.args" :props="values" :field-defs="fieldDefs" @update="update" />
      <p v-else class="text-sm text-muted">This component has no settings.</p>
      <button v-if="Object.keys(values).length" type="button" class="mt-5 text-xs text-muted underline-offset-2 hover:text-ink hover:underline" @click="reset">
        Reset to defaults
      </button>
    </div>
    <p v-else class="px-4 py-4 text-sm text-danger [overflow-wrap:anywhere]">{{ env.renderCtx.value.missing(name) }}</p>
  </div>
</template>
