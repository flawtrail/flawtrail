<script setup lang="ts">
import { Bot, Check, ChevronDown, Copy, FileText, Plug } from "@lucide/vue";
import { buttonClass } from "@flawtrail/design/button";
import { onClickOutside } from "@vueuse/core";

/** Hands over the page to whoever reads along: a person's notes, or their agent. */
const props = defineProps<{ title: string }>();

const path = useRoute().path;
const box = useTemplateRef("box");
const more = useTemplateRef("more");
const open = ref(false);
const said = ref("");
const failed = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(timer));

function say(what: string, wrong = false) {
  said.value = what;
  failed.value = wrong;
  clearTimeout(timer);
  timer = setTimeout(() => (said.value = ""), 2200);
}
/** Safari only lets a page copy while it still hears the press, so it gets the text as a promise. */
async function copy(text: string | Promise<string>, what: string) {
  open.value = false;
  try {
    if (typeof text === "string") await navigator.clipboard.writeText(text);
    else await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
    say(what);
  } catch {
    say("Couldn't copy", true);
  }
}
const page = () => $fetch<string>(markdownOf(path), { responseType: "text" }).then((file) => pageToCopy(file, path));

const CHOICES = [
  { label: "Copy for your agent", says: "Tells it to read this page", icon: Bot, does: () => copy(askAgent(path, props.title), "Copied for your agent") },
  { label: "Copy the MCP address", says: "Lets it search all guides", icon: Plug, does: () => copy(DOCS_MCP, "Address copied") },
];

const CHOICE = "flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-hover";

function close(back = false) {
  open.value = false;
  if (back) more.value?.focus();
}
onClickOutside(box, () => close());
</script>

<template>
  <div ref="box" class="relative" @keydown.esc="open && close(true)" @focusout="(e) => e.relatedTarget && !box?.contains(e.relatedTarget as Node) && close()">
    <div class="flex">
      <button type="button" :class="[buttonClass(), 'rounded-r-none border-r-0']" @click="copy(page(), 'Copied')">
        <Check v-if="said && !failed" :size="15" class="text-success" aria-hidden="true" /><Copy v-else :size="15" aria-hidden="true" />
        {{ said || "Copy page" }}
      </button>
      <button ref="more" type="button" :class="[buttonClass({ square: true }), 'h-8 w-8 rounded-l-none']" aria-label="More ways to copy" :aria-expanded="open" aria-controls="copy-choices" @click="open = !open">
        <ChevronDown :size="15" :class="['transition-transform', open && 'rotate-180']" aria-hidden="true" />
      </button>
    </div>
    <span role="status" class="sr-only">{{ said }}</span>
    <ul v-show="open" id="copy-choices" class="sk-float absolute top-full z-20 mt-1.5 w-64 p-1 max-sm:left-0 sm:right-0">
      <li v-for="c in CHOICES" :key="c.label">
        <button type="button" :class="CHOICE" @click="c.does()">
          <component :is="c.icon" :size="16" class="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          <span><span class="block font-medium text-ink">{{ c.label }}</span><span class="block text-muted">{{ c.says }}</span></span>
        </button>
      </li>
      <li>
        <a :href="markdownOf(path)" :class="CHOICE" @click="close()">
          <FileText :size="16" class="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          <span><span class="block font-medium text-ink">Open as Markdown</span><span class="block text-muted">The page as plain text</span></span>
        </a>
      </li>
    </ul>
  </div>
</template>
