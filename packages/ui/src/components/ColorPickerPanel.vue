<script lang="ts">
import { ref } from "vue";

/** How the numbers are written. The next picker starts with what was chosen in this one. */
const format = ref<"hex" | "rgb" | "hsl">("hex");
// This stays English: they are called this everywhere.
const FORMATS = [{ label: "HEX", value: "hex" }, { label: "RGB", value: "rgb" }, { label: "HSL", value: "hsl" }];
const NUMBERS = {
  rgb: ["red", "green", "blue"],
  hsl: ["hue", "saturation", "lightness"],
} as const;
</script>

<script setup lang="ts">
// The inside of ColorPicker.
import { computed, onMounted, onUnmounted, shallowRef, watch } from "vue";
import { ColorPicker, parseColor, type Color } from "@ark-ui/vue/color-picker";
import { contrast, enoughFor, inkOn, readColor } from "@flawtrail/core";
import { $t } from "@flawtrail/i18n/say";
import { Check, Pipette, TriangleAlert, Undo2 } from "@lucide/vue";
import Segmented from "./Segmented.vue";
import type { ColorGroup, ColorPair } from "../types";
import { pastedColor, rememberColor } from "../colors";

const props = defineProps<{ ids: { trigger: string; content: string }; label: string; swatches: ColorGroup[]; against?: ColorPair; alpha?: boolean; placement: "bottom-start" | "bottom" | "bottom-end" }>();
const model = defineModel<string>({ required: true });
const open = defineModel<boolean>("open", { required: true });

const parse = (text: string) => parseColor(readColor(text) ?? "#000000").toFormat("hsba");
const write = (c: Color) => readColor(c.toString("hexa"))!;
/** Where the thumbs are. A code can't say that: every hue has the same black, white and grey. */
const color = shallowRef(parse(model.value));
const hex = computed(() => write(color.value));
/** Empty while nothing is chosen. */
const now = computed(() => readColor(model.value) ?? "");
watch(model, (v) => {
  if (readColor(v) !== hex.value) color.value = parse(v);
});
function take(next: Color) {
  color.value = next.toFormat("hsba");
  if (hex.value !== model.value) model.value = hex.value;
}

// ── Before and now ──
/** As the place had it when the panel opened, which can be nothing. */
const kept = ref(model.value);
const before = computed(() => readColor(kept.value));
const changed = computed(() => model.value !== kept.value);
function back() {
  model.value = kept.value;
  color.value = parse(kept.value);
  // The button is gone now.
  document.getElementById(props.ids.content)?.querySelector<HTMLElement>('[role="slider"]')?.focus();
}
const ready = ref(false);
const shown = computed(() => ready.value && open.value);
/** On a phone it lies at the edge of the screen that is furthest from its button, so that what gets the colour stays in view. */
const onTop = ref(false);
watch(shown, (is) => {
  if (!is) return changed.value && rememberColor(hex.value);
  kept.value = model.value;
  const button = document.getElementById(props.ids.trigger)?.getBoundingClientRect();
  onTop.value = !!button && button.top + button.height / 2 > window.innerHeight / 2;
});
const clear = computed(() => props.alpha || (before.value ?? "").length > 7);
const opaque = (c: Color) => (clear.value ? c : c.withChannelValue("alpha", 1));

// Only some browsers have one.
const pipette = ref(false);
onMounted(() => {
  pipette.value = "EyeDropper" in window;
  ready.value = true;
});

// ── In writing ──
const text = ref("");
const unreadable = ref(false);
const rewrite = () => {
  text.value = now.value;
  unreadable.value = false;
};
watch([now, shown, format], rewrite, { immediate: true });
function read(typed: string): boolean {
  const found = readColor(typed);
  // The same colour again leaves the hue of a grey as it is.
  if (found && found !== now.value) take(opaque(parse(found)));
  return !!found;
}
function enter() {
  unreadable.value = !read(text.value);
  if (!unreadable.value) rewrite();
}
/** A whole colour can be pasted into any of the fields. */
function paste(e: ClipboardEvent) {
  const color = pastedColor(e);
  if (!color) return;
  e.preventDefault();
  read(color);
  rewrite();
}

const numbers = computed(() => {
  if (format.value === "hex") return [];
  const c = color.value.toFormat(format.value === "rgb" ? "rgba" : "hsla");
  return NUMBERS[format.value].map((channel) => ({ name: $t(`ui.color.${channel}`), value: Math.round(c.getChannelValue(channel)), max: c.getChannelRange(channel).maxValue, set: (v: number) => take(c.withChannelValue(channel, v)) }));
});
function setNumber(n: (typeof numbers.value)[number], e: Event) {
  const typed = (e.target as HTMLInputElement).valueAsNumber;
  if (Number.isFinite(typed)) n.set(typed);
}

// ── Text on it ──
type Said = { about: string; result: string; warn?: boolean; ink?: string; paper?: string };
const nothing = () => ({ about: $t("ui.color.nothing"), result: $t("ui.color.chooseOne") });
const unknown = () => ({ about: $t("ui.color.seeThrough"), result: $t("ui.color.contrastUnknown") });
const legibility = computed<Said>(() => {
  if (!now.value) return nothing();
  if (color.value.getChannelValue("alpha") < 1) return { paper: now.value, ...unknown() };
  const pair = props.against && readColor(props.against.color);
  const other = pair || inkOn(hex.value);
  const ratio = contrast(hex.value, other);
  const enough = enoughFor(ratio);
  const [ink, paper] = props.against?.is === "background" ? [hex.value, other] : [other, hex.value];
  return {
    ink,
    paper,
    about: pair ? $t("ui.color.against", { what: props.against!.label }) : $t(other === "#ffffff" ? "ui.color.whiteReadsBest" : "ui.color.blackReadsBest"),
    // Rounded down, so that 4.49 isn't 4.5.
    result: $t(`ui.color.enough.${enough}`, { contrast: (Math.floor(ratio * 10) / 10).toFixed(1) }),
    warn: enough !== "text",
  };
});
/** All that can stand there. It has room for the longest from the start, so that nothing below it moves while somebody drags. */
const sayings = computed<Said[]>(() => {
  const about = props.against && readColor(props.against.color) ? [$t("ui.color.against", { what: props.against.label })] : [$t("ui.color.whiteReadsBest"), $t("ui.color.blackReadsBest")];
  const enough = (["text", "large", "none"] as const).map((e) => ({ result: $t(`ui.color.enough.${e}`, { contrast: "10.0" }), warn: e !== "text" }));
  return [...about.flatMap((a) => enough.map((e) => ({ about: a, ...e }))), ...(clear.value ? [unknown()] : []), ...(before.value ? [] : [nothing()])];
});

const groups = computed(() => props.swatches.map((g) => ({ label: g.label, colors: [...new Set(g.colors.flatMap((c) => readColor(c) ?? []))] })).filter((g) => g.colors.length));

// ── Closing ──
type Outside = CustomEvent<{ originalEvent: Event }>;
let released: PointerEvent | undefined;
const release = (e: PointerEvent) => (released = e);
onMounted(() => window.addEventListener("pointerup", release, true));
onUnmounted(() => window.removeEventListener("pointerup", release, true));
/** A press outside closes when it ends where it began. One that moves is a drag: a scrollbar, or text somebody marks. */
function pressedOutside(e: Outside) {
  const from = e.detail.originalEvent;
  // A finger is only heard of when it taps.
  if (!(from instanceof PointerEvent) || from.type !== "pointerdown") return;
  e.preventDefault();
  const end = (to: PointerEvent) => Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY) < 6 && (open.value = false);
  // This is heard a moment after the press, when a quick click is already over.
  if (released && released.timeStamp >= from.timeStamp) end(released);
  else window.addEventListener("pointerup", end, { once: true, capture: true });
}
/** Tab goes around in the panel, which is far from its button in the page. Escape leaves it. */
function tab(e: KeyboardEvent) {
  const stops = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:enabled, input:not([type="radio"]), input:checked, [tabindex="0"]')];
  const [from, to] = e.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]];
  if (document.activeElement !== from) return;
  e.preventDefault();
  to?.focus();
}

// Beside what opened it where there is no room above or below, and over it only where nothing else fits.
const positioning = computed(() => ({ placement: props.placement, flip: [props.placement.replace("bottom", "top") as "top", "right" as const, "left" as const], gutter: 6, overflowPadding: 10, slide: true, overlap: true }));

const THUMB = "z-10 size-[1.125rem] rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.35),0_1px_4px_rgb(0_0_0/0.3)] pointer-coarse:size-6";
</script>

<template>
  <Teleport to="body">
    <ColorPicker.Root
      :model-value="color"
      format="hsba"
      :open="shown"
      :ids="ids"
      :positioning="positioning"
      lazy-mount
      unmount-on-exit
      @update:model-value="take"
      @update:open="open = $event"
      @pointer-down-outside="pressedOutside"
    >
      <ColorPicker.Positioner :class="['sk-color-position', onTop && 'sk-color-on-top']">
        <ColorPicker.Content
          :aria-label="label"
          class="sk-float sk-pop z-[80] flex max-h-[calc(100dvh-1.25rem)] w-68 flex-col gap-3 overflow-y-auto overscroll-contain p-3 text-sm outline-none max-sm:w-full"
          @keydown.tab="tab"
        >
          <ColorPicker.Area class="h-36 shrink-0 rounded-md">
            <ColorPicker.AreaBackground class="size-full rounded-md" />
            <ColorPicker.AreaThumb :class="THUMB" :aria-label="$t('ui.color.area', { label })" :aria-valuetext="$t('ui.color.areaValue', { hex, saturation: Math.round(color.getChannelValue('saturation')), brightness: Math.round(color.getChannelValue('brightness')) })" />
          </ColorPicker.Area>

          <div class="flex items-center gap-2">
            <ColorPicker.EyeDropperTrigger v-if="pipette" class="-ml-1 grid size-8 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink pointer-coarse:size-11" :aria-label="$t('ui.color.pipette')" :title="$t('ui.color.pipette')">
              <Pipette :size="16" />
            </ColorPicker.EyeDropperTrigger>
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <ColorPicker.ChannelSlider v-for="channel in (clear ? ['hue', 'alpha'] : ['hue']) as ('hue' | 'alpha')[]" :key="channel" :channel="channel" class="flex h-6 items-center pointer-coarse:h-11">
                <ColorPicker.TransparencyGrid v-if="channel === 'alpha'" size="8px" class="!inset-y-auto !h-3 rounded-full" />
                <ColorPicker.ChannelSliderTrack class="h-3 w-full rounded-full" />
                <ColorPicker.ChannelSliderThumb :class="[THUMB, '-translate-1/2']" :aria-label="$t(channel === 'hue' ? 'ui.color.hue' : 'ui.color.opacity')" :aria-valuetext="channel === 'hue' ? `${Math.round(color.getChannelValue('hue'))}°` : `${Math.round(color.getChannelValue('alpha') * 100)} %`" />
              </ColorPicker.ChannelSlider>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <div :class="['relative flex h-8 w-18 shrink-0 overflow-hidden rounded-md', clear && 'sk-color-clear', 'after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-ink/15 after:ring-inset pointer-coarse:h-11 pointer-coarse:w-24']">
              <button v-if="changed" type="button" :class="['grid flex-1 place-items-center', !before && 'sk-no-color']" :style="before ? { background: before, color: inkOn(before) } : undefined" :title="$t('ui.color.before', { color: before ?? $t('ui.color.none') })" :aria-label="$t('ui.color.backTo', { color: before ?? $t('ui.color.none') })" @click="back">
                <Undo2 :size="15" />
              </button>
              <span :class="['flex-1', !now && 'sk-no-color']" :style="now ? { background: now } : undefined" :title="$t('ui.color.now', { color: now || $t('ui.color.none') })" />
            </div>
            <Segmented v-model="format" size="xs" full :aria-label="$t('ui.color.writtenAs')" class="flex-1 pointer-coarse:**:data-[part=item]:h-11" :options="FORMATS" />
          </div>

          <input
            v-if="format === 'hex'"
            v-model="text"
            class="sk-input h-8 shrink-0 font-mono text-xs pointer-coarse:h-11 pointer-coarse:text-[16px]"
            :aria-label="$t('ui.color.code')"
            :placeholder="$t('ui.color.nothing')"
            :aria-invalid="unreadable || undefined"
            spellcheck="false"
            autocomplete="off"
            autocapitalize="off"
            @paste="paste"
            @blur="read(text), rewrite()"
            @keydown.enter.prevent="enter"
          />
          <div v-else class="grid shrink-0 grid-cols-3 gap-2">
            <label v-for="n in numbers" :key="n.name" class="sk-input flex h-8 items-center gap-1.5 !px-2 pointer-coarse:h-11" :title="n.name">
              <span class="text-xs text-muted" aria-hidden="true">{{ n.name[0] }}</span>
              <input
                type="number"
                min="0"
                :max="n.max"
                :value="n.value"
                :aria-label="n.name"
                class="sk-color-number h-full w-full min-w-0 bg-transparent text-right font-mono text-xs outline-none pointer-coarse:text-[16px]"
                @input="setNumber(n, $event)"
                @paste="paste"
                @blur="($event.target as HTMLInputElement).value = String(n.value)"
                @keydown.shift.up.prevent="n.set(n.value + 10)"
                @keydown.shift.down.prevent="n.set(n.value - 10)"
              />
            </label>
          </div>

          <div class="grid items-center text-xs *:[grid-area:1/1]">
            <p v-if="unreadable" role="alert" class="text-danger">{{ $t("ui.color.unreadable") }}</p>
            <p class="invisible" aria-hidden="true">{{ $t("ui.color.unreadable") }}</p>
            <div :class="['flex items-center gap-2.5', unreadable && 'invisible']">
              <span :class="['grid size-9 shrink-0 place-items-center rounded-md text-sm font-semibold ring-1 ring-ink/15 ring-inset', !legibility.paper && 'sk-no-color']" :style="legibility.paper ? { background: legibility.paper, color: legibility.ink } : undefined" aria-hidden="true">{{ legibility.ink && "Aa" }}</span>
              <div class="grid min-w-0 flex-1 items-center *:[grid-area:1/1]">
                <p v-for="(s, i) in [legibility, ...sayings]" :key="i" :class="{ invisible: i }" :aria-hidden="i ? true : undefined">
                  <span class="block text-ink-2">{{ s.about }}</span>
                  <span class="flex items-start gap-1 text-muted">
                    <TriangleAlert v-if="s.warn" :size="12" class="mt-0.5 shrink-0 text-warning" />
                    {{ s.result }}
                  </span>
                </p>
              </div>
            </div>
          </div>

          <div v-if="groups.length" class="flex flex-col gap-3 border-t border-line pt-3">
            <div v-for="g in groups" :key="g.label" role="group" :aria-label="g.label">
              <p class="mb-1.5 text-xs text-muted" aria-hidden="true">{{ g.label }}</p>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="c in g.colors"
                  :key="c"
                  type="button"
                  class="grid size-6 place-items-center rounded-sm ring-1 ring-ink/15 ring-inset pointer-coarse:size-11"
                  :style="{ background: c, color: inkOn(c) }"
                  :aria-label="c"
                  :aria-pressed="c === now"
                  :title="c"
                  @click="read(c)"
                >
                  <Check v-if="c === now" :size="13" :stroke-width="3" />
                </button>
              </div>
            </div>
          </div>
        </ColorPicker.Content>
      </ColorPicker.Positioner>
    </ColorPicker.Root>
  </Teleport>
</template>

<style scoped>
/* Under a colour that lets something through. */
.sk-color-clear {
  background: repeating-conic-gradient(#d5d7e0 0 25%, #fff 0 50%) 0 0 / 0.5rem 0.5rem;
}
.sk-color-number {
  appearance: textfield;
}
.sk-color-number::-webkit-inner-spin-button {
  appearance: none;
}
@media (max-width: 639px) {
  .sk-color-position {
    position: fixed !important;
    inset: auto 0.5rem max(0.5rem, env(safe-area-inset-bottom)) !important;
    width: auto !important;
    min-width: 0 !important;
    transform: none !important;
  }
  .sk-color-on-top {
    inset: max(0.5rem, env(safe-area-inset-top)) 0.5rem auto !important;
  }
}
</style>
