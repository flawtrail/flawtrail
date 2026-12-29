<script setup lang="ts">
import { stripHttp } from "@flawtrail/core";
import { Button, Icon, TextButton } from "@flawtrail/ui";

// The text of a request, a response, tool output or a note. Whoever may change it types
// straight into it: a text field without a colour of its own lies on top of the
// coloured text, letter over letter. An HTTP message can lose its cookies and the
// headers nobody needs, here in the browser.

const props = defineProps<{
  /** What it is. Shown above it, unless `quiet`. */
  label: string;
  quiet?: boolean;
  http?: boolean;
  /** Plain text for people: no code, and its lines wrap. */
  prose?: boolean;
  editable?: boolean;
  placeholder?: string;
  /** Lines to begin with. */
  rows?: number;
  /** Long text shows its first lines until somebody wants the rest. */
  fold?: boolean;
}>();
const text = defineModel<string>({ required: true });
/** They are done with it: the focus left, or a button changed it. */
const emit = defineEmits<{ done: []; undo: [] }>();

const LIMIT = 14;
const field = ref<HTMLTextAreaElement | null>(null);
const open = ref(false);
/** Somebody has written in it. */
const used = ref(false);
const lines = computed(() => text.value.split("\n").length);
const folded = computed(() => !!props.fold && !open.value && lines.value > LIMIT);
/** The last line needs something in it to have a height. */
const shown = computed(() => (!text.value || text.value.endsWith("\n") ? `${text.value} ` : text.value));

const { on: always } = useStripHttp();
const stripped = computed(() => (props.http && props.editable ? stripHttp(text.value) : null));
/** What was left out last, to put it back. */
const left = ref<{ before: string; after: string; removed: string[] } | null>(null);
const said = computed(() => {
  if (!left.value || left.value.after !== text.value) return "";
  const names = left.value.removed;
  return `Removed ${names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ").replace(/, ([^,]*)$/, " and $1")}.`;
});
function strip() {
  const now = stripHttp(text.value);
  if (!now.removed.length) return;
  // Cookies are what they want to know about first.
  left.value = { before: text.value, after: now.text, removed: now.removed.toSorted((a, b) => Number(/cookie/i.test(b)) - Number(/cookie/i.test(a))) };
  text.value = now.text;
}
function putBack() {
  if (left.value?.after !== text.value) return;
  text.value = left.value.before;
  left.value = null;
}
/** Only a message that was pasted whole: a line pasted into one is there for a reason. */
let whole = false;
function onPaste() {
  const el = field.value!;
  whole = !text.value.trim() || (el.selectionStart === 0 && el.selectionEnd === text.value.length);
}
function onInput(e: Event) {
  if (props.http && whole && always.value && (e as InputEvent).inputType === "insertFromPaste") strip();
  whole = false;
}
/** A button in here is no reason to save yet: it says itself when it is done. */
function onFocusOut(e: FocusEvent) {
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) emit("done");
}
const copy = () => copyText(text.value);
defineExpose({ strip, putBack });
</script>

<template>
  <div :class="['group/code relative min-w-0 overflow-hidden rounded-md border border-line bg-sunken', editable && 'transition-colors hover:border-line-strong focus-within:border-accent']" @focusout="editable && onFocusOut($event)">
    <div v-if="!quiet" class="flex h-7 items-center gap-1 border-b border-line pl-3 pr-1 text-xs text-muted pointer-coarse:h-10">
      <span class="mr-auto">{{ label }}</span>
      <slot name="state" />
      <Button v-if="stripped?.removed.length" variant="ghost" size="xs" icon="eraser" :title="`Removes ${stripped.removed.join(', ')}`" @click="strip(), emit('done')">Remove cookies and extra headers</Button>
      <Button v-if="text" variant="ghost" size="xs" square icon="copy" :aria-label="`Copy the ${label.toLowerCase()}`" @click="copy" />
    </div>
    <Button v-else-if="text" variant="ghost" size="xs" square icon="copy" :aria-label="`Copy the ${label.toLowerCase()}`" class="absolute right-1 top-1 z-10 bg-sunken opacity-0 group-hover/code:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" @click="copy" />

    <div :class="['proof-text sk-scroll', prose && 'proof-prose', used && 'proof-used', folded ? 'max-h-[276px] overflow-y-hidden' : '', quiet && 'pointer-coarse:pt-6']" :role="editable ? undefined : 'group'" :aria-label="editable ? undefined : label" :tabindex="editable ? undefined : 0" :style="rows ? { minHeight: `calc(${rows * 1.55}em + 1rem)` } : undefined">
      <pre :aria-hidden="editable || undefined"><HttpMessage v-if="http" :text="shown" /><code v-else>{{ shown }}</code></pre>
      <textarea
        v-if="editable"
        ref="field"
        v-model="text"
        rows="1"
        cols="1"
        maxlength="65536"
        :aria-label="label"
        :placeholder="placeholder"
        :spellcheck="!!prose"
        :autocapitalize="prose ? 'sentences' : 'off'"
        autocomplete="off"
        @focus="open = used = true"
        @paste="onPaste"
        @input="onInput"
        @keydown.esc="emit('undo')"
      />
    </div>
    <button v-if="fold && lines > LIMIT" type="button" class="flex h-7 w-full items-center justify-center gap-1 border-t border-line text-xs text-muted hover:bg-hover hover:text-ink pointer-coarse:h-10" @mousedown.prevent @click="open = !open">
      <Icon :name="open ? 'chevron-up' : 'chevron-down'" :size="13" />
      {{ open ? "Show less" : `Show all ${lines} lines` }}
    </button>
    <p v-if="said" role="status" class="flex items-center gap-2 border-t border-line px-3 py-1.5 text-xs text-muted">
      <span class="min-w-0 flex-1" :title="left!.removed.join(', ')">{{ said }}</span>
      <TextButton @click="putBack(), emit('done')">Undo</TextButton>
    </p>
  </div>
</template>

<style scoped>
.proof-text {
  display: grid;
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: 0.75rem;
  line-height: 1.55;
}
/* Both take exactly the same place, or the caret stands beside the letter. */
.proof-text > * {
  grid-area: 1 / 1;
  margin: 0;
  padding: 0.5rem 0.75rem;
  border: 0;
  font: inherit;
  letter-spacing: inherit;
  tab-size: 8;
  white-space: pre;
}
.proof-text > pre {
  color: var(--sk-ink-2);
}
.proof-text > textarea {
  z-index: 1;
  width: 100%;
  height: 100%;
  resize: none;
  overflow: hidden;
  outline: none;
  background: transparent;
  color: transparent;
  caret-color: var(--sk-ink);
}
.proof-text > textarea::placeholder {
  color: var(--sk-faint);
}
.proof-text > textarea::selection {
  background: color-mix(in srgb, var(--sk-accent) 26%, transparent);
  color: transparent;
}
.proof-prose {
  font-family: inherit;
  font-size: 0.875rem;
  line-height: 1.6;
}
.proof-prose > * {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.proof-prose code {
  font: inherit;
}
@media (width < 40rem) {
  .proof-text > * {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}
/* Phones zoom in on a field with smaller letters. They stay large, or the button below moves away under the finger. */
@media (pointer: coarse) {
  .proof-text:focus-within,
  .proof-used {
    font-size: 16px;
  }
}
</style>
