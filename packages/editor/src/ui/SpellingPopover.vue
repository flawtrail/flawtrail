<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef } from "vue";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import type { SpellingKind } from "@flawtrail/core";
import { Icon, Popover } from "@flawtrail/ui";
import { correctSpelling, ignoreKey, spellingMarks, type SpellingMark } from "../extensions/spelling";

// What is wrong with a marked word, and what to do about it. A click leaves
// the caret in the text, so typing goes on; F7 moves the focus in here.

const props = defineProps<{ editor: Editor }>();
const emit = defineEmits<{ ignore: [key: string] }>();

const KIND: Record<SpellingKind, string> = { spelling: "Spelling", grammar: "Grammar", style: "Style" };

const open = ref(false);
const mark = shallowRef<SpellingMark | null>(null);
const fromKeyboard = ref(false);
const anchor = ref({ left: "0px", top: "0px", width: "0px", height: "0px" });
const list = ref<HTMLElement | null>(null);
const title = computed(() => (mark.value ? mark.value.issue.label || KIND[mark.value.issue.kind] : ""));
/** An unknown word: the explanation would only repeat the label, "Spelling mistake". */
const saysItAll = computed(() => mark.value?.issue.kind === "spelling" && !!mark.value.issue.label);

/** Lay the anchor over the marked words (their first line, when they wrap). */
function place(m: SpellingMark) {
  const { view } = props.editor;
  const box = view.dom.closest(".sk-ed")!.getBoundingClientRect();
  const a = view.coordsAtPos(m.from, 1);
  const b = view.coordsAtPos(m.to, -1);
  const width = b.top === a.top ? b.left - a.left : 0;
  anchor.value = { left: `${a.left - box.left}px`, top: `${a.top - box.top}px`, width: `${width}px`, height: `${a.bottom - a.top}px` };
}

async function show(m: SpellingMark, viaKeyboard: boolean) {
  open.value = false;
  mark.value = m;
  fromKeyboard.value = viaKeyboard;
  place(m);
  await nextTick();
  open.value = true;
}

function onTransaction({ editor, transaction }: { editor: Editor; transaction: Transaction }) {
  const m = mark.value;
  if (!open.value || !m) return;
  if (transaction.docChanged) {
    // Someone's edit may have moved the words, or changed them.
    const from = transaction.mapping.map(m.from);
    const same = spellingMarks(editor.state).filter((x) => x.issue === m.issue);
    const moved = same.sort((a, b) => Math.abs(a.from - from) - Math.abs(b.from - from))[0];
    if (!moved) open.value = false;
    else {
      mark.value = moved;
      place(moved);
    }
  } else if (transaction.selectionSet && !fromKeyboard.value) {
    const { empty, head } = editor.state.selection;
    if (!empty || head < m.from || head > m.to) open.value = false;
  }
}
props.editor.on("transaction", onTransaction);
onBeforeUnmount(() => props.editor.off("transaction", onTransaction));

function choose(replacement: string) {
  open.value = false;
  correctSpelling(props.editor, mark.value!, replacement);
}
function ignore() {
  open.value = false;
  emit("ignore", ignoreKey(mark.value!.issue, mark.value!.words));
  props.editor.view.focus();
}
function step(by: number) {
  const buttons = [...(list.value?.querySelectorAll("button") ?? [])];
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  buttons[(at + by + buttons.length) % buttons.length]?.focus();
}
function onOpenChange(isOpen: boolean) {
  open.value = isOpen;
  // Escape from in here goes back to the text.
  if (!isOpen && list.value?.contains(document.activeElement)) props.editor.view.focus();
}

defineExpose({ show });
</script>

<template>
  <Popover :open="open" :auto-focus="fromKeyboard" content-class="w-64 p-1" @update:open="onOpenChange">
    <template #anchor>
      <span class="pointer-events-none absolute" :style="anchor" aria-hidden="true" />
    </template>
    <template #content>
      <div v-if="mark" ref="list" role="group" :aria-label="`${title}: ${mark.words}`" @keydown.down.prevent="step(1)" @keydown.up.prevent="step(-1)">
        <p class="px-2 py-1.5 text-xs font-medium text-muted">{{ title }}</p>
        <p v-if="!saysItAll" class="-mt-1 px-2 pb-1.5 text-sm text-ink-2 [overflow-wrap:anywhere]">{{ mark.issue.message }}</p>
        <button v-for="r in mark.issue.replacements" :key="r" type="button" class="sk-item w-full text-left font-medium hover:bg-hover focus-visible:bg-hover" @click="choose(r)">
          <span class="min-w-0 truncate">{{ r }}</span>
        </button>
        <hr class="my-1 border-line" />
        <button type="button" class="sk-item w-full text-left hover:bg-hover focus-visible:bg-hover" @click="ignore">
          <Icon name="eye-off" :size="15" class="text-muted" />Ignore
        </button>
      </div>
    </template>
  </Popover>
</template>
