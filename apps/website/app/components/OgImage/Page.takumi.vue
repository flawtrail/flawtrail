<script setup lang="ts">
import { SITE } from "#about";

// What a link to a page looks like where people share it. Drawn when the website is
// built, by a drawing library and not by a browser: no kit, no colours of the theme.
const props = withDefaults(
  defineProps<{
    title?: string;
    says?: string;
    /** A picture of the app, by its name in public/pictures. Otherwise the shore. */
    picture?: string;
    /** The icon of a plugin, by its id. */
    plugin?: string;
    /** They stand on the logo, large, as on /contributors. */
    people?: { name: string; picture?: string }[];
    /** The address, as people read it. */
    at?: string;
  }>(),
  { title: SITE.what, says: "", picture: "", plugin: "", people: () => [], at: "" },
);
/** The name of a plugin stays on one line, as its icon needs the room of another. */
const size = computed(() => (props.plugin ? Math.min(62, Math.floor(1110 / props.title.length)) : props.title.length > 44 ? 54 : props.title.length > 24 ? 62 : 76));
/** Three lines at most: what is longer ends after a whole sentence, or after a whole word when the first sentence is too long or says little. */
const short = computed(() => {
  if (props.says.length <= 125) return props.says;
  const start = props.says.slice(0, 126), end = start.lastIndexOf(". ");
  return end >= 50 ? start.slice(0, end + 1) : `${start.slice(0, 122).replace(/[\s,.:;]+\S*$/, "")}\u2026`;
});

const HEIGHT = 510;
const WIDTH = (HEIGHT * TRAIL.width) / TRAIL.height;
const trail = computed(() => trailOf(props.people));
const face = computed(() => trail.value.size * WIDTH);
const place = (p: { left: number; top: number }) => ({ left: `${p.left * WIDTH - face.value / 2}px`, top: `${p.top * HEIGHT - face.value / 2}px`, width: `${face.value}px`, height: `${face.value}px`, borderRadius: "50%" });
</script>

<template>
  <div class="relative flex h-full w-full overflow-hidden" style="background-color: #eeedff; color: #1c2035; font-family: Inter">
    <img v-if="picture" :src="`/pictures/${picture}-light.webp`" width="1100" height="688" class="absolute" style="left: 676px; top: 112px; border-radius: 18px; border: 1px solid #d5d3ee; box-shadow: 0 30px 70px rgba(40, 30, 110, 0.28); object-fit: cover; object-position: left top" />
    <img v-else src="/shore.webp" width="1200" height="630" class="absolute left-0 top-0" />
    <template v-if="people.length">
      <!-- The logo needs a quiet ground. -->
      <div class="absolute left-0 top-0 h-full w-full" style="background-color: rgba(238, 237, 255, 0.84)" />
      <div class="absolute flex" :style="{ left: `${1128 - WIDTH}px`, top: `${(630 - HEIGHT) / 2}px`, width: `${WIDTH}px`, height: `${HEIGHT}px` }">
        <svg :viewBox="`${TRAIL.x} ${TRAIL.y} ${TRAIL.width} ${TRAIL.height}`" :width="WIDTH" :height="HEIGHT" fill="none" stroke="#6046d8" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" class="absolute left-0 top-0">
          <path :d="TRAIL.stem" />
          <path :d="TRAIL.arm" />
          <circle cx="35.2" cy="24" r="5.2" fill="#db4439" stroke="none" />
        </svg>
        <template v-for="p in trail.standing" :key="`${p.left} ${p.top}`">
          <img v-if="p.person.picture" :src="`/pictures/contributors/${p.person.picture}`" :width="face" :height="face" class="absolute" :style="{ ...place(p), objectFit: 'cover', backgroundColor: '#eeedff' }" />
          <div v-else class="absolute flex items-center justify-center" :style="{ ...place(p), backgroundColor: '#eeedff', color: '#6046d8', fontWeight: 600, fontSize: `${face * 0.46}px` }">{{ [...p.person.name][0]?.toUpperCase() }}</div>
        </template>
        <div class="absolute flex items-center justify-center" :style="{ ...place(trail.next), backgroundColor: '#ffffff' }">
          <svg viewBox="0 0 24 24" :width="face * 0.56" :height="face * 0.56" fill="none" stroke="#6046d8" stroke-width="2.5" stroke-linecap="round"><path d="M5 12h14M12 5v14" /></svg>
        </div>
        <div v-for="p in trail.free" :key="`${p.left} ${p.top}`" class="absolute" :style="{ ...place(p), backgroundColor: 'rgba(255, 255, 255, 0.13)' }" />
      </div>
    </template>
    <!-- The words can be read on any picture. -->
    <div v-if="picture" class="absolute left-0 top-0 h-full" style="width: 700px; background-image: linear-gradient(90deg, #eeedff 82%, rgba(238, 237, 255, 0))" />

    <div class="absolute flex flex-col justify-between" style="left: 72px; top: 60px; bottom: 60px; width: 560px">
      <div class="flex items-center" style="gap: 12px">
        <svg viewBox="0 0 48 48" width="58" height="58" fill="none" stroke="#6046d8" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M11 42V20A12 12 0 0 1 23 8h15M11 36a12 12 0 0 1 12-12h1" />
          <circle cx="35.2" cy="24" r="5.4" fill="#db4439" stroke="none" />
        </svg>
        <span style="font-family: Manrope; font-weight: 800; font-size: 40px; letter-spacing: -0.05em">{{ SITE.name }}</span>
      </div>
      <div class="flex flex-col" style="gap: 22px">
        <img v-if="plugin" :src="`/plugins/${plugin}/icon.svg`" width="92" height="92" />
        <span :style="{ fontFamily: 'Manrope', fontWeight: 800, fontSize: `${size}px`, lineHeight: 1.06, letterSpacing: '-0.045em', textWrap: 'balance' }">{{ title }}</span>
        <span v-if="says" style="font-size: 26px; line-height: 1.42; color: #42485e">{{ short }}</span>
      </div>
      <span style="font-size: 24px; font-weight: 500; color: #6046d8">{{ at }}</span>
    </div>
  </div>
</template>
