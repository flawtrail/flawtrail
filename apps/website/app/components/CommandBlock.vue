<script setup lang="ts">
import { Check, Copy } from "@lucide/vue";

const props = defineProps<{ code: string; /** What the button copies, for people who can't see the block. */ label: string }>();
/** A long command goes on, a little further in, on the next line. It breaks between words and after a slash, and never inside a name. */
const lines = computed(() => props.code.split("\n").map((l) => l.split(/(?<=\w\/)(?=\w)/)));
const copied = ref(false);
async function copy() {
  try {
    await navigator.clipboard.writeText(props.code);
  } catch {
    return; // Not allowed. The text can be selected.
  }
  copied.value = true;
  setTimeout(() => (copied.value = false), 2000);
}
</script>

<template>
  <div class="flex items-start rounded-xl border border-line bg-sunken">
    <pre class="min-w-0 flex-1 whitespace-pre-wrap py-3.5 pl-4 font-mono text-[0.8125rem] leading-6 text-ink [overflow-wrap:break-word]"><code><span v-for="(l, i) in lines" :key="i" class="block min-h-6 pl-[4ch] -indent-[4ch]"><template v-for="(part, n) in l" :key="n"><wbr v-if="n">{{ part }}</template></span></code></pre>
    <button type="button" class="sk-icon-button m-2 shrink-0" :aria-label="`Copy: ${label}`" @click="copy">
      <Check v-if="copied" :size="16" class="text-success" aria-hidden="true" /><Copy v-else :size="16" aria-hidden="true" />
    </button>
    <span role="status" class="sr-only">{{ copied ? "Copied" : "" }}</span>
  </div>
</template>
