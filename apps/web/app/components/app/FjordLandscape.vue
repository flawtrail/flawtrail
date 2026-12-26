<script setup lang="ts">
// The same shoreline at two scales, on Home and on the sign-in screen.
// Deterministic positions keep the SVG identical through hydration.
const trees = (count: number, start: number, span: number, y: number, slope: number, height: number) =>
  Array.from({ length: count }, (_, i) => {
    const x = (i + Math.sin(i * 65) * 0.48) / count;
    const size = (0.35 + 0.65 * x) * (1 + Math.cos(i * 28) * 0.47) * height;
    return `translate(${(start + span * x).toFixed(1)} ${(y - x * slope + 3 * Math.cos(x * 13)).toFixed(1)}) scale(${size.toFixed(2)})`;
  });
const near = trees(44, 567, 202, 204, 42, 1.25);
const far = trees(65, 458, 312, 159, 39, 0.46);
/** `tint`: in the accent colour. Usually when the organisation has one of its own. */
const props = withDefaults(defineProps<{ tint?: boolean }>(), { tint: undefined });
const { brand } = useBrand();
const tinted = computed(() => props.tint ?? !!brand.value.accent);
// Two of them on one page each need gradients of their own.
const id = useId();
</script>

<template>
  <svg class="fjord" viewBox="0 0 760 200" fill="none" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
    <defs>
      <linearGradient :id="`${id}-sky`" x2="0" y2="1">
        <stop stop-color="var(--zenith)" />
        <stop offset=".7" stop-color="var(--horizon)" />
      </linearGradient>
      <radialGradient :id="`${id}-light`">
        <stop stop-color="var(--glow)" />
        <stop offset="1" stop-color="var(--glow)" stop-opacity="0" />
      </radialGradient>
      <linearGradient :id="`${id}-water`" x2=".25" y2="1">
        <stop stop-color="var(--horizon)" />
        <stop offset="1" stop-color="var(--ridge)" />
      </linearGradient>
      <linearGradient :id="`${id}-mist`" x2="0" y2="1">
        <stop stop-color="var(--ridge)" />
        <stop offset="1" stop-color="var(--cloud)" />
      </linearGradient>
      <path :id="`${id}-fir`" d="M0 0h-1l-.3-5-8 1 5-6-4 1 5-7-4 1 5-7-3 1 4-7-2 1L0-38l2.9 11-2-1 4.3 8-3-1 4.4 7-3.6-1 5 6-3-1 4 6-8-1L1 0Z" />
    </defs>
    <path :fill="`url(#${id}-sky)`" d="M0 0h760v200H0z" />
    <ellipse :fill="`url(#${id}-light)`" cx="415" cy="92" rx="280" ry="118" />
    <circle cx="423" cy="81" r="38" fill="var(--sun)" />
    <g fill="var(--cloud)" opacity=".62">
      <path d="M220 63q28 1 46-3 17-5 35 0l41 2 12 2H220Zm74-15q17-1 29-4 11-2 23 1l39 3Zm145 19 43-3q24-6 39-1l33 4zm-96 10 20-3 42 3z" />
      <path d="m536 31 43-4q9-7 22-3 17-2 32 5l23 2Zm-32 8 23-3 45 3Z" opacity=".65" />
    </g>
    <g fill="none" stroke="var(--forest)" stroke-width="1.55" stroke-linecap="round" opacity=".8">
      <path d="M344 46q6-1 10 4 1-6 9-8M317 57q4-1 7 2 1-4 6-5M372 34q4-1 7 2 2-4 6-5"/>
    </g>
    <g class="stars" fill="#fff">
      <path d="m282 37 1-5 1 5 5 1-5 1-1 5-1-5-5-1Zm226-9 1-4 1 4 4 1-4 1-1 4-1-4-4-1Z" />
      <circle v-for="n in 26" :key="n" :cx="(n * 73) % 750" :cy="(n * 37) % 72" :r="n % 3 === 0 ? 1 : .7" />
    </g>
    <!-- A distant pass behind two overlapping headlands. -->
    <path fill="var(--distant)" d="m0 100 98-22 41 10 50-24 28 15 32-8 35 21 49-13 8 3 14-4 45 28 40-14 19-16 10-1 37-18 37 20 49-26 42 16 29-23 97-31v139H0Z"/>
    <path :fill="`url(#${id}-mist)`" d="m0 60 54 8 70-34 38 18 27-4 34 20 18 4 51 33 37-8 32 10 29 12 84-26 31-21 29 6 33-31 17 6 14-5 53 23 69-32 40-6v126H0Z"/>
    <path fill="var(--cloud)" opacity=".55" d="m567 47-9 19-12 2-21 23 9-13Zm-62 25-9 11-17 9-14 4 11-5Zm-316-24 16 18 9 3 9 13 26 10-22-21-9-3Z"/>
    <path fill="var(--hill)" opacity=".72" d="m350 141 55-17 51-6 24-12 26-6 27-14 30-9 35-16 46 16 69-50 47-10v137H350Z" />
    <path fill="var(--ridge)" d="M0 83 104 47l31 11 25 18 12-3 40 25 44 9 26 12 56 8 56 18H0Z" />
    <path fill="var(--hill)" d="m0 98 112-17 40 14 15 2 28 17 58 10 28 11 55 7 6 5H0Z" />
    <path :fill="`url(#${id}-water)`" d="M0 144h760v56H0z" />
    <path fill="var(--hill)" d="M0 140h313l62 5-68 4 41 5-88 4L0 182Z" />
    <path fill="var(--wood)" d="m760 39-49 14-42 22-31 4-73 36-58 12-64 17 2 1 120 4 78 8h117Z" />
    <path fill="var(--ridge)" opacity=".75" d="m760 154-228-9-61 4 44 6 102 14 117 31h26z" />
    <g stroke-linecap="round" stroke="var(--cloud)" opacity=".78">
      <path d="M336 147h59m43 0h29m-116 10h25m42 1h109m-87 10h27m-160 7h89m23 10h48m-227 6h68m207-21h40"/>
      <path stroke-width="2" d="M392 149h53m-32 3h57m-76 5h37m-54 5h78m-42 4h21m-29 6h51m-72 7h40m-15 11h23m-12 6h32"/>
    </g>
    <g fill="var(--forest)">
      <path d="m438 162 34-9 36 2 54-13 26 1 72-14 50 1 50-15v61l-79-6-57-1-78-7Z"/>
      <use v-for="t in far" :key="t" :href="`#${id}-fir`" :transform="t" />
    </g>
    <path fill="var(--forest)" opacity=".78" d="m0 118 113-10 57 23 23 3 37 17 44 6 33 12 48 2 6 3-91 4L0 200Z"/>
    <g fill="var(--front)">
      <path d="m525 200 61-7 22-9 35-3 47-12 34-2 36-16v49Z"/>
      <use v-for="t in near" :key="t" :href="`#${id}-fir`" :transform="t" />
      <use :href="`#${id}-fir`" transform="translate(705 177) scale(2.1)"/>
      <use :href="`#${id}-fir`" transform="translate(742 166) scale(2.55)"/>
    </g>
    <!-- In the organisation's colour when it has one. -->
    <path v-if="tinted" class="tint" d="M0 0h760v200H0z" />
  </svg>
</template>

<style scoped>
.fjord {
  --zenith: #d8d8ff;
  --horizon: #ffebea;
  --glow: #ffddc9;
  --sun: #fff8e7;
  --cloud: #fff6fa;
  --distant: #d9c6ed;
  --ridge: #aaa9ec;
  --hill: #8688d7;
  --wood: #6264bd;
  --forest: #494b9b;
  --front: #303478;
}
.tint { fill: color-mix(in oklab, var(--sk-accent) 62%, #8b8f9c); mix-blend-mode: color; }
.stars { display: none; }
.dark .fjord {
  --zenith: #24254f;
  --horizon: #ac86ac;
  --glow: #d28f99;
  --sun: #ffe2bd;
  --cloud: #d7c8fe;
  --distant: #8172b2;
  --ridge: #5e63a3;
  --hill: #464c96;
  --wood: #373b80;
  --forest: #262b67;
  --front: #171b46;
}
.dark .stars { display: block; }
</style>
