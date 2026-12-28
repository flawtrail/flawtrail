<script setup lang="ts">
import { AI_ACTIONS, docPlainText, isWritten, type AiAction, type DocNode } from "@flawtrail/core";
import { DocumentBody, DocumentRoot, createRenderContext } from "@flawtrail/renderer";
import { Button, Icon, Menu, TextArea, toast, type MenuEntry } from "@flawtrail/ui";
import type { Editor } from "@tiptap/core";

// One part of a finding's write-up (description, impact, steps,
// recommendation). Live: an editor bound to the finding's room, carets and
// all. Otherwise (owners, read-only team members, or until the room has
// synced) the saved content, rendered the same way, so nothing jumps.
// The editor is big, so only who writes here gets it, after the page.
// The writing assistant lives here too: it proposes, the tester decides.

const props = defineProps<{
  field: { key: string; label: string; placeholder: string };
  doc: DocNode | null;
  provider?: CollabProvider | null;
  editable?: boolean;
  lang?: string;
  /** Set when the assistant may be used on this finding. */
  ai?: { findingId: string; sendsContext: boolean; notice: string } | null;
  /** Open threads anchored on this field. */
  threads?: number;
  emptyText?: string;
}>();
const emit = defineEmits<{ focus: [field: string]; showThreads: [field: string]; /** What it says now, first when somebody can write here. */ update: [doc: DocNode] }>();

const { me } = useMe();
const editorFor = async () => {
  const { FlawtrailEditor } = await import("~/live/editor");
  return FlawtrailEditor;
};
const LiveEditor = shallowRef<Awaited<ReturnType<typeof editorFor>> | null>(null);
watch(() => props.provider, async (p) => p && !LiveEditor.value && (LiveEditor.value = await loadPart(editorFor)), { immediate: true });
const live = computed(() => !!LiveEditor.value && !!props.provider?.synced.value);
const canType = computed(() => !!props.editable && live.value && props.provider!.canEdit.value);

const { data: ws } = useWorkspace();
const registry = useComponentRegistry();
const ctx = computed(() => createRenderContext({ components: registry.value, fieldDefs: (ws.value?.fields ?? []) as never, mode: "preview", meta: { language: props.lang }, assetUrl: lightAssetUrl, todoWords: ws.value?.todoWords }));
const isEmpty = computed(() => !isWritten(props.doc));

const editor = shallowRef<Editor | null>(null);
function onReady(e: Editor) {
  editor.value = e;
  e.on("focus", () => emit("focus", props.field.key));
}

// ── Writing assistant ───────────────────────────────────────────────
const DRAFT: Partial<Record<string, AiAction>> = { impact: "draft_impact", recommendation: "draft_recommendation" };
const draftAction = computed(() => DRAFT[props.field.key] ?? null);
const selectionActions = computed(() => (["improve", "shorten", "plain", "grammar", "translate"] as const).flatMap((k) => aiChoices(k, props.lang, me.value?.reportLanguages)));
const menuOpen = ref(false);

type Phase = "idle" | "ask" | "running" | "done" | "error";
const phase = ref<Phase>("idle");
const action = ref<AiAction | null>(null);
const instruction = ref("");
const output = ref("");
const error = ref("");
const range = ref<{ from: number; to: number; text: string } | null>(null);
let abort: AbortController | null = null;
const askBox = ref<{ focus: () => void } | null>(null);

const menu = computed<MenuEntry[]>(() => {
  const items: MenuEntry[] = [];
  if (draftAction.value) {
    const a = AI_ACTIONS[draftAction.value];
    items.push({ label: a.label, icon: a.icon, description: a.hint, onSelect: () => void run(draftAction.value!) });
    items.push({ separator: true });
  }
  items.push({ group: "With the selected text" });
  for (const c of selectionActions.value) items.push({ label: c.label, icon: c.icon, onSelect: () => void run(c.action, c.to) });
  items.push({ label: "Ask AI…", icon: "sparkles", shortcut: "Mod+J", onSelect: openAsk });
  return items;
});

function openAsk() {
  phase.value = "ask";
  void nextTick(() => askBox.value?.focus());
}

/** Mod+J or the toolbar's AI button while this field has the caret. */
function openAi() {
  if (!props.ai || !canType.value) return;
  menuOpen.value = false;
  openAsk();
}

/** For `translate`: the language to translate to. */
const to = ref<string>();
async function run(a: AiAction, into?: string) {
  const ed = editor.value;
  if (!ed || !props.ai) return;
  const { selectionMarkdown, surroundingText } = await import("~/live/editor");
  const scoped = AI_ACTIONS[a].scope === "finding";
  const sel = selectionMarkdown(ed);
  if (!scoped && !sel.text) {
    toast.info("Select the text you want help with first.");
    return;
  }
  abort?.abort();
  abort = new AbortController();
  action.value = a;
  to.value = into;
  range.value = scoped ? { from: 0, to: ed.state.doc.content.size, text: docPlainText(ed.getJSON() as DocNode).trim() } : sel;
  output.value = "";
  error.value = "";
  phase.value = "running";
  try {
    const res = await fetch("/api/ai/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: abort.signal,
      body: JSON.stringify({
        action: a,
        target: { kind: "finding", id: props.ai.findingId },
        text: scoped ? "" : sel.text,
        instruction: instruction.value,
        context: props.ai.sendsContext && !scoped ? surroundingText(ed, sel.from, sel.to) : "",
        language: props.lang,
        to: into,
      }),
    });
    if (!res.ok || !res.body) {
      const j = await res.json().catch(() => null);
      throw new Error(j?.statusMessage || j?.message || "The assistant couldn't answer.");
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const frame = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const type = /^event: (.+)$/m.exec(frame)?.[1];
        const data = /^data: (.+)$/m.exec(frame)?.[1];
        if (!type || !data) continue;
        const payload = JSON.parse(data) as { text?: string; message?: string };
        if (type === "delta") output.value += payload.text ?? "";
        else if (type === "done") {
          output.value = payload.text ?? output.value;
          phase.value = "done";
        } else if (type === "error") throw new Error(payload.message);
      }
    }
    if (phase.value === "running") phase.value = output.value ? "done" : "error";
    if (phase.value === "error" && !error.value) error.value = "The assistant returned nothing. Try again.";
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
    error.value = (e as Error).message;
    phase.value = "error";
  }
}

function stop() {
  abort?.abort();
  phase.value = output.value ? "done" : "idle";
}
function reset() {
  abort?.abort();
  phase.value = "idle";
  output.value = "";
  action.value = null;
  instruction.value = "";
}
const replacing = computed(() => !!range.value?.text);
async function accept(mode: "replace" | "below") {
  const { applyAiText, insertAiTextAfter } = await import("~/live/editor");
  const ed = editor.value;
  if (!ed || !range.value || !output.value) return;
  const scoped = action.value ? AI_ACTIONS[action.value].scope === "finding" : false;
  if (mode === "replace" && (range.value.text || scoped)) {
    const to = scoped ? ed.state.doc.content.size : range.value.to;
    applyAiText(ed, range.value.from, to, output.value);
  } else insertAiTextAfter(ed, scoped ? ed.state.doc.content.size : range.value.to, output.value);
  toast.success(mode === "replace" ? "Replaced. Ctrl+Z undoes it." : "Added. Ctrl+Z undoes it.");
  reset();
}
function ask() {
  if (instruction.value.trim()) void run("custom");
}
onBeforeUnmount(() => abort?.abort());

const root = ref<HTMLElement | null>(null);
/** Goes to one of the TODOs in here, counted from 0, or to where the text goes on. */
async function goToTodo(n: number) {
  if (!editor.value) return root.value?.scrollIntoView({ block: "center" });
  const { goToTodo } = await import("~/live/editor");
  if (!goToTodo(editor.value, n)) editor.value.commands.focus("end");
}

defineExpose({ editor, openAi, goToTodo });
</script>

<template>
  <section ref="root" class="sk-fnarr group/field" :aria-label="field.label">
    <div class="flex h-7 items-center gap-2">
      <h2 class="text-[0.8125rem] font-semibold text-ink">{{ field.label }}</h2>
      <button
        v-if="threads"
        type="button"
        class="inline-flex h-5 items-center gap-1 rounded px-1 text-xs text-muted hover:bg-hover hover:text-ink"
        :aria-label="`${plural(threads, 'open thread')} on ${field.label.toLowerCase()}`"
        @click="emit('showThreads', field.key)"
      >
        <Icon name="message-square" :size="13" />{{ threads }}
      </button>
      <span class="flex-1" />
      <Menu v-if="ai && canType" v-model:open="menuOpen" :items="menu" placement="bottom-end" width="w-64">
        <Button variant="ghost" size="xs" icon="sparkles" class="opacity-70 group-focus-within/field:opacity-100 group-hover/field:opacity-100" :aria-label="`Writing assistant for ${field.label.toLowerCase()}`">AI</Button>
      </Menu>
    </div>

    <component
      :is="LiveEditor"
      v-if="live && provider"
      :key="provider.room"
      :ydoc="provider.doc"
      :field="field.key"
      :awareness="provider.awareness"
      :user="{ name: provider.user.name, color: provider.user.color }"
      :editable="canType"
      :numbered="false"
      :lang="props.lang"
      :placeholder="field.placeholder"
      :label="field.label"
      :trailing-node="false"
      compact
      @ready="onReady"
      @update="emit('update', $event)"
    />
    <p v-else-if="isEmpty" class="py-1 text-sm text-faint">{{ editable ? field.placeholder : (emptyText ?? "Not written.") }}</p>
    <DocumentRoot v-else :ctx="ctx" class="sk-fnarr-static">
      <DocumentBody :doc="doc" :ctx="ctx" />
    </DocumentRoot>

    <!-- The assistant's proposal, under the field it is for. -->
    <div v-if="phase !== 'idle'" class="mt-2 rounded-md border border-line bg-sunken/60 px-3 py-2.5">
      <form v-if="phase === 'ask'" class="flex flex-col gap-2" @submit.prevent="ask">
        <TextArea ref="askBox" v-model="instruction" :rows="2" placeholder="What should the assistant do with the selected text?" @keydown.enter.exact.prevent="ask" @keydown.esc="reset" />
        <div class="flex items-center gap-2">
          <Button size="xs" variant="primary" icon="sparkles" type="submit" :disabled="!instruction.trim()">Ask</Button>
          <Button size="xs" variant="ghost" @click="reset">Cancel</Button>
          <span class="ml-auto text-xs text-faint">Nothing changes until you accept.</span>
        </div>
      </form>
      <FindingAiResult
        v-else
        :phase="phase"
        :label="action === 'custom' ? instruction : action ? aiLabel(action, to) : ''"
        :icon="action ? AI_ACTIONS[action].icon : 'sparkles'"
        :original="range?.text ?? ''"
        :output="output"
        :error="error"
        :replacing="replacing"
        :notice="ai?.notice ?? ''"
        @stop="stop"
        @accept="accept"
        @retry="action && run(action, to)"
        @discard="reset"
      />
    </div>
  </section>
</template>

<style>
/* The write-up in the app's own type and colours (the report applies the
   theme when it prints). The editor and the saved rendering share this. */
.sk-fnarr .sk-doc {
  --d-font-body: var(--font-sans) !important;
  --d-font-heading: var(--font-sans) !important;
  --d-font-mono: var(--font-mono) !important;
  --d-size: 0.875rem !important;
  --d-lh: 1.62 !important;
  --d-para: 8px !important;
  --d-text: var(--sk-ink) !important;
  --d-heading: var(--sk-ink) !important;
  --d-muted: var(--sk-muted) !important;
  --d-bg: transparent !important;
  --d-surface: var(--sk-sunken) !important;
  --d-border: var(--sk-line) !important;
  --d-link: var(--sk-accent) !important;
  --d-primary: var(--sk-accent) !important;
  --d-code-tag: var(--sk-code-tag) !important;
  --d-code-name: var(--sk-code-name) !important;
  --d-code-string: var(--sk-code-string) !important;
  --d-code-number: var(--sk-code-number) !important;
  --d-code-quiet: var(--sk-code-quiet) !important;
  --d-table-head-bg: var(--sk-sunken) !important;
  --d-table-head-ink: var(--sk-ink) !important;
  --d-table-border: var(--sk-line) !important;
  --d-table-stripe: var(--sk-hover) !important;
  --d-table-size: 0.8125rem !important;
  --d-h1-size: 1rem !important;
  --d-h2-size: 0.9375rem !important;
  --d-h3-size: 0.875rem !important;
  --d-h4-size: 0.875rem !important;
  --d-h1-color: var(--sk-ink) !important;
  --d-h2-color: var(--sk-ink) !important;
  --d-h3-color: var(--sk-ink) !important;
  --d-h4-color: var(--sk-ink) !important;
  --d-h1-before: 12px !important;
  --d-h2-before: 10px !important;
  --d-h3-before: 8px !important;
  --d-h1-after: 4px !important;
  --d-h2-after: 4px !important;
  --d-h3-after: 4px !important;
}
.sk-fnarr .sk-ed[data-compact] {
  width: 100%;
  min-height: 0;
  margin: 0;
  background: transparent;
}
.sk-fnarr .sk-ed[data-compact] .sk-ed-content {
  width: 100%;
  max-width: 100%;
  min-height: 1.75rem;
  padding: 2px 0 6px;
}
.sk-fnarr .sk-fnarr-static {
  padding: 2px 0 6px;
}
.sk-fnarr .sk-prose > :last-child {
  margin-bottom: 0;
}
/* The report may hyphenate and justify; a screen never should. */
.sk-fnarr .sk-doc .sk-prose {
  hyphens: manual;
  -webkit-hyphens: manual;
}
.sk-fnarr .sk-doc .sk-prose p,
.sk-fnarr .sk-doc .sk-prose li > p {
  text-align: start;
}
/* The same box as evidence further down the page. */
.sk-fnarr .sk-doc .sk-prose pre {
  padding: 8px 12px;
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-radius-sm);
  color: var(--sk-ink-2);
  font-size: 0.75rem;
}
</style>
