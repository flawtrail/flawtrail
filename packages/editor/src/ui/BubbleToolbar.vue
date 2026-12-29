<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { BubbleMenu } from "@tiptap/vue-3/menus";
import { Icon, Menu, Tooltip } from "@flawtrail/ui";
import type { MenuEntry } from "@flawtrail/ui";
import { useEditorEnv } from "../context";
import { toolbarKeys } from "./toolbar";

// The formatting toolbar that follows a text selection.

const props = defineProps<{ editor: Editor }>();
const env = useEditorEnv();
const linkOpen = ref(false);
const linkValue = ref("");
const linkInput = ref<HTMLInputElement | null>(null);
/** Empty until it shows: it would be drawn again with every key, in every editor on the page. */
const shown = ref(false);

const shouldShow = (at: { editor: Editor; from: number; to: number }) => (shown.value = hasText(at));
function hasText({ editor, from, to }: { editor: Editor; from: number; to: number }) {
  if (!editor.isEditable || from === to) return false;
  const sel = editor.state.selection;
  if (sel instanceof NodeSelection) return false;
  if (editor.isActive("codeBlock")) return false;
  return editor.state.doc.textBetween(from, to, " ").trim().length > 0 || linkOpen.value;
}

const e = () => props.editor.chain().focus();

const turnInto = computed<MenuEntry[]>(() => [
  { label: "Text", icon: "pilcrow", checked: props.editor.isActive("paragraph"), onSelect: () => e().setParagraph().run() },
  { label: "Heading 1", icon: "heading-1", checked: props.editor.isActive("heading", { level: 1 }), onSelect: () => e().setHeading({ level: 1 }).run() },
  { label: "Heading 2", icon: "heading-2", checked: props.editor.isActive("heading", { level: 2 }), onSelect: () => e().setHeading({ level: 2 }).run() },
  { label: "Heading 3", icon: "heading-3", checked: props.editor.isActive("heading", { level: 3 }), onSelect: () => e().setHeading({ level: 3 }).run() },
  { label: "Heading 4", icon: "heading-4", checked: props.editor.isActive("heading", { level: 4 }), onSelect: () => e().setHeading({ level: 4 }).run() },
  { separator: true },
  { label: "Bulleted list", icon: "list", checked: props.editor.isActive("bulletList"), onSelect: () => e().toggleBulletList().run() },
  { label: "Numbered list", icon: "list-ordered", checked: props.editor.isActive("orderedList"), onSelect: () => e().toggleOrderedList().run() },
  { label: "Checklist", icon: "list-checks", checked: props.editor.isActive("taskList"), onSelect: () => e().toggleTaskList().run() },
  { label: "Quote", icon: "quote", checked: props.editor.isActive("blockquote"), onSelect: () => e().toggleBlockquote().run() },
  { label: "Callout", icon: "info", checked: props.editor.isActive("callout"), onSelect: () => e().toggleCallout("info").run() },
]);

const blockLabel = computed(() => {
  for (let l = 1; l <= 4; l++) if (props.editor.isActive("heading", { level: l })) return `Heading ${l}`;
  if (props.editor.isActive("bulletList")) return "Bulleted list";
  if (props.editor.isActive("orderedList")) return "Numbered list";
  if (props.editor.isActive("taskList")) return "Checklist";
  if (props.editor.isActive("blockquote")) return "Quote";
  return "Text";
});

const more = computed<MenuEntry[]>(() => [
  { label: "Subscript", icon: "subscript", shortcut: "Mod+,", checked: props.editor.isActive("subscript"), onSelect: () => e().toggleSubscript().run() },
  { label: "Superscript", icon: "superscript", shortcut: "Mod+.", checked: props.editor.isActive("superscript"), onSelect: () => e().toggleSuperscript().run() },
  { separator: true },
  { label: "Align left", icon: "align-left", checked: props.editor.isActive({ textAlign: "left" }), onSelect: () => e().setTextAlign("left").run() },
  { label: "Centre", icon: "align-center", checked: props.editor.isActive({ textAlign: "center" }), onSelect: () => e().setTextAlign("center").run() },
  { label: "Align right", icon: "align-right", checked: props.editor.isActive({ textAlign: "right" }), onSelect: () => e().setTextAlign("right").run() },
  { label: "Justify", icon: "align-justify", checked: props.editor.isActive({ textAlign: "justify" }), onSelect: () => e().setTextAlign("justify").run() },
  { separator: true },
  { label: "Clear formatting", icon: "rotate-ccw", onSelect: () => e().unsetAllMarks().run() },
]);

const HIGHLIGHTS = ["#fde68a", "#bbf7d0", "#bae6fd", "#fecdd3", "#e9d5ff"];
const highlightItems = computed<MenuEntry[]>(() => [
  ...HIGHLIGHTS.map((c, i) => ({
    label: ["Yellow", "Green", "Blue", "Pink", "Purple"][i]!,
    icon: "highlighter",
    checked: props.editor.isActive("highlight", { color: c }),
    onSelect: () => e().setHighlight({ color: c }).run(),
  })),
  { separator: true },
  { label: "No highlight", icon: "x", onSelect: () => e().unsetHighlight().run() },
]);

function openLink() {
  linkValue.value = String(props.editor.getAttributes("link").href ?? "");
  linkOpen.value = true;
  void nextTick(() => linkInput.value?.focus());
}
function applyLink() {
  const href = linkValue.value.trim();
  if (!href) e().extendMarkRange("link").unsetLink().run();
  else e().extendMarkRange("link").setLink({ href: /^(https?:|mailto:|tel:|#|\/)/i.test(href) ? href : `https://${href}` }).run();
  linkOpen.value = false;
}

async function comment() {
  if (!env.comment) return;
  const { from, to } = props.editor.state.selection;
  const quote = props.editor.state.doc.textBetween(from, to, " ").slice(0, 280);
  const id = await env.comment(quote);
  if (id) props.editor.chain().setTextSelection({ from, to }).setComment(id).run();
}

const marks = computed(() => [
  { name: "bold", icon: "bold", label: "Bold", shortcut: "Mod+B", run: () => e().toggleBold().run() },
  { name: "italic", icon: "italic", label: "Italic", shortcut: "Mod+I", run: () => e().toggleItalic().run() },
  { name: "underline", icon: "underline", label: "Underline", shortcut: "Mod+U", run: () => e().toggleUnderline().run() },
  { name: "strike", icon: "strikethrough", label: "Strikethrough", shortcut: "Mod+Shift+S", run: () => e().toggleStrike().run() },
  { name: "code", icon: "code", label: "Inline code", shortcut: "Mod+E", run: () => e().toggleCode().run() },
]);
</script>

<template>
  <BubbleMenu :editor="editor" :should-show="shouldShow" plugin-key="flawtrailBubble" :options="{ placement: 'top', offset: 8 }">
    <div v-if="shown" class="sk-ed-float sk-ed-bubble" role="toolbar" aria-label="Formatting" @mousedown.prevent @keydown="toolbarKeys(editor, $event)">
      <template v-if="!linkOpen">
        <Menu :items="turnInto" placement="bottom-start" width="13rem">
          <button type="button" class="sk-ed-tb sk-ed-tb-text" :aria-label="`${blockLabel}, change the type of text`">
            {{ blockLabel }}
            <Icon name="chevron-down" :size="13" />
          </button>
        </Menu>
        <span class="sk-ed-tb-sep" />
        <Tooltip v-for="m in marks" :key="m.name" :content="m.label" :shortcut="m.shortcut">
          <button type="button" class="sk-ed-tb" :aria-pressed="editor.isActive(m.name)" :aria-label="m.label" @click="m.run">
            <Icon :name="m.icon" :size="15" />
          </button>
        </Tooltip>
        <Tooltip content="Link" shortcut="Mod+K">
          <button type="button" class="sk-ed-tb" :aria-pressed="editor.isActive('link')" aria-label="Link" @click="openLink">
            <Icon name="link" :size="15" />
          </button>
        </Tooltip>
        <Menu :items="highlightItems" placement="bottom-start">
          <button type="button" class="sk-ed-tb" :aria-pressed="editor.isActive('highlight')" aria-label="Highlight">
            <Icon name="highlighter" :size="15" />
          </button>
        </Menu>
        <Menu :items="more" placement="bottom-end">
          <button type="button" class="sk-ed-tb" aria-label="More formatting"><Icon name="ellipsis" :size="15" /></button>
        </Menu>
        <template v-if="env.comment || (env.ai && env.aiEnabled?.value)">
          <span class="sk-ed-tb-sep" />
          <Tooltip v-if="env.comment" content="Comment" shortcut="Mod+Alt+M">
            <button type="button" class="sk-ed-tb" aria-label="Comment" @click="comment"><Icon name="message-square" :size="15" /></button>
          </Tooltip>
          <Tooltip v-if="env.ai && env.aiEnabled?.value" content="Ask AI" shortcut="Mod+J">
            <button type="button" class="sk-ed-tb sk-ed-tb-text" aria-label="Ask AI" @click="env.ai?.()">
              <Icon name="sparkles" :size="14" /> AI
            </button>
          </Tooltip>
        </template>
      </template>
      <form v-else class="sk-ed-link-form" @submit.prevent="applyLink">
        <Icon name="link" :size="14" class="text-muted" />
        <input ref="linkInput" v-model="linkValue" aria-label="Link" placeholder="Paste or type a link" @keydown.esc.prevent="linkOpen = false" />
        <button type="submit" class="sk-ed-tb sk-ed-tb-text">Apply</button>
        <button v-if="editor.isActive('link')" type="button" class="sk-ed-tb" aria-label="Remove link" @click="linkValue = ''; applyLink()">
          <Icon name="link-2-off" :size="14" />
        </button>
      </form>
    </div>
  </BubbleMenu>
</template>
