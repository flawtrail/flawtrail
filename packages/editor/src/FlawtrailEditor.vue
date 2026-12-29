<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { Extension } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { Editor, EditorContent, VueNodeViewRenderer } from "@tiptap/vue-3";
import { Placeholder } from "@tiptap/extensions";
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import type * as Y from "yjs";
import type { Awareness } from "y-protocols/awareness";
import type { DocNode } from "@flawtrail/core";
import { DocumentRoot } from "@flawtrail/renderer";
import { lowlight } from "@flawtrail/renderer/lowlight";
import { toast } from "@flawtrail/ui";
import { schemaExtensions, Figure, Callout, PageBreak, ComponentBlock, ComponentInline } from "./schema";
import { FRAGMENT } from "./collab";
import { useEditorEnv } from "./context";
import { SuggestMenu } from "./extensions/suggest";
import { FileDrop } from "./extensions/file-drop";
import { liveText } from "./extensions/live-text";
import { HeadingNumbers, setHeadingNumbers } from "./extensions/heading-numbers";
import { Spelling, ignoreKey, refreshSpelling } from "./extensions/spelling";
import { Todos, refreshTodos } from "./extensions/todos";
import { componentItems, snippetItems, textBlockItems, todoItem } from "./blocks";
import { startOfText } from "./selection";
import { toToolbar } from "./ui/toolbar";
import FigureView from "./views/FigureView.vue";
import CalloutView from "./views/CalloutView.vue";
import PageBreakView from "./views/PageBreakView.vue";
import ComponentBlockView from "./views/ComponentBlockView.vue";
import ComponentInlineView from "./views/ComponentInlineView.vue";
import CodeBlockView from "./views/CodeBlockView.vue";
import BubbleToolbar from "./ui/BubbleToolbar.vue";
import TableToolbar from "./ui/TableToolbar.vue";
import SpellingPopover from "./ui/SpellingPopover.vue";

// The document editor. With `ydoc` it edits the shared collaborative
// document (history, carets and persistence come from Yjs and the server);
// without it, it edits `content` locally and emits updates.

const props = withDefaults(
  defineProps<{
    content?: DocNode | null;
    ydoc?: Y.Doc | null;
    /** The XmlFragment of `ydoc` this editor edits (several editors can share one document). */
    field?: string;
    awareness?: Awareness | null;
    user?: { name: string; color: string } | null;
    editable?: boolean;
    numbered?: boolean;
    lang?: string;
    placeholder?: string;
    /** For short passages (snippets, finding fields): no page-height canvas or trailing space. */
    compact?: boolean;
    /** Accessible name of the editing area. */
    label?: string;
    /** Add an empty paragraph after a closing list, table or code block (off: opening never edits). */
    trailingNode?: boolean;
  }>(),
  { editable: true, numbered: true, lang: "en", placeholder: "Write, or type / for blocks and {{ for components", trailingNode: true },
);
const emit = defineEmits<{ ready: [editor: Editor]; update: [doc: DocNode]; selection: [] }>();

const env = useEditorEnv();
const editor = shallowRef<Editor | null>(null);
const todoWords = () => env.todoWords?.value ?? [];

const spelling = env.spelling;
const checksSpelling = computed(() => !!spelling && props.editable && spelling.on.value && spelling.languages.value.includes(props.lang));
const spellingPopover = ref<InstanceType<typeof SpellingPopover> | null>(null);

const SlashMenu = SuggestMenu.extend({ name: "slashMenu" });
const ComponentPicker = SuggestMenu.extend({ name: "componentPicker" });

const Shortcuts = Extension.create({
  name: "flawtrailShortcuts",
  addKeyboardShortcuts() {
    return {
      "Mod-Alt-m": () => {
        if (!env.comment || this.editor.state.selection.empty) return false;
        const { from, to } = this.editor.state.selection;
        const quote = this.editor.state.doc.textBetween(from, to, " ").slice(0, 280);
        void env.comment(quote).then((id) => id && this.editor.chain().setTextSelection({ from, to }).setComment(id).run());
        return true;
      },
      "Mod-j": () => {
        if (!env.ai || !env.aiEnabled?.value) return false;
        env.ai();
        return true;
      },
      "Alt-F10": () => toToolbar(this.editor),
    };
  },
});

function build(): Editor {
  const collab = !!props.ydoc;
  const editor = new Editor({
    editable: props.editable,
    content: collab ? undefined : (props.content ?? undefined),
    extensions: [
      ...schemaExtensions({
        history: !collab,
        trailingNode: props.trailingNode,
        override: {
          figure: Figure.extend({ addNodeView: () => VueNodeViewRenderer(FigureView) }),
          callout: Callout.extend({ addNodeView: () => VueNodeViewRenderer(CalloutView) }),
          pageBreak: PageBreak.extend({ addNodeView: () => VueNodeViewRenderer(PageBreakView) }),
          componentBlock: ComponentBlock.extend({ addNodeView: () => VueNodeViewRenderer(ComponentBlockView) }),
          componentInline: ComponentInline.extend({ addNodeView: () => VueNodeViewRenderer(ComponentInlineView) }),
          codeBlock: CodeBlockLowlight.extend({ addNodeView: () => VueNodeViewRenderer(CodeBlockView) }).configure({ lowlight, defaultLanguage: null }),
        },
      }),
      Placeholder.configure({
        showOnlyCurrent: true,
        includeChildren: false,
        placeholder: ({ node }) => (node.type.name === "heading" ? `Heading ${node.attrs.level}` : props.placeholder),
      }),
      HeadingNumbers.configure({ enabled: props.numbered }),
      SlashMenu.configure({
        char: "/",
        pluginKey: "slashMenu",
        items: () => [...todoItem(todoWords()), ...textBlockItems(), ...componentItems(env.components.value, env.themeName?.value), ...snippetItems(env.snippets?.value ?? [])],
      }),
      ComponentPicker.configure({
        char: "{{",
        pluginKey: "componentPicker",
        title: "Insert component",
        allowSpaces: true,
        allowedPrefixes: null,
        items: () => componentItems(env.components.value, env.themeName?.value),
      }),
      FileDrop.configure({ upload: env.upload ?? null, onError: (m) => toast.error("Couldn't add the image", { description: m }) }),
      Shortcuts,
      Spelling.configure({
        enabled: () => checksSpelling.value,
        check: (text, signal) => spelling!.check(text, props.lang, signal),
        isIgnored: (issue, words) => !!spelling?.ignored.value.has(ignoreKey(issue, words)),
        onOpen: (mark, fromKeyboard) => spellingPopover.value?.show(mark, fromKeyboard),
        onNone: () => toast.info("No marked words in this text."),
      }),
      Todos.configure({ words: todoWords }),
      ...(collab
        ? [
            liveText(props.ydoc!, props.field ?? FRAGMENT),
            ...(props.awareness ? [CollaborationCaret.configure({ provider: { awareness: props.awareness }, user: props.user ?? { name: "Someone", color: "#1f5a6e" } })] : []),
          ]
        : []),
    ],
    editorProps: {
      attributes: { class: "sk-prose sk-ed-content", lang: props.lang, "aria-label": props.label ?? "Document body", "aria-multiline": "true" },
      // Without a caret, as beside a table that is made by itself, the browser doesn't scroll here when Tab does.
      handleDOMEvents: {
        keyup: (view, event) => {
          if (event.key === "Tab" && !(view.state.selection instanceof TextSelection)) view.dom.scrollIntoView({ block: "nearest" });
        },
      },
    },
  });
  editor.view.dispatch(editor.state.tr.setSelection(startOfText(editor.state.doc)));
  return editor;
}

let timer: ReturnType<typeof setTimeout> | null = null;
function scheduleUpdate(e: Editor) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => emit("update", e.getJSON() as DocNode), 200);
}

const e = build();
e.on("update", () => scheduleUpdate(e));
e.on("selectionUpdate", () => emit("selection"));
e.on("create", () => {
  emit("ready", e);
  emit("update", e.getJSON() as DocNode);
});
editor.value = e;

watch(
  () => props.editable,
  (v) => editor.value?.setEditable(v),
);
watch(
  () => props.numbered,
  (v) => editor.value && setHeadingNumbers(editor.value as never, v),
);
watch([checksSpelling, () => spelling?.ignored.value], () => editor.value && refreshSpelling(editor.value));
watch(todoWords, () => editor.value && refreshTodos(editor.value));
watch(
  () => props.content,
  (c) => {
    // Local mode only: replace the content when the parent loads a different document.
    if (props.ydoc || !editor.value || !c) return;
    if (JSON.stringify(c) !== JSON.stringify(editor.value.getJSON())) editor.value.commands.setContent(c, { emitUpdate: false });
  },
);

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
  editor.value?.destroy();
});

defineExpose({ editor });
</script>

<template>
  <DocumentRoot :ctx="env.renderCtx.value" class="sk-ed" :data-editable="editable || undefined" :data-compact="compact || undefined">
    <EditorContent v-if="editor" :editor="editor" />
    <template v-if="editor && editable">
      <BubbleToolbar :editor="editor" />
      <TableToolbar :editor="editor" />
      <SpellingPopover v-if="spelling" ref="spellingPopover" :editor="editor" @ignore="spelling.ignore" />
    </template>
  </DocumentRoot>
</template>
