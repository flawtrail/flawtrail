<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// A short list on a finding: affected targets (one per line, monospace),
// references (links) or tags (chips). Paste several lines to add them all.

const props = withDefaults(
  defineProps<{
    values: string[];
    editable?: boolean;
    variant?: "lines" | "links" | "chips";
    placeholder?: string;
    addLabel?: string;
    empty?: string;
    validate?: (v: string) => string | null;
    max?: number;
  }>(),
  { variant: "lines", addLabel: "Add", max: 500 },
);
const emit = defineEmits<{ change: [values: string[]] }>();

const adding = ref(false);
const draft = ref("");
const error = ref("");
const input = ref<HTMLInputElement | null>(null);
const hint = useId();

function open() {
  adding.value = true;
  error.value = "";
  void nextTick(() => input.value?.focus());
}
function add(raw: string) {
  const parts = raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return false;
  for (const p of parts) {
    const msg = props.validate?.(p);
    if (msg) {
      error.value = msg;
      return false;
    }
  }
  const next = [...new Set([...props.values, ...parts])].slice(0, props.max);
  if (next.length !== props.values.length) emit("change", next);
  draft.value = "";
  error.value = "";
  return true;
}
function onEnter() {
  if (!draft.value.trim()) {
    adding.value = false;
    return;
  }
  add(draft.value);
}
function onPaste(e: ClipboardEvent) {
  const text = e.clipboardData?.getData("text") ?? "";
  if (!text.includes("\n")) return;
  e.preventDefault();
  add(text);
}
function onBlur() {
  if (draft.value.trim()) add(draft.value);
  if (!error.value) adding.value = false;
}
function remove(v: string) {
  emit(
    "change",
    props.values.filter((x) => x !== v),
  );
}
const short = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
</script>

<template>
  <div class="min-w-0">
    <div v-if="variant === 'chips'" class="flex min-h-(--fact-line) flex-wrap items-center gap-x-1.5 gap-y-1">
      <span v-for="v in values" :key="v" class="group/chip inline-flex h-6 items-center gap-1 rounded bg-hover px-1.5 text-xs text-ink-2">
        {{ v }}
        <button v-if="editable" type="button" class="-mr-0.5 grid size-4 place-items-center rounded text-faint hover:bg-active hover:text-ink" :aria-label="`Remove ${v}`" @click="remove(v)">
          <Icon name="x" :size="11" />
        </button>
      </span>
      <button v-if="editable && !adding" type="button" class="inline-flex h-(--fact-line) items-center gap-1 text-sm text-muted hover:text-ink" @click="open"><Icon name="plus" :size="13" />{{ addLabel }}</button>
      <span v-if="!values.length && !editable" class="text-sm text-faint">{{ empty ?? "None" }}</span>
    </div>

    <ul v-else class="flex flex-col">
      <li v-for="v in values" :key="v" class="sk-fact-line group/row">
        <a v-if="variant === 'links'" :href="v" target="_blank" rel="noopener noreferrer" class="min-w-0 flex-1 truncate text-sm sk-link" :title="v">{{ short(v) }}</a>
        <TechText v-else :text="v" class="min-w-0 flex-1 font-mono text-xs leading-[1.125rem] text-ink-2" />
        <button v-if="editable" type="button" class="grid h-(--fact-line) w-6 shrink-0 place-items-center rounded text-faint opacity-0 max-lg:w-9 max-lg:opacity-100 pointer-coarse:w-9 pointer-coarse:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover/row:opacity-100" :aria-label="`Remove ${v}`" @click="remove(v)">
          <Icon name="x" :size="12" />
        </button>
      </li>
      <li v-if="editable && !adding">
        <button type="button" class="inline-flex h-(--fact-line) items-center gap-1 text-sm text-muted hover:text-ink" @click="open"><Icon name="plus" :size="13" />{{ addLabel }}</button>
      </li>
      <li v-else-if="!values.length && !adding" class="sk-fact-line text-sm text-faint"><span>{{ empty ?? "None" }}</span></li>
    </ul>

    <div v-if="adding" class="mt-1">
      <input
        ref="input"
        v-model="draft"
        type="text"
        :aria-label="placeholder ?? addLabel"
        :aria-describedby="hint"
        :placeholder="placeholder"
        :class="['sk-input h-7 w-full text-xs', variant === 'lines' && 'font-mono']"
        :aria-invalid="!!error || undefined"
        @keydown.enter.prevent="onEnter"
        @keydown.esc.stop="(adding = false), (draft = ''), (error = '')"
        @paste="onPaste"
        @blur="onBlur"
      />
      <p v-if="error" :id="hint" class="mt-1 text-xs text-danger" role="alert">{{ error }}</p>
      <p v-else :id="hint" class="mt-1 text-2xs text-faint">Enter to add. Paste several lines to add them all.</p>
    </div>
  </div>
</template>
