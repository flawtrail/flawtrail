<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Maximize, Minimize, Pause, Play, RotateCcw, Volume2, VolumeX } from "@lucide/vue";
import Slider from "./Slider.vue";
import Spinner from "./Spinner.vue";
import Tooltip from "./Tooltip.vue";
import type { VideoChapter, VideoWords } from "../types";

// A film with its controls below the picture, where they cover nothing. The line of
// the time is cut into the chapters. In full screen, the controls go away while it plays.
const props = withDefaults(
  defineProps<{
    src: string;
    /** What it is called, for whoever can't see it. */
    label: string;
    /** In seconds. Shown before anything of the film is loaded. */
    duration: number;
    width?: number;
    height?: number;
    poster?: string;
    type?: string;
    /** In order. What comes before the first has no name. */
    chapters?: VideoChapter[];
    /** The colour of the dot on the line, at a time in the film. */
    dot?: (seconds: number) => string;
    words?: VideoWords;
  }>(),
  { width: 1920, height: 1080, type: "video/mp4", poster: undefined, chapters: () => [], dot: () => "var(--sk-accent)", words: () => ({ play: "Play", pause: "Pause", again: "Play it again", time: "Time", of: "of", soundOff: "Turn the sound off", soundOn: "Turn the sound on", volume: "Volume", full: "Full screen", leaveFull: "Leave full screen", broken: "This browser can't play the film.", file: "Open the file" }) },
);

const root = ref<HTMLElement>();
const video = ref<HTMLVideoElement>();
const main = ref<HTMLElement>();
const playing = ref(false);
const waiting = ref(false);
const failed = ref(false);
const started = ref(false);
const time = ref(0);
const length = ref(props.duration);
const loaded = ref(0);
const volume = ref(1);
const muted = ref(false);
const full = ref(false);
/** Nobody has moved for a while. */
const idle = ref(false);
/** Where on the line the pointer is, in seconds. */
const pointed = ref<number>();
/** What is written there covers a bit of the film, so Escape takes it away, wherever the focus is. */
const sendAway = (e: KeyboardEvent) => e.key === "Escape" && (pointed.value = undefined);
watch(() => pointed.value !== undefined, (there) => (there ? document.addEventListener("keydown", sendAway) : document.removeEventListener("keydown", sendAway)));

const ended = computed(() => time.value >= length.value - 0.05);
/** What the button does now. */
const next = computed(() => (playing.value ? { label: props.words.pause, icon: Pause } : ended.value ? { label: props.words.again, icon: RotateCcw } : { label: props.words.play, icon: Play }));
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const chapterAt = (s: number) => props.chapters.findLast((c) => c.at <= s + 0.01);
const now = computed(() => chapterAt(time.value));
/** The pieces of the line. */
const pieces = computed(() => {
  const starts = [...new Set([0, ...props.chapters.map((c) => c.at)])];
  return starts.map((from, i) => ({ from, to: starts[i + 1] ?? length.value }));
});
const part = (s: number, from: number, to: number) => `${Math.min(1, Math.max(0, (s - from) / (to - from))) * 100}%`;
const said = computed(() => `${clock(time.value)} ${props.words.of} ${clock(length.value)}${now.value ? `, ${now.value.title}` : ""}`);

function play() {
  if (ended.value) seek(0);
  // Refused when something stops it at once. Then it just doesn't play.
  void video.value?.play().catch(() => {});
}
/** The large button goes away, so the one that stays gets the focus. */
function begin() {
  main.value?.focus({ preventScroll: true });
  play();
}
const toggle = () => (playing.value ? video.value?.pause() : play());
function seek(to: number) {
  if (!video.value) return;
  time.value = Math.min(length.value, Math.max(0, to));
  video.value.currentTime = time.value;
  started.value = true;
}
function playFrom(at: number) {
  seek(at);
  play();
}
defineExpose({ playFrom });

// The browser says four times a second how far it is. The dot moves with every frame.
let frame = 0;
function follow() {
  if (video.value) time.value = video.value.currentTime;
  frame = requestAnimationFrame(follow);
}
watch(playing, (on) => {
  cancelAnimationFrame(frame);
  if (on) follow();
  wake();
});
function loads() {
  const b = video.value?.buffered;
  if (b?.length) loaded.value = b.end(b.length - 1);
}
watch([volume, muted], () => {
  if (video.value) [video.value.volume, video.value.muted] = [volume.value, muted.value];
});
/** All the way down is off. On again after that needs a volume. */
const loudness = computed({ get: () => (muted.value ? 0 : volume.value), set: (v) => ([volume.value, muted.value] = [v, v === 0]) });
function silence() {
  muted.value = !muted.value;
  if (!muted.value && !volume.value) volume.value = 0.5;
}

let rest: ReturnType<typeof setTimeout> | undefined;
function wake() {
  idle.value = false;
  clearTimeout(rest);
  if (playing.value) rest = setTimeout(() => (idle.value = true), 2500);
}
function wholeScreen() {
  if (document.fullscreenElement) return void document.exitFullscreen();
  // iPhones only let the film itself fill the screen, with their own controls.
  if (root.value?.requestFullscreen) void root.value.requestFullscreen().catch(() => {});
  else (video.value as { webkitEnterFullscreen?: () => void } | undefined)?.webkitEnterFullscreen?.();
}
const fills = () => (full.value = !!root.value && document.fullscreenElement === root.value);
onMounted(() => document.addEventListener("fullscreenchange", fills));
onBeforeUnmount(() => {
  document.removeEventListener("fullscreenchange", fills);
  document.removeEventListener("keydown", sendAway);
  cancelAnimationFrame(frame);
  clearTimeout(rest);
});

function keys(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  wake();
  // A button that has the focus is pressed by the space bar, and the volume has arrows of its own.
  const on = e.target as HTMLElement;
  const own = on.closest("button") ? [" "] : on.closest("[role=slider]") ? ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"] : [];
  if (own.includes(e.key)) return;
  const does: Record<string, () => void> = {
    " ": toggle,
    k: toggle,
    m: silence,
    f: wholeScreen,
    ArrowLeft: () => seek(time.value - 5),
    ArrowRight: () => seek(time.value + 5),
    ArrowUp: () => (loudness.value = Math.min(1, loudness.value + 0.1)),
    ArrowDown: () => (loudness.value = Math.max(0, loudness.value - 0.1)),
    Home: () => seek(0),
    End: () => seek(length.value),
  };
  const what = does[e.key] ?? does[e.key.toLowerCase()];
  if (!what) return;
  e.preventDefault();
  what();
}
function points(e: PointerEvent) {
  const line = (e.currentTarget as HTMLElement).getBoundingClientRect();
  pointed.value = e.pointerType === "touch" ? undefined : Math.min(1, Math.max(0, (e.clientX - line.left) / line.width)) * length.value;
}
const control = "grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-ink-2 outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-[var(--sk-focus)]";
</script>

<template>
  <div
    ref="root"
    role="region"
    :aria-label="label"
    class="@container relative flex flex-col overflow-hidden border border-line bg-panel"
    :class="[full ? 'rounded-none' : 'rounded-2xl', full && idle && 'cursor-none']"
    @keydown="keys"
    @pointermove="wake"
    @focusin="wake"
  >
    <div class="relative" :class="full && 'min-h-0 flex-1 bg-black'">
      <video
        ref="video"
        class="block w-full cursor-pointer"
        :class="full ? 'h-full object-contain' : 'h-auto'"
        playsinline
        preload="none"
        tabindex="-1"
        :poster="poster"
        :width="width"
        :height="height"
        :aria-label="label"
        @click="toggle"
        @dblclick="wholeScreen"
        @play="((playing = true), (started = true))"
        @pause="playing = false"
        @waiting="waiting = true"
        @playing="waiting = false"
        @canplay="waiting = false"
        @seeked="waiting = false"
        @timeupdate="time = video!.currentTime"
        @progress="loads"
        @loadedmetadata="length = video!.duration"
        @volumechange="((volume = video!.volume), (muted = video!.muted))"
      >
        <source :src="src" :type="type" @error="failed = true" />
      </video>
      <button
        v-if="!failed && !started"
        type="button"
        :aria-label="`${words.play}: ${label}`"
        class="absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-accent text-accent-ink shadow-float outline-none transition-transform hover:scale-105 focus-visible:ring-4 focus-visible:ring-[var(--sk-focus)] motion-reduce:transition-none @2xl:size-20"
        @click="begin"
      >
        <Play class="ml-[7%] size-[42%] fill-current" aria-hidden="true" />
      </button>
      <span v-else-if="waiting && playing && !failed" class="absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-panel text-ink shadow-float"><Spinner :size="24" /></span>
      <p v-if="failed" role="alert" class="absolute inset-x-4 bottom-4 mx-auto w-fit rounded-lg bg-panel px-4 py-2.5 text-sm text-ink shadow-float">{{ words.broken }} <a :href="src" class="font-medium text-accent underline underline-offset-2">{{ words.file }}</a></p>
    </div>

    <div
      class="z-10 grid grid-cols-[auto_1fr_auto] items-center gap-x-1 border-t border-line bg-panel px-2 pb-2 pt-1 @2xl:grid-cols-[auto_auto_1fr_auto] @2xl:gap-x-3 @2xl:px-3 @2xl:py-2"
      :class="full && ['absolute inset-x-0 bottom-0 transition-transform duration-200 motion-reduce:transition-none', idle && 'translate-y-full']"
    >
      <div class="relative col-span-full mx-1.5 h-7 @2xl:order-3 @2xl:col-span-1 @2xl:mx-0" @pointermove="points" @pointerleave="pointed = undefined">
        <div class="absolute inset-0 flex items-center gap-[3px]" aria-hidden="true">
          <span v-for="p in pieces" :key="p.from" class="relative h-1 overflow-hidden rounded-full bg-line-strong/60" :style="{ flexGrow: p.to - p.from, flexBasis: 0 }">
            <span class="absolute inset-y-0 left-0 bg-line-strong" :style="{ width: part(loaded, p.from, p.to) }" />
            <span class="absolute inset-y-0 left-0 bg-accent" :style="{ width: part(time, p.from, p.to) }" />
          </span>
        </div>
        <input
          type="range"
          min="0"
          :max="length"
          step="0.01"
          :value="time"
          :aria-label="words.time"
          :aria-valuetext="said"
          class="peer absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
          @input="seek(Number(($event.target as HTMLInputElement).value))"
        />
        <span class="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-panel peer-focus-visible:outline-2 peer-focus-visible:outline-offset-[3px] peer-focus-visible:outline-[var(--sk-focus)]" :style="{ left: part(time, 0, length), backgroundColor: dot(time) }" />
        <p v-if="pointed !== undefined" class="absolute bottom-full w-max max-w-64 pb-2 text-xs text-white" :style="{ left: part(pointed, 0, length), transform: `translateX(-${part(pointed, 0, length)})` }" aria-hidden="true">
          <span class="block rounded-md bg-[#172026] px-2 py-1 shadow-float dark:bg-[#2a353b]"><span class="tabular-nums">{{ clock(pointed) }}</span><template v-if="chapterAt(pointed)">&ensp;{{ chapterAt(pointed)!.title }}</template></span>
        </p>
      </div>

      <Tooltip :content="next.label" shortcut="K" placement="top" :disabled="full">
        <button ref="main" type="button" :class="control" :aria-label="next.label" @click="toggle"><component :is="next.icon" :size="18" :class="next.icon !== RotateCcw && 'fill-current'" aria-hidden="true" /></button>
      </Tooltip>
      <p class="text-sm tabular-nums text-ink-2 @2xl:order-2"><span class="text-ink">{{ clock(time) }}</span> / {{ clock(length) }}</p>
      <div class="flex items-center gap-1 @2xl:order-4">
        <Tooltip :content="loudness ? words.soundOff : words.soundOn" shortcut="M" placement="top" :disabled="full">
          <button type="button" :class="control" :aria-label="loudness ? words.soundOff : words.soundOn" @click="silence"><component :is="loudness ? Volume2 : VolumeX" :size="18" aria-hidden="true" /></button>
        </Tooltip>
        <Slider v-model="loudness" :aria-label="words.volume" :format="(v) => `${Math.round(v * 100)} %`" class="mr-2 hidden w-20 @2xl:pointer-fine:flex" />
        <Tooltip :content="full ? words.leaveFull : words.full" shortcut="F" placement="top" :disabled="full">
          <button type="button" :class="control" :aria-label="full ? words.leaveFull : words.full" @click="wholeScreen"><component :is="full ? Minimize : Maximize" :size="18" aria-hidden="true" /></button>
        </Tooltip>
      </div>

      <!-- The words in the picture are too small to read when it is. -->
      <p v-if="chapters.length && !full" class="col-span-full mx-1.5 mt-1 min-h-[4.8em] border-t border-line pt-2 text-sm leading-snug text-ink-2 @2xl:hidden" aria-hidden="true">
        <template v-if="now"><b class="block font-semibold text-ink">{{ now.title }}</b>{{ now.text }}</template>
        <template v-else>{{ label }}</template>
      </p>
    </div>
  </div>
</template>
