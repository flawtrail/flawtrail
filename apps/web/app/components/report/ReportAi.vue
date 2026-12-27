<script setup lang="ts">
import { AI_ACTIONS, diffWords, type AiAction } from "@flawtrail/core";
import { applyAiText, insertAiTextAfter, selectionMarkdown, surroundingText } from "@flawtrail/editor";
import { Button, EmptyState, Icon, Spinner, TextArea, toast } from "@flawtrail/ui";
import type { Editor } from "@tiptap/core";

// The writing assistant for the report. It proposes; the writer decides. A
// rewrite is shown as a word diff against the selected passage; the
// executive summary is drafted from the findings on the server (never from
// what the browser sends) and goes in at the cursor. Either is one step, so
// Ctrl+Z takes it back.

const props = defineProps<{
  /** The editor of the section being written (the one last focused). */
  editor: Editor | null;
  sectionTitle: string | null;
  engagementId: string;
  language: string;
  blockedReason: string | null;
  sendsContext: boolean;
  notice: string;
  /** Bumped by the workspace when someone presses Mod+J. */
  focusKey: number;
}>();

type Phase = "idle" | "running" | "done" | "error";
const phase = ref<Phase>("idle");
const action = ref<AiAction | null>(null);
const instruction = ref("");
const output = ref("");
const error = ref("");
const range = ref<{ from: number; to: number; text: string } | null>(null);
const target = shallowRef<Editor | null>(null);
const showDiff = ref(true);
let abort: AbortController | null = null;
const prompt = ref<{ focus: () => void } | null>(null);

const selectionText = ref("");
function readSelection() {
  selectionText.value = props.editor && !props.editor.isDestroyed ? selectionMarkdown(props.editor).text : "";
}
watch(
  () => props.editor,
  (e, _o, onCleanup) => {
    readSelection();
    if (!e) return;
    const h = () => phase.value !== "running" && readSelection();
    e.on("selectionUpdate", h);
    onCleanup(() => e.off("selectionUpdate", h));
  },
  { immediate: true },
);
watch(
  () => props.focusKey,
  () => {
    readSelection();
    void nextTick(() => prompt.value?.focus());
  },
);

const { me } = useMe();
const selectionActions = computed(() => (Object.keys(AI_ACTIONS) as AiAction[]).filter((k) => AI_ACTIONS[k].scope === "selection" && k !== "custom").flatMap((k) => aiChoices(k, props.language, me.value?.reportLanguages)));
/** For `translate`: the language to translate to. */
const to = ref<string>();

async function run(a: AiAction, into?: string) {
  const ed = props.editor;
  if (!ed || props.blockedReason) return;
  const reportScope = AI_ACTIONS[a].scope === "report";
  const sel = selectionMarkdown(ed);
  if (!reportScope && !sel.text) {
    toast.info("Select the text you want help with first.");
    return;
  }
  abort?.abort();
  abort = new AbortController();
  action.value = a;
  to.value = into;
  target.value = ed;
  range.value = reportScope ? { from: sel.to, to: sel.to, text: "" } : sel;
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
        target: { kind: "report", id: props.engagementId },
        text: reportScope ? "" : sel.text,
        instruction: instruction.value,
        context: props.sendsContext && !reportScope ? surroundingText(ed, sel.from, sel.to) : "",
        language: props.language,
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
  target.value = null;
}
function accept(mode: "replace" | "below") {
  const ed = target.value;
  if (!ed || ed.isDestroyed || !range.value || !output.value) return;
  const { from, to } = range.value;
  if (mode === "replace" && range.value.text) applyAiText(ed, from, to, output.value);
  else insertAiTextAfter(ed, to, output.value);
  toast.success(mode === "replace" ? "Replaced. Ctrl+Z undoes it." : "Inserted. Ctrl+Z undoes it.");
  reset();
}
function ask() {
  if (!instruction.value.trim()) return;
  void run("custom");
}

const parts = computed(() => (range.value?.text && output.value ? diffWords(range.value.text, output.value) : []));
onBeforeUnmount(() => abort?.abort());
</script>

<template>
  <div class="flex flex-col gap-4 px-4 py-4">
    <EmptyState v-if="blockedReason" compact icon="shield" title="The assistant is off for this engagement" :description="blockedReason" />

    <template v-else-if="phase === 'idle'">
      <div class="rounded-lg border border-line bg-sunken/60 p-3">
        <div class="flex items-center gap-2">
          <Icon name="list-collapse" :size="15" class="text-accent" />
          <span class="text-sm font-medium text-ink">Draft the executive summary</span>
        </div>
        <p class="mt-1 text-xs leading-relaxed text-muted">From the findings as they stand, including those still in QA. It goes in at the cursor<template v-if="sectionTitle"> in “{{ sectionTitle }}”</template>.</p>
        <Button size="sm" variant="secondary" icon="sparkles" class="mt-2.5" :disabled="!editor" @click="run('summarize')">Draft summary</Button>
        <p v-if="!editor" class="mt-1.5 text-xs text-faint">Click into the section where it belongs first.</p>
      </div>

      <div>
        <p class="mb-2 text-xs text-muted">
          <template v-if="selectionText">Working on {{ plural(selectionText.split(/\s+/).filter(Boolean).length, "selected word") }}<template v-if="sectionTitle"> in “{{ sectionTitle }}”</template>.</template>
          <template v-else>Select a passage in a section to rewrite it.</template>
        </p>
        <form class="flex flex-col gap-2" @submit.prevent="ask">
          <TextArea ref="prompt" v-model="instruction" :rows="2" placeholder="Tell the assistant what to do with the selection" @keydown.enter.exact.prevent="ask" />
          <Button v-if="instruction.trim()" size="sm" variant="primary" icon="sparkles" type="submit" :disabled="!selectionText">Ask</Button>
        </form>
      </div>
      <div class="flex flex-col">
        <button
          v-for="c in selectionActions"
          :key="c.label"
          type="button"
          class="group flex items-center gap-3 rounded-md px-2 py-[7px] text-left text-sm hover:bg-hover disabled:pointer-events-none disabled:opacity-45 sm:-mx-2"
          :disabled="!selectionText"
          @click="run(c.action, c.to)"
        >
          <Icon :name="c.icon" :size="15" class="shrink-0 text-muted group-hover:text-ink" />
          <span class="flex-1 text-ink-2 group-hover:text-ink">{{ c.label }}</span>
          <span class="hidden text-xs text-faint xl:inline">{{ c.hint }}</span>
        </button>
      </div>
      <p class="text-xs leading-relaxed text-faint">
        {{ notice || "Proposals appear here first. Nothing changes in the report until you accept." }}
        <template v-if="!sendsContext"> For rewrites, only the selected text is sent.</template>
      </p>
    </template>

    <template v-else>
      <div class="flex items-center gap-2">
        <Icon :name="action ? AI_ACTIONS[action].icon : 'sparkles'" :size="15" class="text-accent" />
        <span class="flex-1 text-sm font-medium text-ink">{{ action === "custom" ? instruction : action ? aiLabel(action, to) : "" }}</span>
        <Spinner v-if="phase === 'running'" :size="14" />
      </div>

      <div v-if="phase === 'error'" class="rounded-md border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm text-danger">{{ error }}</div>

      <div v-if="output" class="max-h-[52vh] overflow-y-auto rounded-md border border-line bg-panel px-3 py-2.5 text-sm leading-relaxed text-ink">
        <template v-if="showDiff && parts.length && phase === 'done'">
          <span v-for="(p, i) in parts" :key="i" :class="p.added ? 'sk-diff-add' : p.removed ? 'sk-diff-del' : ''" class="whitespace-pre-wrap">{{ p.value }}</span>
        </template>
        <span v-else class="whitespace-pre-wrap">{{ output }}</span>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <Button v-if="phase === 'running'" size="sm" variant="secondary" icon="square" @click="stop">Stop</Button>
        <template v-else-if="phase === 'done'">
          <Button v-if="range?.text" size="sm" variant="primary" icon="check" @click="accept('replace')">Replace selection</Button>
          <Button size="sm" :variant="range?.text ? 'secondary' : 'primary'" icon="arrow-down-to-line" @click="accept('below')">{{ range?.text ? "Insert below" : "Insert" }}</Button>
          <Button size="sm" variant="ghost" icon="refresh-cw" @click="action && run(action, to)">Try again</Button>
          <Button size="sm" variant="ghost" @click="reset">Discard</Button>
        </template>
        <Button v-else size="sm" variant="secondary" @click="reset">Back</Button>
        <label v-if="phase === 'done' && range?.text" class="ml-auto flex items-center gap-1.5 text-xs text-muted">
          <input v-model="showDiff" type="checkbox" class="accent-[var(--sk-accent)]" /> Show changes
        </label>
      </div>
    </template>
  </div>
</template>
