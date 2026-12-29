<script setup lang="ts">
import { ENTRIES, MINUTES, askLog, minutesOf, type Entry, type Zone } from "#site/demo/log";
import { readClock } from "@flawtrail/core";

// "Was that you?", as the app answers it: one day of an activity log, and a time that
// somebody at the customer gives. Whose clock it was makes the difference.
const t = useTexts("log");

const time = ref("08:47");
const zone = ref<Zone>("oslo");
// The sentence has a time and a clock to choose in it, wherever the language puts them, each with the words after it.
const [before, ...rest] = t("said").split(/\{\{(\w+)\}\}/);
const choices = rest.flatMap((name, i) => (i % 2 ? [] : [{ name, after: rest[i + 1] }]));

/** What is asked now, or was asked last as long as the time is being typed. */
const answer = ref(askLog(time.value, zone.value)!);
let asked = time.value;
watch([time, zone], () => {
  if (askLog(time.value, zone.value)) asked = time.value;
  answer.value = askLog(asked, zone.value)!;
});
/** "9.30" and "2:05 pm" are times as well. Anything else goes back to the last one, and the page says why. */
const wrong = ref(false);
function written() {
  const read = readClock(time.value);
  wrong.value = !read;
  time.value = read ?? asked;
}

// The day that is drawn, in minutes. What was before or after it stands at its edge.
const [FIRST, LAST] = [6 * 60, 18 * 60];
const at = (minute: number) => `${((Math.min(LAST, Math.max(FIRST, minute)) - FIRST) / (LAST - FIRST)) * 100}%`;
const width = (from: number, to: number) => `${((Math.min(LAST, to) - Math.max(FIRST, from)) / (LAST - FIRST)) * 100}%`;
const HOURS = [6, 8, 10, 12, 14, 16, 18];
const seen = computed(() => answer.value.minute >= FIRST && answer.value.minute <= LAST);
const found = (e: Entry) => answer.value.about.includes(e);
const ours = computed(() => answer.value.verdict === "yes");
const id = useId();
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-3 font-display text-[1.375rem] font-[680] leading-snug tracking-[-0.03em] text-ink sm:text-[1.625rem]">
      <span>{{ before }}</span>
      <span v-for="c in choices" :key="c.name" class="inline-flex items-center">
        <input v-if="c.name === 'time'" v-model="time" inputmode="numeric" maxlength="8" autocomplete="off" :aria-label="t('at')" :aria-describedby="`${id}-wrong`" @change="written" class="time rounded-lg border border-(--sk-edge) bg-panel px-3 py-1 tabular-nums text-ink focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-accent" />
        <fieldset v-else class="inline-flex rounded-lg border border-(--sk-edge) bg-panel p-1 text-[0.9375rem] font-semibold tracking-normal">
          <legend class="sr-only">{{ t("zone") }}</legend>
          <label v-for="z in ['oslo', 'utc'] as const" :key="z" class="site-choice relative cursor-pointer rounded-md px-3 py-1.5 text-ink-2 hover:text-ink has-checked:bg-accent has-checked:text-accent-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
            <input v-model="zone" type="radio" :name="id" :value="z" class="site-over" />{{ t(`zones.${z}`) }}
          </label>
        </fieldset><span aria-hidden="true">{{ c.after }}</span>
      </span>
    </div>
    <!-- In the room before the hours, so nothing moves. -->
    <p :id="`${id}-wrong`" role="status" class="absolute mt-1 text-sm text-danger">{{ wrong ? t("wrong", { time }) : "" }}</p>

    <figure class="mt-10 [--label:0rem] sm:[--label:14rem]">
      <div class="relative pt-9">
        <!-- The hours, and the moment they mean. -->
        <div class="absolute inset-y-0 left-(--label) right-0" aria-hidden="true">
          <span v-for="h in HOURS" :key="h" class="absolute inset-y-0 w-px bg-line forced-colors:bg-[GrayText]" :style="{ left: at(h * 60) }"><span :class="['absolute top-0 font-mono text-xs tabular-nums text-muted', h === 6 ? 'left-0' : h === 18 ? 'right-0' : '-translate-x-1/2']">{{ String(h).padStart(2, "0") }}</span></span>
          <span class="absolute bottom-0 top-9 bg-accent/10 transition-[left] duration-300 ease-out motion-reduce:transition-none" :style="{ left: at(answer.minute - MINUTES), width: width(answer.minute - MINUTES, answer.minute + MINUTES) }" />
          <span class="absolute bottom-0 top-5 z-10 w-0.5 -translate-x-1/2 bg-ink forced-colors:bg-[Highlight] transition-[left] duration-300 ease-out motion-reduce:transition-none" :style="{ left: at(answer.minute) }">
            <span :class="['absolute top-0 whitespace-nowrap rounded-md bg-ink px-2 py-0.5 font-mono text-[0.8125rem] font-medium tabular-nums text-bg', seen ? '-translate-x-1/2' : answer.minute < FIRST ? 'left-0' : 'right-0']">{{ answer.here }}</span>
          </span>
        </div>
        <ol class="divide-y divide-line border-y border-line" :aria-label="t('track')" lang="en">
          <li v-for="e in ENTRIES" :key="e.from" class="grid gap-x-6 py-3 sm:grid-cols-[calc(var(--label)-1.5rem)_minmax(0,1fr)] sm:items-center">
            <p class="relative z-20 text-sm leading-5 text-muted max-sm:w-fit max-sm:bg-bg max-sm:pr-2">
              <span :class="['font-semibold', found(e) ? 'text-ink' : 'text-ink-2']">{{ e.tool }}</span><br class="max-sm:hidden" />
              <span class="sm:hidden">, </span>{{ e.who }}<span class="sr-only">, {{ e.from }} to {{ e.to }}</span>
            </p>
            <div class="relative h-7 max-sm:mt-1.5 max-sm:h-4" aria-hidden="true">
              <span :class="['absolute inset-y-1 min-w-1.5 rounded-[3px] transition-colors duration-300 max-sm:inset-y-0', found(e) ? (ours ? 'bg-accent' : 'bg-attention') : 'bg-line-strong', found(e) ? 'forced-colors:bg-[Highlight]' : 'forced-colors:bg-[CanvasText]']" :style="{ left: at(minutesOf(e.from)), width: width(minutesOf(e.from), minutesOf(e.to)) }" />
            </div>
          </li>
        </ol>
      </div>
      <figcaption class="mt-2.5 text-sm text-muted">{{ t("track") }}</figcaption>
    </figure>

    <div class="mt-8 grid gap-x-12 gap-y-5 sm:min-h-[9.5rem] md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-live="polite">
      <div>
        <p class="site-h2 !text-[1.75rem]">{{ t(`answers.${answer.verdict}.title`) }}</p>
        <p class="mt-2 max-w-[44ch] text-body text-ink-2">{{ t(`answers.${answer.verdict}.text`) }}</p>
      </div>
      <div v-if="answer.about.length" class="grid content-start gap-3" lang="en">
        <div v-for="e in answer.about" :key="e.from" class="rounded-xl border border-line bg-panel px-5 py-4 text-sm">
          <p class="flex flex-wrap items-baseline justify-between gap-x-6"><span class="font-semibold text-ink">{{ e.who }}, {{ e.tool }}</span><span class="font-mono text-xs tabular-nums text-muted">{{ e.from }}–{{ e.to }}</span></p>
          <p class="mt-1.5 font-mono text-xs leading-5 text-ink-2 [overflow-wrap:anywhere]">{{ e.command }}</p>
          <p class="mt-2 text-ink-2">{{ e.outcome }}. <span class="text-muted">From {{ e.source.replace(/^O/, "o") }}</span></p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.time { width: 6.25rem; font: inherit; letter-spacing: inherit; text-align: center; }
</style>
