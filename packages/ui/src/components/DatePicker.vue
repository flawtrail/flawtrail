<script lang="ts">
// Report tables can have many date cells. Share the formatters across them.
function formats(locale: string) {
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
  const [month, weekday] = [format({ month: "short" }), format({ weekday: "short" })];
  return {
    full: format({ day: "numeric", month: "long", year: "numeric" }),
    short: format({ day: "numeric", month: "short", year: "numeric" }),
    span: format({ day: "numeric", month: "short" }),
    month: format({ month: "long", year: "numeric" }),
    months: Array.from({ length: 12 }, (_, i) => month.format(Date.UTC(2024, i))),
    // From Monday on, which 1 January 2024 was.
    weekdays: Array.from({ length: 7 }, (_, i) => weekday.format(Date.UTC(2024, 0, i + 1)).slice(0, 2)),
  };
}
const made = new Map<string, ReturnType<typeof formats>>();
function formatsOf(locale: string) {
  if (!made.has(locale)) made.set(locale, formats(locale));
  return made.get(locale)!;
}
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Popover } from "@ark-ui/vue/popover";
import { $t, locale } from "@flawtrail/i18n/say";
import { addDays, addMonths, date, monthDays, quickRanges, validDay } from "../calendar";
import { aboutField, uid } from "../utils";
import Button from "./Button.vue";
import Field from "./Field.vue";
import Icon from "./Icon.vue";

const props = defineProps<{
  range?: boolean;
  presets?: boolean;
  min?: string;
  max?: string;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  help?: string;
  error?: string | null;
  /** Without a box around it, in a list of facts. */
  variant?: "input" | "quiet";
  /** Days that don't suit, such as when somebody is busy: red, with the reason below. They can still be chosen. */
  taken?: { start: string; end: string; note: string }[];
}>();
const { full, short, span, month, months: names, weekdays } = formatsOf(locale());
const model = defineModel<string | null>({ default: "" });
const end = defineModel<string | null>("end", { default: "" });
const id = uid("calendar");
const open = ref(false);
const today = ref("");
const cursor = ref("");
const startDay = ref("");
const endDay = ref("");
const hover = ref("");
const months = ref(false);
const grid = ref<HTMLElement>();
const fmt = (s: string | null) => s && validDay(s) ? short.format(date(s)) : "";
const title = computed(() => {
  const a = fmt(model.value);
  const b = props.range && fmt(end.value);
  if (a && b) return a === b ? a : a + " – " + b;
  if (b) return $t("ui.calendar.until", { date: b });
  return a && props.range ? $t("ui.calendar.from", { date: a }) : a;
});
const shown = computed(() => title.value || props.placeholder || $t(props.range ? "ui.calendar.selectRange" : "ui.calendar.selectDate"));
const selectable = (s: string) => validDay(s) && (!props.min || s >= props.min) && (!props.max || s <= props.max);
const clamp = (s: string) => props.min && s < props.min ? props.min : props.max && s > props.max ? props.max : s;
const days = computed(() => cursor.value ? monthDays(cursor.value) : []);
// What to list below the days, and the reasons per day.
const TAKEN_LISTED = 4;
const takenShown = computed(() => (props.taken ?? []).filter((t) => validDay(t.start) && validDay(t.end) && days.value.some((s) => s >= t.start && s <= t.end)));
const reasons = computed(() => new Map(days.value.map((s) => [s, takenShown.value.filter((t) => s >= t.start && s <= t.end).map((t) => t.note).join(", ")])));
const isTaken = (s: string) => !!reasons.value.get(s);
const isBetween = (s: string) => interval.value[0] !== interval.value[1] && s >= interval.value[0] && s <= interval.value[1];
const presetsList = computed(() => props.presets && props.range && today.value ? quickRanges(today.value) : []);
const pendingEnd = computed(() => props.range && selectable(startDay.value) && !endDay.value);
const interval = computed<[string, string]>(() => {
  const a = startDay.value;
  const b = pendingEnd.value ? hover.value : endDay.value;
  if (!selectable(a) || !selectable(b)) return [a || b, a || b];
  return a < b ? [a, b] : [b, a];
});
const invalid = computed(() => {
  if ([startDay.value, endDay.value].some((s) => s && !validDay(s))) return $t("ui.calendar.wrongFormat");
  if ([startDay.value, endDay.value].some((s) => s && !selectable(s))) return $t("ui.calendar.notAvailable");
  if (startDay.value && endDay.value && startDay.value > endDay.value) return $t("ui.calendar.backwards");
  return "";
});
watch(open, (value) => {
  if (!value) return;
  today.value = new Date().toLocaleDateString("en-CA");
  startDay.value = model.value || "";
  endDay.value = props.range ? end.value || "" : "";
  cursor.value = [startDay.value, endDay.value].find(selectable) || clamp(today.value);
  hover.value = "";
  months.value = false;
});
function commit(a: string, b = "") {
  model.value = a;
  if (props.range) end.value = b;
  open.value = false;
}
function pick(s: string) {
  if (!props.range) return commit(s);
  cursor.value = s;
  hover.value = "";
  if (pendingEnd.value) {
    [startDay.value, endDay.value] = [startDay.value, s].sort() as [string, string];
  } else {
    startDay.value = s;
    endDay.value = "";
  }
}
function navigate(delta: number) {
  return clamp(addMonths(cursor.value, delta * (months.value ? 12 : 1)));
}
const monthChoices = computed(() => names.map((name, i) => {
  const key = clamp(addMonths(cursor.value, i - date(cursor.value).getUTCMonth()));
  return { name, key, disabled: date(key).getUTCMonth() !== i };
}));
async function keyboard(e: KeyboardEvent) {
  const s = cursor.value;
  const weekday = (date(s).getUTCDay() + 6) % 7;
  const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
  if (e.key in steps) cursor.value = clamp(addDays(s, steps[e.key]!));
  else if (e.key === "PageDown" || e.key === "PageUp") cursor.value = navigate((e.key === "PageDown" ? 1 : -1) * (e.shiftKey ? 12 : 1));
  else return;
  e.preventDefault();
  if (!selectable(cursor.value)) cursor.value = s;
  hover.value = cursor.value;
  await nextTick();
  grid.value?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
}
function typed(s: string) {
  if (selectable(s)) cursor.value = s;
  hover.value = "";
}
</script>

<template>
  <Field :for="id" :label="label" :help="help" :error="error" class="min-w-0">
    <Popover.Root v-model:open="open" :ids="{ trigger: id }" :positioning="{ placement: 'bottom-start', gutter: 6, overflowPadding: 10, slide: true, overlap: true }" lazy-mount unmount-on-exit>
      <Popover.Trigger
        type="button" :disabled="disabled" :aria-label="label || ariaLabel ? (label || ariaLabel) + ', ' + shown : undefined"
        :aria-invalid="error ? 'true' : undefined" :aria-describedby="aboutField(id, error || help)" :title="title || undefined"
        :class="['flex w-full items-center gap-2 text-left disabled:opacity-55', variant === 'quiet' ? 'h-7 rounded-md px-2 text-sm hover:bg-hover' : 'sk-input']"
      >
        <Icon v-if="variant !== 'quiet'" name="calendar-days" :size="15" class="shrink-0 text-muted" />
        <span class="min-w-0 flex-1 truncate" :class="!title && 'text-muted'">{{ shown }}</span>
        <Icon :name="variant === 'quiet' ? 'calendar-days' : 'chevron-down'" :size="14" class="shrink-0 text-muted" />
      </Popover.Trigger>
      <Teleport to="body">
        <Popover.Positioner class="sk-calendar-position">
          <Popover.Content v-if="cursor" class="sk-float sk-pop z-[80] max-h-[calc(100dvh-1.5rem)] max-w-[calc(100vw-1.5rem)] overflow-y-auto text-sm outline-none max-sm:shadow-[0_0_0_100vmax_rgb(10_10_24/0.36),0_12px_36px_rgb(0_0_0/0.15)]" :aria-label="label || ariaLabel || $t('ui.calendar.calendar')">
            <div class="flex flex-col sm:flex-row">
              <div v-if="presetsList.length" class="grid grid-cols-3 gap-1 border-b border-line p-2 sm:flex sm:w-36 sm:flex-col sm:border-r sm:border-b-0 sm:pt-3">
                <button
                  v-for="p in presetsList" :key="p.label" type="button" :disabled="!selectable(p.start) || !selectable(p.end)"
                  :aria-pressed="startDay === p.start && endDay === p.end"
                  :class="['rounded-md px-1 py-2 text-xs font-medium sm:px-3 sm:text-left sm:text-sm', startDay === p.start && endDay === p.end ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:bg-hover']"
                  @click="startDay = p.start; endDay = cursor = p.end; months = false; hover = ''"
                >{{ p.label }}</button>
              </div>
              <div class="w-[min(20rem,calc(100vw-1.5rem))] px-3 pt-3 pb-2">
                <div class="mb-2 flex items-center justify-between">
                  <button v-for="step in [-1, 1]" :key="step" type="button"
                    :aria-label="$t(months ? (step < 0 ? 'ui.calendar.previousYear' : 'ui.calendar.nextYear') : step < 0 ? 'ui.calendar.previousMonth' : 'ui.calendar.nextMonth')"
                    :disabled="navigate(step).slice(0, months ? 4 : 7) === cursor.slice(0, months ? 4 : 7)"
                    :class="['grid size-9 place-items-center rounded-md hover:bg-hover disabled:opacity-30', step === 1 && 'order-last']"
                    @click="cursor = navigate(step)"
                  ><Icon :name="step < 0 ? 'chevron-left' : 'chevron-right'" :size="16" /></button>
                  <button type="button" class="flex items-center gap-2 rounded-md px-3 py-2 font-semibold hover:bg-hover" aria-live="polite" @click="months = !months">
                    {{ months ? cursor.slice(0,4) : month.format(date(cursor)) }}<Icon :name="months ? 'chevron-up' : 'chevron-down'" :size="14" />
                  </button>
                </div>
                <div v-if="months" class="grid h-64 grid-cols-3 gap-2">
                  <button v-for="{ name, key, disabled: unavailable } in monthChoices" :key="name" type="button"
                    :disabled="unavailable" :aria-pressed="key === cursor && !unavailable"
                    :class="['rounded-lg disabled:opacity-30', key === cursor && !unavailable ? 'bg-accent-soft font-semibold text-accent' : 'hover:bg-hover']"
                    @click="cursor = key; months = false"
                  >{{ name }}</button>
                </div>
                <div v-else ref="grid" role="group" :aria-label="month.format(date(cursor))" class="grid grid-cols-7 gap-y-0.5 text-center tabular-nums" @mouseleave="hover = ''" @keydown="keyboard">
                  <span v-for="name in weekdays" :key="name" aria-hidden="true" class="pb-1 text-xs text-muted">{{ name }}</span>
                  <div v-for="s in days" :key="s" :class="[
                    isTaken(s) ? (isBetween(s) ? 'bg-danger/25' : 'bg-danger-soft') : isBetween(s) && 'bg-accent-soft',
                    s === interval[0] && 'rounded-l-lg', s === interval[1] && 'rounded-r-lg',
                  ]">
                    <button type="button" :disabled="!selectable(s)" :aria-label="validDay(s) ? [full.format(date(s)), reasons.get(s)].filter(Boolean).join(', ') : undefined" :title="reasons.get(s) || undefined"
                      :aria-current="s === today ? 'date' : undefined" :aria-pressed="s === startDay || s === endDay"
                      :tabindex="s === cursor ? 0 : -1" :class="[
                        'relative h-9 w-full rounded-lg disabled:opacity-30',
                        s === startDay || s === endDay ? ['font-semibold', isTaken(s) ? 'bg-danger text-white dark:text-[#0e1316]' : 'bg-accent text-accent-ink'] :
                        s === hover && pendingEnd ? 'bg-accent-soft text-accent ring-1 ring-accent ring-inset' :
                        isTaken(s) ? [isBetween(s) ? 'font-medium text-ink' : 'text-danger', 'enabled:hover:ring-1 enabled:hover:ring-danger enabled:hover:ring-inset', s.slice(0,7) !== cursor.slice(0,7) && 'opacity-60'] :
                        s.slice(0,7) === cursor.slice(0,7) ? 'enabled:hover:bg-hover' : 'text-faint enabled:hover:bg-hover',
                      ]" @mouseenter="hover = selectable(s) ? s : ''" @click="pick(s)"
                    >{{ validDay(s) ? Number(s.slice(-2)) : '' }}<span v-if="s === today" class="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current" /></button>
                  </div>
                </div>
                <ul v-if="!months && takenShown.length" class="mt-2 flex flex-col gap-1 text-xs text-ink-2">
                  <li v-for="t in takenShown.slice(0, TAKEN_LISTED)" :key="t.note + t.start" class="flex items-start gap-1.5">
                    <span aria-hidden="true" class="mt-0.5 size-3 shrink-0 rounded-xs border border-danger bg-danger-soft" />
                    <span class="min-w-0 [overflow-wrap:anywhere]">{{ t.note }}, {{ span.formatRange(date(t.start), date(t.end)) }}</span>
                  </li>
                  <li v-if="takenShown.length > TAKEN_LISTED" class="pl-4.5 text-muted">{{ $t("ui.andMore", { count: takenShown.length - TAKEN_LISTED }) }}</li>
                </ul>
                <div class="mt-3 flex items-end gap-2">
                  <label class="min-w-0 flex-1 text-xs text-muted">{{ $t(range ? 'ui.calendar.startDate' : 'ui.calendar.date') }}
                    <input v-model="startDay" class="sk-input mt-1 tabular-nums" :placeholder="$t('ui.calendar.format')" :aria-invalid="invalid ? 'true' : undefined" :aria-describedby="aboutField(`${id}-typed`, invalid)" maxlength="10" @input="typed(($event.target as HTMLInputElement).value)" @keydown.enter.prevent="!invalid && (!required || startDay) && commit(startDay, endDay)" />
                  </label>
                  <label v-if="range" class="min-w-0 flex-1 text-xs text-muted">{{ $t("ui.calendar.endDate") }}
                    <input v-model="endDay" class="sk-input mt-1 tabular-nums" :placeholder="$t('ui.calendar.format')" :aria-invalid="invalid ? 'true' : undefined" :aria-describedby="aboutField(`${id}-typed`, invalid)" maxlength="10" @input="typed(($event.target as HTMLInputElement).value)" @keydown.enter.prevent="!invalid && commit(startDay, endDay)" />
                  </label>
                  <Button v-else size="sm" variant="secondary" :disabled="!selectable(today)" @click="commit(today)">{{ $t("ui.calendar.today") }}</Button>
                </div>
                <p v-if="invalid" :id="aboutField(`${id}-typed`, invalid)" role="alert" class="mt-2 text-xs text-danger">{{ invalid }}</p>
              </div>
            </div>
            <footer class="sticky bottom-0 flex items-center gap-2 border-t border-line bg-raised p-3">
              <Button v-if="!required" size="sm" variant="ghost" @click="commit('')">{{ $t("ui.clear") }}</Button>
              <span class="flex-1" />
              <Button size="sm" variant="secondary" @click="open = false">{{ $t("ui.cancel") }}</Button>
              <Button size="sm" variant="primary" :disabled="!!invalid || (required && !startDay)" @click="commit(startDay, endDay)">{{ $t("ui.apply") }}</Button>
            </footer>
          </Popover.Content>
        </Popover.Positioner>
      </Teleport>
    </Popover.Root>
  </Field>
</template>

<style scoped>
@media (max-width: 639px), (max-height: 620px) {
  .sk-calendar-position {
    position: fixed !important;
    inset: 50% auto auto 50% !important;
    transform: translate(-50%, -50%) !important;
  }
}
</style>
