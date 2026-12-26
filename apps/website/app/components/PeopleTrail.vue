<script setup lang="ts">
import { Plus } from "@lucide/vue";
import type { Contributor } from "#site/utils/contributors";

// The logo, large, with the people who helped standing on its path (ProductMark has the
// same numbers). The first ones stand at the foot. With more of them they stand two and
// three beside each other, and there is always a place left for the next one.
const props = defineProps<{ people: Contributor[]; /** Where the free place leads. */ to: string }>();

/** What of the logo is in the picture. */
const BOX = { x: 7.5, y: 4.5, width: 34, height: 41 };
const ROAD = 5.9;

interface Place { x: number; y: number }
/** Straight up, round the bend, straight on: every place on one lane, `gap` apart. */
function lane(up: number, radius: number, from: number, along: number, gap: number, at: (part: "up" | "bend" | "along", way: number) => Place) {
  const bend = radius * (Math.PI / 2 - from);
  const all = up + bend + along;
  const count = Math.floor(all / gap);
  return Array.from({ length: count + 1 }, (_, i) => {
    const way = (all * i) / count;
    return { way: way / all, ...(way < up ? at("up", way) : way < up + bend ? at("bend", from + (way - up) / radius) : at("along", way - up - bend)) };
  });
}
function placesIn(lanes: number) {
  const gap = ROAD / lanes, size = gap * 0.9;
  // From left to right. Several go as far into the round ends as a face has room, one alone stays in the middle of them.
  const beside = Array.from({ length: lanes }, (_, i) => ((lanes - 1) / 2 - i) * gap).map((o) => ({ radius: 12 + o, o, end: lanes === 1 ? 0 : Math.sqrt(((ROAD - size) / 2) ** 2 - o ** 2) }));
  const inOrder = (all: (Place & { way: number })[][]) => all.flat().sort((a, b) => a.way - b.way);
  const stem = beside.map(({ radius, o, end }) => lane(22 + end, radius, 0, 15 + end, gap, (part, w) => (part === "up" ? { x: 11 - o, y: 42 + end - w } : part === "bend" ? { x: 23 - radius * Math.cos(w), y: 20 - radius * Math.sin(w) } : { x: 23 + w, y: 8 - o })));
  // The arm starts where it is clear of the stem.
  const arm = beside.map(({ radius, o, end }) => lane(0, radius, Math.acos((9 - size / 2) / radius), 1 + end, gap, (part, w) => (part === "bend" ? { x: 23 - radius * Math.cos(w), y: 36 - radius * Math.sin(w) } : { x: 23 + w, y: 24 - o })));
  return { size, places: [...inOrder(stem), ...inOrder(arm)] };
}

const road = computed(() => {
  const all = [1, 2, 3].map(placesIn);
  const { size, places } = all.find((r) => r.places.length > props.people.length) ?? all[2]!;
  const share = (n: number) => `${(n * 100).toFixed(2)}%`;
  return { size: share(size / BOX.width), letters: `${((size / BOX.width) * 38).toFixed(1)}cqw`, places: places.map((p) => ({ left: share((p.x - BOX.x) / BOX.width), top: share((p.y - BOX.y) / BOX.height) })) };
});
const standing = computed(() => props.people.slice(0, road.value.places.length - 1));
const free = computed(() => road.value.places.slice(standing.value.length + 1));
</script>

<template>
  <div class="trail" :style="{ '--size': road.size, '--letters': road.letters }">
    <svg :viewBox="`${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}`" fill="none" stroke="var(--sk-mark)" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" class="block size-full" aria-hidden="true">
      <path d="M11 42V20A12 12 0 0 1 23 8h15" />
      <path d="M11 42V36A12 12 0 0 1 23 24h1" />
      <circle cx="35.2" cy="24" r="5.2" fill="var(--sk-mark-found)" stroke="none" />
    </svg>
    <div aria-hidden="true">
      <span v-for="(p, i) in standing" :key="p.id" class="place person" :style="road.places[i]" :title="nameOf(p)"><PersonFace :person="p" :size="64" fill /></span>
      <span v-for="p in free" :key="`${p.left} ${p.top}`" class="place free" :style="p" />
    </div>
    <NuxtLink :to="to" class="place next" :style="road.places[standing.length]" aria-label="The next place is free: what you can do"><Plus aria-hidden="true" /></NuxtLink>
  </div>
</template>

<style scoped>
.trail { position: relative; aspect-ratio: 34 / 41; container-type: inline-size; }
.place { position: absolute; display: grid; width: var(--size); aspect-ratio: 1; place-items: center; border-radius: 50%; translate: -50% -50%; }
.person:hover { z-index: 1; scale: 1.25; }
.free { background: rgb(255 255 255 / 0.13); }
.next { background: var(--sk-accent-ink); color: var(--sk-mark); }
.next > svg { width: 56%; height: 56%; stroke-width: 2.5; }
.next:hover { scale: 1.12; }
.next:focus-visible { outline: 3px solid var(--sk-ink); outline-offset: 0; }
.dark .free { background: rgb(17 18 28 / 0.12); }
@media (prefers-reduced-motion: no-preference) {
  .person, .next { transition: scale 0.15s ease-out; }
}
</style>
