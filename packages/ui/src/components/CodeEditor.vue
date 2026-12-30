<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder as cmPlaceholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, StreamLanguage, bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { autocompletion, closeBrackets, closeBracketsKeymap, completeFromList, completionKeymap, type Completion } from "@codemirror/autocomplete";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { vue } from "@codemirror/lang-vue";
import { css } from "@codemirror/lang-css";
import { tags as t } from "@lezer/highlight";

// A code field (CodeMirror 6) for component templates and CSS. Errors from
// the server or the compiler show as line markers; `completions` adds words
// (helpers, scope names) to the language's own suggestions. Tab indents;
// press Escape first to move focus on with Tab.

export interface CodeError {
  line: number;
  column?: number;
  message: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    language?: "vue" | "css" | "json" | "text";
    errors?: CodeError[];
    completions?: Completion[];
    placeholder?: string;
    readonly?: boolean;
    ariaLabel?: string;
    minHeight?: string;
  }>(),
  { language: "text", errors: () => [], completions: () => [], placeholder: "", readonly: false, minHeight: "12rem" },
);
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const host = ref<HTMLDivElement | null>(null);
const view = shallowRef<EditorView | null>(null);
const editable = new Compartment();
const extra = new Compartment();

const highlight = HighlightStyle.define([
  { tag: [t.tagName, t.keyword, t.controlKeyword, t.definitionKeyword], color: "var(--sk-accent)" },
  { tag: [t.attributeName, t.propertyName], color: "var(--sk-info)" },
  { tag: [t.string, t.special(t.string), t.attributeValue], color: "var(--sk-code-string)" },
  { tag: [t.number, t.bool, t.null, t.unit, t.color], color: "var(--sk-warning)" },
  { tag: [t.comment, t.blockComment, t.lineComment], color: "var(--sk-code-quiet)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--sk-ink)", fontWeight: "550" },
  { tag: [t.className, t.labelName, t.typeName], color: "var(--sk-ink)" },
  { tag: [t.angleBracket, t.bracket, t.punctuation, t.separator, t.operator], color: "var(--sk-muted)" },
  { tag: t.invalid, color: "var(--sk-danger)" },
]);

const theme = EditorView.theme({
  "&": { color: "var(--sk-ink-2)", backgroundColor: "transparent", fontSize: "12.5px", height: "100%" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.65" },
  ".cm-content": { padding: "10px 0", caretColor: "var(--sk-ink)" },
  ".cm-line": { padding: "0 12px 0 6px" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--sk-faint)", border: "none", paddingLeft: "6px" },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "2.2em", padding: "0 4px 0 0" },
  ".cm-activeLine": { backgroundColor: "var(--sk-hover)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--sk-muted)" },
  ".cm-cursor": { borderLeftColor: "var(--sk-ink)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--sk-accent-soft) !important" },
  ".cm-matchingBracket": { backgroundColor: "var(--sk-active)", outline: "none" },
  ".cm-placeholder": { color: "var(--sk-faint)" },
  ".cm-tooltip": { backgroundColor: "var(--sk-panel)", border: "1px solid var(--sk-line)", borderRadius: "6px", color: "var(--sk-ink-2)", boxShadow: "0 8px 24px -12px rgb(0 0 0 / 0.35)" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { backgroundColor: "var(--sk-active)", color: "var(--sk-ink)" },
  ".cm-completionInfo": { padding: "6px 8px", maxWidth: "320px" },
  ".cm-diagnostic": { padding: "4px 8px", borderLeftWidth: "3px" },
  ".cm-diagnostic-error": { borderLeftColor: "var(--sk-danger)" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--sk-danger)", textUnderlineOffset: "3px" },
  ".cm-gutter-lint": { width: "1em" },
});

/** JSON is only looked at here, so telling its words apart is enough. */
const json = StreamLanguage.define({
  token(s) {
    if (s.eatSpace()) return null;
    if (s.match(/^"(?:[^"\\]|\\.)*"/)) return s.match(/^\s*:/, false) ? "propertyName" : "string";
    if (s.match(/^-?\d[\d.eE+-]*/)) return "number";
    if (s.match(/^(?:true|false)\b/)) return "bool";
    if (s.match(/^null\b/)) return "null";
    s.next();
    return "punctuation";
  },
});

function language(): Extension {
  if (props.language === "vue") return vue();
  if (props.language === "css") return css();
  if (props.language === "json") return json;
  return [];
}

function extras(): Extension {
  const out: Extension[] = [language()];
  if (props.completions.length) out.push(EditorState.languageData.of(() => [{ autocomplete: completeFromList(props.completions) }]));
  return out;
}

function diagnostics(state: EditorState): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const e of props.errors) {
    if (!e.line || e.line < 1 || e.line > state.doc.lines) continue;
    const line = state.doc.line(e.line);
    const from = Math.min(line.to, line.from + Math.max(0, (e.column ?? 1) - 1));
    out.push({ from, to: Math.max(from, line.to), severity: "error", message: e.message });
  }
  return out;
}

onMounted(() => {
  view.value = new EditorView({
    parent: host.value!,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ icons: false }),
        lintGutter(),
        syntaxHighlighting(highlight),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
        EditorView.lineWrapping,
        cmPlaceholder(props.placeholder),
        theme,
        editable.of([EditorState.readOnly.of(props.readonly), EditorView.editable.of(!props.readonly)]),
        extra.of(extras()),
        // Also what can only be read is scrolled with the keys.
        EditorView.contentAttributes.of((v) => ({ "aria-label": props.ariaLabel ?? "Code", tabindex: "0", ...(!v.state.readOnly && { "aria-description": "Tab indents. Press Escape, then Tab, to leave the field." }) })),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) emit("update:modelValue", u.state.doc.toString());
        }),
      ],
    }),
  });
  view.value.dispatch(setDiagnostics(view.value.state, diagnostics(view.value.state)));
});

onBeforeUnmount(() => view.value?.destroy());

// Outside changes (undo, starter examples, restore) replace only what differs,
// so the cursor and the lines in view stay. While someone is in here, it goes
// to the change.
watch(
  () => props.modelValue,
  (value) => {
    const vw = view.value;
    if (!vw) return;
    const now = vw.state.doc.toString();
    const v = value.replace(/\r\n?/g, "\n");
    if (v === now) return;
    let from = 0;
    while (from < now.length && now[from] === v[from]) from++;
    let to = now.length;
    let end = v.length;
    while (to > from && end > from && now[to - 1] === v[end - 1]) to--, end--;
    vw.dispatch({ changes: { from, to, insert: v.slice(from, end) }, ...(vw.hasFocus && { selection: { anchor: end }, scrollIntoView: true }) });
  },
);
watch(
  () => props.errors,
  () => view.value && view.value.dispatch(setDiagnostics(view.value.state, diagnostics(view.value.state))),
  { deep: true },
);
watch(
  () => [props.language, props.completions],
  () => view.value?.dispatch({ effects: extra.reconfigure(extras()) }),
);
watch(
  () => props.readonly,
  (r) => view.value?.dispatch({ effects: editable.reconfigure([EditorState.readOnly.of(r), EditorView.editable.of(!r)]) }),
);

defineExpose({
  focus: () => view.value?.focus(),
  insert(text: string) {
    const vw = view.value;
    if (!vw || props.readonly) return;
    vw.dispatch(vw.state.replaceSelection(text), { scrollIntoView: true });
    vw.focus();
  },
  /** Put the cursor on a line (1-based) and show it. */
  goTo(line: number, column = 1) {
    const vw = view.value;
    if (!vw || line < 1 || line > vw.state.doc.lines) return;
    const l = vw.state.doc.line(line);
    const pos = Math.min(l.to, l.from + column - 1);
    vw.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    vw.focus();
  },
});
</script>

<template>
  <div class="sk-code min-h-0 overflow-auto rounded-sm border border-edge bg-sunken focus-within:border-accent" :style="{ minHeight }">
    <div ref="host" class="h-full" />
    <pre v-if="!view" class="m-0 whitespace-pre-wrap px-4 py-2.5 font-mono text-[0.78125rem] leading-[1.65] text-ink-2">{{ modelValue }}</pre>
  </div>
</template>
