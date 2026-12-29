<script setup lang="ts">
import { EVIDENCE_META } from "@flawtrail/core";
import { buttonClass } from "@flawtrail/design/button";
import { FileCode2, Image, RotateCcw, Sparkles } from "@lucide/vue";
import { DRAFTED } from "#site/demo/story";

// What the AI assistant does in the app: proof in, finding out. It writes once when it
// comes into sight, and again when somebody presses the button. That takes less than five
// seconds: what moves for longer needs a way to stop it. The words are on the page all
// along, so nothing moves and nothing is missing without a script.
const ICON = { http: FileCode2, image: Image };

/** How many steps of the draft can be seen: the facts first, then the text word by word. */
const FACTS = 4;
const starts = DRAFTED.parts.map(() => 0);
let words = FACTS;
const parts = DRAFTED.parts.map((p, i) => {
  starts[i] = ++words;
  return { ...p, text: p.text.map((t) => t.split(" ").map((word) => ({ word, at: ++words }))) };
});
const ALL = words + 1;
const seen = ref(ALL);
const writing = computed(() => seen.value < ALL);
const shown = (at: number) => (seen.value >= at ? "" : "opacity-0");

let next = 0;
function write() {
  cancelAnimationFrame(next);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return void (seen.value = ALL);
  seen.value = 0;
  let from = 0;
  const go = (now: number) => {
    from ||= now;
    const ms = now - from - 700; // It reads the proof first.
    // The facts come one by one, the words faster than anybody types.
    seen.value = ms < 0 ? 0 : Math.min(ALL, ms < FACTS * 260 ? Math.floor(ms / 260) + 1 : FACTS + Math.floor((ms - FACTS * 260) / 25));
    if (seen.value < ALL) next = requestAnimationFrame(go);
  };
  next = requestAnimationFrame(go);
}

const draft = useTemplateRef("draft");
let look: IntersectionObserver | undefined;
onMounted(() => {
  look = new IntersectionObserver((e) => {
    if (!e.some((x) => x.isIntersecting)) return;
    look?.disconnect();
    write();
  }, { threshold: 0.35 });
  look.observe(draft.value!);
});
onBeforeUnmount(() => {
  look?.disconnect();
  cancelAnimationFrame(next);
});
</script>

<template>
  <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-7">
    <div class="rounded-xl border border-line bg-panel p-4 sm:p-5 lg:sticky lg:top-23">
      <p class="text-sm font-medium text-ink">What did you find?</p>
      <p class="mt-1.5 rounded-md border border-line-strong px-3 py-2 text-sm leading-relaxed text-ink">{{ DRAFTED.said }}</p>
      <p class="mt-4 text-sm font-medium text-ink">Proof</p>
      <ul class="mt-1.5 divide-y divide-line rounded-md border border-line-strong">
        <li v-for="p in DRAFTED.proof" :key="p.label" class="flex items-center gap-2.5 px-3 py-2.5">
          <component :is="ICON[p.kind]" :size="15" class="shrink-0 text-muted" role="img" :aria-label="EVIDENCE_META[p.kind].label" />
          <span :class="['min-w-0 text-ink [overflow-wrap:anywhere]', p.kind === 'http' ? 'font-mono text-xs' : 'text-sm']">{{ p.label }}</span>
        </li>
      </ul>
      <button type="button" :class="[buttonClass({ variant: 'primary', size: 'md' }), 'mt-4 w-full']" :aria-disabled="writing" @click="writing || write()">
        <component :is="writing ? Sparkles : RotateCcw" :size="15" aria-hidden="true" />{{ writing ? "Writing" : "Write it again" }}
      </button>
    </div>

    <div ref="draft" class="rounded-xl border border-line bg-panel p-5 shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] sm:p-7 dark:shadow-none">
      <p :class="['font-display text-xl font-bold leading-snug tracking-[-0.03em] text-ink transition-opacity duration-300', shown(1)]">{{ DRAFTED.title }}</p>
      <div :class="['mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm transition-opacity duration-300', shown(2)]"><SeverityBadge :severity="DRAFTED.severity" /><CvssBadge :cvss="DRAFTED.cvss" /></div>
      <dl class="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt :class="['text-muted transition-opacity duration-300', shown(3)]">Weakness</dt><dd :class="['text-ink transition-opacity duration-300', shown(3)]">{{ DRAFTED.weakness }}</dd>
        <dt :class="['text-muted transition-opacity duration-300', shown(4)]">Affected</dt><dd :class="['font-mono text-xs leading-5 text-ink transition-opacity duration-300 [overflow-wrap:anywhere]', shown(4)]"><template v-for="(part, i) in DRAFTED.affected.split('/')" :key="i"><template v-if="i">/<wbr></template>{{ part }}</template></dd>
      </dl>
      <section v-for="(p, i) in parts" :key="p.title" class="mt-5">
        <h3 :class="['text-sm font-semibold text-ink', shown(starts[i]!)]">{{ p.title }}</h3>
        <component :is="p.list ? 'ul' : 'div'" :class="['mt-1 text-[0.9375rem] leading-relaxed text-ink-2', p.list && 'list-disc pl-5']">
          <component :is="p.list ? 'li' : 'p'" v-for="(t, n) in p.text" :key="n" :class="p.list && (seen >= t[0]!.at ? 'marker:text-muted' : 'marker:text-transparent')"><span v-for="w in t" :key="w.at" :class="shown(w.at)">{{ `${w.word} ` }}</span></component>
        </component>
      </section>
      <p :class="['mt-6 rounded-md border border-line bg-sunken px-4 py-3 text-sm text-ink-2 transition-opacity duration-300', shown(ALL)]"><strong class="font-semibold text-ink">Check this:</strong> {{ DRAFTED.check }}</p>
    </div>
  </div>
</template>
