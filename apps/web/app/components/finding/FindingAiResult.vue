<script setup lang="ts">
import { diffWords } from "@flawtrail/core";
import { Button, Checkbox, Icon, Spinner } from "@flawtrail/ui";

// A proposal from the writing assistant: streamed in, then shown as a word
// diff against the passage it would replace. Accepting is one undoable step.

const props = defineProps<{
  phase: "running" | "done" | "error" | "idle" | "ask";
  label: string;
  icon: string;
  original: string;
  output: string;
  error: string;
  /** The proposal replaces text (a selection, or the field's current text). */
  replacing: boolean;
  notice: string;
}>();
const emit = defineEmits<{ stop: []; accept: [mode: "replace" | "below"]; retry: []; discard: [] }>();

const showDiff = ref(true);
const parts = computed(() => (props.original && props.output && props.phase === "done" ? diffWords(props.original, props.output) : []));
</script>

<template>
  <div class="relative flex flex-col gap-2.5">
    <p role="status" class="sr-only">{{ phase === "running" ? "Writing" : phase === "done" ? "The suggestion is ready" : "" }}</p>
    <div class="flex items-center gap-2">
      <Icon :name="icon" :size="14" class="text-accent" />
      <span class="min-w-0 flex-1 truncate text-sm font-medium text-ink">{{ label }}</span>
      <Spinner v-if="phase === 'running'" :size="13" />
    </div>

    <p v-if="phase === 'error'" role="alert" class="text-sm text-danger">{{ error }}</p>

    <div v-if="output" class="sk-scroll max-h-[40vh] overflow-y-auto rounded-md border border-line bg-panel px-3 py-2 text-sm leading-relaxed text-ink">
      <template v-if="showDiff && parts.length">
        <component :is="p.added ? 'ins' : p.removed ? 'del' : 'span'" v-for="(p, i) in parts" :key="i" :class="p.added ? 'sk-diff-add' : p.removed ? 'sk-diff-del' : ''" class="whitespace-pre-wrap">{{ p.value }}</component>
      </template>
      <span v-else class="whitespace-pre-wrap">{{ output }}</span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Button v-if="phase === 'running'" size="xs" variant="secondary" icon="square" @click="emit('stop')">Stop</Button>
      <template v-else-if="phase === 'done'">
        <Button v-if="replacing" size="xs" variant="primary" icon="check" @click="emit('accept', 'replace')">Replace</Button>
        <Button size="xs" :variant="replacing ? 'secondary' : 'primary'" icon="arrow-down-to-line" @click="emit('accept', 'below')">{{ replacing ? "Add below" : "Insert" }}</Button>
        <Button size="xs" variant="ghost" icon="refresh-cw" @click="emit('retry')">Try again</Button>
        <Button size="xs" variant="ghost" @click="emit('discard')">Discard</Button>
      </template>
      <Button v-else size="xs" variant="secondary" @click="emit('discard')">Close</Button>
      <Checkbox v-if="phase === 'done' && parts.length" v-model="showDiff" label="Show changes" class="ml-auto" />
    </div>
    <p v-if="notice && phase !== 'running'" class="text-xs text-faint">{{ notice }}</p>
  </div>
</template>
