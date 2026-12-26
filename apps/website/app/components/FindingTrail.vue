<script setup lang="ts">
import { EXHIBIT } from "#site/demo/exhibit";
import { SUBMITTED_SHORT, findingFor, person } from "#site/demo/story";
import type { HomeText } from "#site/texts/home";

// What becomes of one finding, and who does what with it. The parts of the app are
// the app's own. The dot goes down the trail as you read, with the colour of the
// finding where you are, and so does the one in the logo.
const { t } = defineProps<{ t: HomeText["trail"] }>();
provide(EXHIBIT, true);

const finding = findingFor("ciso");
const waiting = findingFor("owner");
const STOPS = [
  { who: "agent", dot: "found" },
  { who: "pentester", dot: "found" },
  { who: "owner", dot: "fixing" },
  { who: "consultant", dot: "fixed" },
] as const;
const day = (iso: string | null) => formatDate(iso!, { day: "numeric", month: "long" });

const logo = useLogoDot();
const stops = useTemplateRef<HTMLElement[]>("stops");
const at = ref(0);
watch(at, (i) => (logo.value = STOPS[i]!.dot));
let seen: IntersectionObserver | undefined;
onMounted(() => {
  // The line across the screen that the dot is on.
  seen = new IntersectionObserver((entries) => {
    const now = entries.find((e) => e.isIntersecting);
    if (now) at.value = Number((now.target as HTMLElement).dataset.stop);
  }, { rootMargin: "-45% 0px -55% 0px" });
  for (const el of stops.value ?? []) seen.observe(el);
});
onBeforeUnmount(() => {
  seen?.disconnect();
  logo.value = "found";
});
</script>

<template>
  <ol class="relative">
    <span class="absolute bottom-0 left-[7px] top-3 w-0.5 rounded-full bg-line" aria-hidden="true" />
    <!-- Moves by itself: it stays at the same height while the page goes by. -->
    <span class="pointer-events-none absolute bottom-0 left-0 top-1.5 z-10" aria-hidden="true">
      <span class="sticky top-[45vh] block size-4 rounded-full ring-4 ring-bg transition-colors duration-500 motion-reduce:transition-none" :style="{ background: `var(--sk-mark-${STOPS[at]!.dot})` }" />
    </span>
    <li v-for="(s, i) in STOPS" :key="s.who" ref="stops" :data-stop="i" class="pb-14 pl-9 last:pb-2 sm:pl-12 lg:pb-20">
      <div class="flex items-center gap-3">
        <PersonAvatar :person="person(s.who)" :size="32" />
        <h3 class="site-h3">{{ t.stops[s.who].title }}</h3>
      </div>
      <p class="mt-3 max-w-[58ch] text-body text-ink-2">{{ t.stops[s.who].text }}</p>

      <!-- The app speaks English, whatever this page does. -->
      <div class="mt-5 max-w-[38rem]" lang="en">
        <div v-if="s.who === 'agent'" class="rounded-xl border border-line bg-sunken p-4 font-mono text-[0.8125rem] leading-relaxed sm:p-5">
          <p class="text-ink">submit_finding</p>
          <dl class="mt-2 grid grid-cols-[4.75rem_minmax(0,1fr)] gap-x-4 gap-y-1">
            <template v-for="(value, key) in SUBMITTED_SHORT" :key="key"><dt class="text-muted">{{ key }}</dt><dd class="text-ink-2 [overflow-wrap:anywhere]">{{ value }}</dd></template>
          </dl>
        </div>

        <div v-else-if="s.who === 'pentester'" class="rounded-xl border border-line bg-panel p-4 sm:p-5">
          <p class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted"><RefTag :value="finding.ref" />{{ finding.system?.name }}</p>
          <p class="mt-2 font-semibold leading-snug text-ink">{{ finding.title }}</p>
          <p class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm"><SeverityBadge :severity="finding.severity" /><CvssBadge v-if="finding.cvss" :cvss="finding.cvss" /></p>
          <p class="mt-3 border-t border-line pt-3 text-sm text-muted">Found by the API fuzzing agent, accepted by {{ person("pentester").name }}</p>
        </div>

        <dl v-else-if="s.who === 'owner'" class="grid gap-x-8 gap-y-3 rounded-xl border border-line bg-panel p-4 text-sm sm:grid-cols-3 sm:p-5">
          <div><dt class="text-muted">Due</dt><dd class="mt-0.5 font-medium text-ink">{{ day(waiting.dueAt) }}</dd></div>
          <div><dt class="text-muted">Being fixed by</dt><dd class="mt-0.5 font-medium text-ink">{{ waiting.fixers.map((p) => p.name).join(", ") }}</dd></div>
          <div><dt class="text-muted">Ticket</dt><dd class="mt-0.5 font-medium text-ink">{{ waiting.ticket }}</dd></div>
        </dl>

        <div v-else class="rounded-xl border border-line bg-panel p-4 sm:p-5">
          <FindingRetestList finding-id="f-1" :retests="finding.retests" :evidence="[]" :can-retest="false" />
        </div>
      </div>
    </li>
  </ol>
</template>
