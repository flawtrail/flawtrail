<script setup lang="ts">
import { Plus } from "@lucide/vue";
import type { Contributor } from "#site/utils/contributors";
import { TRAIL, trailOf } from "#site/utils/trail";

// The logo, large, with the people who helped standing on its path (utils/trail.ts).
const props = defineProps<{ people: Contributor[]; /** Where the free place leads. */ to: string }>();

const share = (n: number) => `${(n * 100).toFixed(2)}%`;
const at = (p: { left: number; top: number }) => ({ left: share(p.left), top: share(p.top) });
const trail = computed(() => trailOf(props.people));
</script>

<template>
  <div class="trail" :style="{ '--size': share(trail.size), '--letters': `${(trail.size * 38).toFixed(1)}cqw` }">
    <svg :viewBox="`${TRAIL.x} ${TRAIL.y} ${TRAIL.width} ${TRAIL.height}`" fill="none" stroke="var(--sk-mark)" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" class="block size-full" aria-hidden="true">
      <path :d="TRAIL.stem" />
      <path :d="TRAIL.arm" />
      <circle cx="35.2" cy="24" r="5.2" fill="var(--sk-mark-found)" stroke="none" />
    </svg>
    <div aria-hidden="true">
      <span v-for="p in trail.standing" :key="p.person.id" class="place person" :style="at(p)" :title="nameOf(p.person)"><PersonFace :person="p.person" :size="64" fill /></span>
      <span v-for="p in trail.free" :key="`${p.left} ${p.top}`" class="place free" :style="at(p)" />
    </div>
    <NuxtLink :to="to" class="place next" :style="at(trail.next)" aria-label="The next place is free: what you can do"><Plus aria-hidden="true" /></NuxtLink>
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
