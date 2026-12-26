<script setup lang="ts">
import { SEVERITIES, type Severity, type SeverityCounts } from "@flawtrail/core";

// How findings are spread over the severities, as a ring. Every part is a shape of
// its own: a dashed line gets rough ends. What the colours mean stands beside it.
const props = defineProps<{ counts: SeverityCounts; highlighted?: Severity | null }>();

const [OUTER, INNER, GAP, ROUND] = [56, 42, 2.6, 1.6];
/** A part from one share of the ring to another, with sides that run along its neighbours'. The line around it rounds the corners, so the shape itself is that much smaller. */
function part(from: number, to: number) {
  const [outer, inner] = [OUTER - ROUND, INNER + ROUND];
  // The gap is as wide outside as inside, so the angle for it isn't.
  const space = (r: number) => Math.asin((GAP / 2 + ROUND) / r);
  const at = (r: number, share: number, side: 1 | -1) => {
    const a = share * 2 * Math.PI - Math.PI / 2 + side * space(r);
    return `${(60 + r * Math.cos(a)).toFixed(3)} ${(60 + r * Math.sin(a)).toFixed(3)}`;
  };
  const wide = (r: number) => ((to - from) * 2 * Math.PI - 2 * space(r) > Math.PI ? 1 : 0);
  return `M${at(outer, from, 1)}A${outer} ${outer} 0 ${wide(outer)} 1 ${at(outer, to, -1)}L${at(inner, to, -1)}A${inner} ${inner} 0 ${wide(inner)} 0 ${at(inner, from, 1)}Z`;
}
/** The smallest share that is still a shape, so that one finding among hundreds shows. */
const LEAST = 0.03;
const parts = computed(() => {
  const there = SEVERITIES.filter((s) => props.counts[s]);
  const total = there.reduce((n, s) => n + props.counts[s], 0);
  const shares = there.map((s) => Math.max(LEAST, props.counts[s] / total));
  const all = shares.reduce((a, b) => a + b, 0);
  let from = 0;
  return there.map((key, i) => ({ key, d: part(from, (from += shares[i]! / all)) }));
});
</script>

<template>
  <svg viewBox="0 0 120 120" fill="none" aria-hidden="true">
    <circle v-if="parts.length < 2" cx="60" cy="60" :r="(OUTER + INNER) / 2" :stroke="parts.length ? `var(--sk-sev-${parts[0]!.key})` : 'var(--sk-sunken)'" :stroke-width="OUTER - INNER" />
    <template v-else>
      <path
        v-for="p in parts"
        :key="p.key"
        :d="p.d"
        :fill="`var(--sk-sev-${p.key})`"
        :stroke="`var(--sk-sev-${p.key})`"
        :stroke-width="ROUND * 2"
        stroke-linejoin="round"
        :class="['origin-center transition-[scale,opacity] duration-200', highlighted === p.key && 'scale-[1.04]', highlighted && highlighted !== p.key && 'opacity-30']"
      />
    </template>
  </svg>
</template>
