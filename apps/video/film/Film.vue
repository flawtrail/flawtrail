<script setup lang="ts">
import { SITE } from "#about";
import { ProductMark } from "@flawtrail/ui";
import { computed, ref, shallowRef } from "vue";
import DocxFile from "./DocxFile.vue";
import Request from "./Request.vue";
import { APP_FPS, VIEW, type Recorded } from "./shot";
import { ACTS, BEAT, CUTS, PAGES_FROM, PILE, STEPS, SWEPT, WIDTH, HEIGHT as WHOLE, endOf, secondAt, type Cut, type ShotName } from "./time";

// Plays what was filmed in the app (record/), with a camera, a pointer and the words.
// Everything follows from the number of the frame, and is counted in beats.

const props = defineProps<{ frame: number }>();
/** The words have the rest, so that they never cover anything. */
const HEIGHT = 910;
/** A little into the frame, so that a cut doesn't fall on either side of it by a rounding. */
const beat = computed(() => (props.frame + 0.01) / BEAT);
const act = computed(() => ACTS.findLast((a) => beat.value >= a.from)!);
const cut = computed(() => CUTS.find((c) => beat.value >= c.runs[0]![0] && beat.value < endOf(c)));
const at = computed(() => (cut.value ? secondAt(cut.value, beat.value) : 0));

const part = (from: number, lasts: number) => Math.min(1, Math.max(0, (beat.value - from) / lasts));
/** Off at once, and slow at the end. */
const dash = (x: number) => 1 - (1 - x) ** 4;
const mix = (a: number, b: number, x: number) => a + (b - a) * x;
/** It lands a little too large, and is still at once. */
const lands = (from: number, by = 0.14) => 1 + by * (1 - part(from, 0.3)) ** 3;

/* The words: they fill the picture for a beat and go under it. */

const RISES = 0.22;
const DOCKS = 0.45;
const UNDER = WHOLE - HEIGHT;
/** The one that is there, and the next, which comes up over it. */
const cards = computed(() => ACTS.filter((a) => a.words && beat.value >= a.from - RISES && beat.value < a.to).map((a) => {
  const up = part(a.from - RISES, RISES) ** 2;
  const down = dash(part(a.from + 1, DOCKS));
  return { ...a, height: beat.value < a.from ? WHOLE * up : mix(WHOLE, UNDER, down), docked: down > 0.5, landed: beat.value >= a.from, says: a.words!.findLast(([b]) => beat.value >= b) };
}));
const COLOURS = { night: "bg-[#1c1d38] text-white", violet: "bg-[#5a3fd6] text-white", red: "bg-[#cf3a30] text-white", amber: "bg-[#f3b341] text-[#1c1d38]", green: "bg-[#0b7d57] text-white" };

/** Each was put down in a hurry. */
const TILT = [-0.6, 0.5, -0.4, 0.7, -0.6, 0.4, -0.7, 0.5];
const swept = (i: number) => part(SWEPT.gone + i * 0.012, 0.22) ** 2;

/* What was filmed */

const takes = shallowRef<Partial<Record<ShotName, Recorded>>>({});
const take = computed(() => cut.value && takes.value[cut.value.shot]);
function cameraAt({ views, runs }: Cut, now: number) {
  const i = views.findLastIndex((v) => v.beat <= now);
  const [from, to] = [views[Math.max(0, i - 1)]!, views[Math.max(0, i)]!];
  const x = dash(Math.min(1, (now - to.beat) / 0.7));
  // What fits in the picture changes evenly, not how much larger it is. It never quite stands still.
  const zoom = (1 / mix(1 / from.zoom, 1 / to.zoom, x)) * lands(runs[0]![0], 0.07) * (1 + 0.006 * (now - runs[0]![0]));
  const [w, h] = [VIEW.width / zoom / 2, ((HEIGHT / WIDTH) * VIEW.width) / zoom / 2];
  return { x: Math.min(VIEW.width - w, Math.max(w, mix(from.x, to.x, x))), y: Math.min(VIEW.height - h, Math.max(h, mix(from.y, to.y, x))), zoom, w, h };
}
const camera = computed(() => cut.value && cameraAt(cut.value, beat.value));

const pointer = computed(() => {
  const [shot, view] = [take.value, camera.value];
  if (!shot || !view) return null;
  const last = shot.pointer.length - 1;
  const n = Math.min(last, Math.floor(at.value * APP_FPS));
  const [a, b] = [shot.pointer[n]!, shot.pointer[Math.min(last, n + 1)]!];
  const still = (from: number, to: number) => shot.pointer.slice(from, to + 1).every(([x, y]) => x === shot.pointer[to]![0] && y === shot.pointer[to]![1]);
  // It goes away for whoever types, until the hand is back on the mouse.
  const typed = shot.typed.findLast((t) => t.who === "me" && t.from + 0.15 <= at.value);
  if (typed && still(Math.floor(typed.from * APP_FPS), n)) return null;
  const x = at.value * APP_FPS - n;
  const scale = (WIDTH / VIEW.width) * view.zoom;
  return { x: (mix(a[0], b[0], x) - view.x) * scale + WIDTH / 2, y: (mix(a[1], b[1], x) - view.y) * scale + HEIGHT / 2, size: 1.9 * Math.sqrt(view.zoom) * (a[2] ? 0.85 : 1) };
});

/* The pages, which are pictures on the website */

const files = import.meta.glob<string>("../../website/public/pictures/paper-*.webp", { eager: true, query: "?url", import: "default" });
/** All seven themes. */
const PAGES = ["nordic-finding", "fathom-cover", "perimeter-cover", "assurance-finding", "corporate-cover", "editorial-cover", "technical-cover", "fathom-glance"].map((name) => files[`../../website/public/pictures/paper-${name}.webp`]!);
/** Two are seen whole. In every beat it goes on by one. */
const page = computed(() => {
  const n = beat.value - PAGES_FROM + 1;
  return Math.floor(n) + dash(Math.min(1, (n % 1) * 1.5));
});

const canvas = ref<HTMLCanvasElement | null>(null);
const film = ref<HTMLElement | null>(null);
const here = import.meta.url;
/** The last few pictures: most are seen for more than one frame. */
const loaded = new Map<string, Promise<ImageBitmap>>();
function picture(path: string) {
  let it = loaded.get(path);
  if (!it) {
    it = fetch(new URL(path, here)).then(async (r) => {
      if (!r.ok) throw new Error(`${path} is missing: film the app first, see README.md`);
      return createImageBitmap(await r.blob());
    });
    loaded.set(path, it);
    if (loaded.size > 4) {
      const [oldest, gone] = loaded.entries().next().value!;
      loaded.delete(oldest);
      gone.then((b) => b.close());
    }
  }
  return it;
}

/** Everything the film needs, before its first frame. */
async function prepare() {
  const names = [...new Set(CUTS.map((c) => c.shot))];
  takes.value = Object.fromEntries(await Promise.all(names.map(async (name) => {
    const r = await fetch(new URL(`takes/${name}.json`, here));
    if (!r.ok) throw new Error(`There is no shot "${name}": film the app first, see README.md`);
    return [name, await r.json()] as const;
  })));
}
/** Draws the app as it was at this moment, and waits for the pictures. The rest is Vue's. */
async function paint() {
  await Promise.all([...(film.value?.querySelectorAll("img") ?? [])].map((i) => i.decode()));
  const [shot, view] = [take.value, camera.value];
  if (!shot || !view || !canvas.value) return;
  const image = await picture(`takes/${shot.name}/${shot.frames[Math.min(shot.frames.length - 1, Math.floor(at.value * APP_FPS))]}.jpg`);
  const sharp = image.width / VIEW.width;
  const on = canvas.value.getContext("2d")!;
  on.imageSmoothingQuality = "high";
  on.drawImage(image, (view.x - view.w) * sharp, (view.y - view.h) * sharp, view.w * 2 * sharp, view.h * 2 * sharp, 0, 0, WIDTH, HEIGHT);
}
defineExpose({ prepare, paint });
</script>

<template>
  <div ref="film" class="film">
    <div v-if="act.name === 'pile'" class="absolute inset-0 grid content-center justify-items-center gap-[22px] bg-[#e4e6f3] text-[#1c1d38]">
      <div v-for="([b, name, time], i) in PILE" :key="name" class="flex h-[104px] w-[1560px] items-center rounded-[14px] px-[40px] text-[58px]" :class="[beat < b && 'invisible', beat >= SWEPT.selected ? COLOURS.violet : 'bg-white']" :style="{ transform: `translateX(${(i % 2 ? 1 : -1) * 1900 * swept(i)}px) rotate(${TILT[i]}deg) scale(${lands(b, 0.22)})` }">
        <DocxFile :name="name" />
        <span class="ml-auto font-medium tabular-nums opacity-65">{{ time }}</span>
      </div>
    </div>

    <Request v-if="act.name === 'agent'" :beat="beat - act.from" />
    <canvas v-show="cut" ref="canvas" :width="WIDTH" :height="HEIGHT" class="absolute top-0 left-0" />
    <svg v-if="pointer" width="22" height="26" viewBox="0 0 22 26" class="film-hand" :style="{ transform: `translate(${pointer.x}px, ${pointer.y}px) scale(${pointer.size})` }"><path d="M1 1v19l5-4.6 3.4 8 3.6-1.5-3.4-7.9H17z" fill="#1b1f33" stroke="#fff" stroke-width="1.5" stroke-linejoin="round" /></svg>

    <div v-if="act.name === 'report' && beat >= PAGES_FROM" class="absolute inset-x-0 top-0 overflow-hidden bg-[#eeedff]" :style="{ height: `${HEIGHT}px` }">
      <img v-for="(src, i) in PAGES" :key="src" :src="src" class="absolute top-[36px] h-[838px] w-[593px] shadow-[0_10px_30px_rgb(28_29_56/0.22)]" :style="{ left: `${663 + (i - page - 0.5) * 640}px` }" />
    </div>

    <Request v-if="act.name === 'fixed'" :beat="beat - act.from" fixed />

    <div v-for="c in cards" :key="c.name" class="absolute inset-x-0 bottom-0 overflow-hidden" :class="COLOURS[c.colour!]" :style="{ height: `${c.height}px` }">
      <p v-if="c.landed && c.says" class="film-card film-big" :class="c.docked ? 'text-[100px]' : 'text-[250px]'" :style="{ transform: `scale(${c.docked ? lands(c.says[0]) : lands(c.from, 0.22) * mix(0.42, 1, (c.height - UNDER) / HEIGHT)})` }">{{ c.says[1] }}</p>
    </div>

    <ol v-if="act.name === 'recap'" class="dark absolute inset-0 grid content-center bg-[#1c1d38] pl-[150px]">
      <li v-for="(s, i) in STEPS" :key="s.name" class="relative flex h-[184px] items-center" :class="beat < act.from + i && 'invisible'">
        <span v-if="i" class="absolute bottom-1/2 left-[24px] h-[184px] w-[8px] bg-white/25" />
        <span class="z-10 size-[56px] rounded-full" :style="{ background: `var(--sk-mark-${s.name === 'owner' ? 'fixing' : s.name === 'retest' ? 'fixed' : 'found'})`, transform: `scale(${lands(act.from + i, 0.6)})` }" />
        <span class="film-big ml-[72px] origin-left text-[140px] text-white" :style="{ transform: `scale(${lands(act.from + i)})` }">{{ s.title }}.</span>
      </li>
    </ol>

    <div v-if="act.name === 'nomore'" class="absolute inset-0 grid content-center gap-[64px] bg-[#1c1d38] px-[150px] text-white">
      <p class="film-big origin-left text-[250px]" :style="{ transform: `scale(${lands(act.from)})` }">No more</p>
      <div class="flex h-[232px] w-[1420px] items-center rounded-[24px] bg-white px-[56px] text-[104px] text-[#1c1d38]" :class="beat < act.from + 0.5 && 'invisible'" :style="{ transform: `scale(${lands(act.from + 0.5)})` }">
        <DocxFile name="report_final_FINAL.docx"><span class="absolute top-1/2 -left-[2%] h-[16px] origin-left -rotate-2 rounded-full bg-[#e5484d]" :style="{ width: `${104 * dash(part(act.from + 1, 0.3))}%` }" /></DocxFile>
      </div>
    </div>

    <div v-if="act.name === 'ending'" class="absolute inset-0 text-center">
      <div class="absolute inset-x-0 top-0 grid h-[700px] place-content-center justify-items-center">
        <div class="flex items-center gap-[52px]" :style="{ transform: `scale(${lands(act.from, 0.2)})` }"><ProductMark :size="270" :dot="beat < act.from + 1 ? 'found' : beat < act.from + 2 ? 'fixing' : 'fixed'" /><p class="film-big text-[250px]">{{ SITE.name }}</p></div>
        <p class="mt-[40px] text-[72px] leading-tight font-semibold tracking-[-0.025em] text-ink-2" :class="beat < act.from + 1 && 'invisible'" :style="{ transform: `scale(${lands(act.from + 1)})` }">{{ SITE.what }}</p>
      </div>
      <div v-if="beat >= act.from + 2 - RISES" class="absolute inset-x-0 bottom-0 grid place-content-center overflow-hidden" :class="COLOURS.violet" :style="{ height: `${380 * part(act.from + 2 - RISES, RISES) ** 2}px` }">
        <p class="film-big text-[170px]" :style="{ transform: `scale(${lands(act.from + 2)})` }">Try the live demo</p>
        <p class="mt-[18px] text-[84px] leading-tight font-semibold tracking-[-0.025em]">{{ SITE.demo.replace(/^https?:\/\//, "") }}</p>
      </div>
    </div>
  </div>
</template>
