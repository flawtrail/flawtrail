<script setup lang="ts">
import { SITE } from "#about";
import { ProductMark } from "@flawtrail/ui";
import { computed } from "vue";
import FjordLandscape from "../../web/app/components/app/FjordLandscape.vue";
import { PICTURES, type Picture, type PictureName } from "./pictures";

/** One of the pictures for the website, the repository and the networks. */
const props = defineProps<{ name: PictureName }>();

const p = computed<Picture>(() => PICTURES[props.name]);
// The share picture was drawn at 1280 by 640. Others keep its proportions.
const unit = computed(() => Math.min(p.value.width / 1280, p.value.height / 640) * (p.value.width > p.value.height ? 1 : 1.26));
const px = (n: number) => `${n * unit.value}px`;
</script>

<template>
  <div v-if="p.kind === 'avatar'" class="film grid place-items-center !bg-[#6046d8]">
    <svg viewBox="0 0 48 48" :width="p.width * 0.66" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" class="translate-x-[-0.7%] translate-y-[-1.4%]">
      <path d="M11 42V20A12 12 0 0 1 23 8h15M11 36a12 12 0 0 1 12-12h1" />
      <circle cx="35.2" cy="24" r="5.4" fill="#ffb3a8" stroke="none" />
    </svg>
  </div>

  <div v-else-if="p.kind === 'shore'" class="film film-end"><FjordLandscape class="film-shore" :tint="false" /></div>

  <div v-else-if="p.kind === 'share'" class="film film-end">
    <FjordLandscape :class="p.width > p.height ? 'film-shore' : 'film-shore film-shore-low'" :tint="false" />
    <div class="absolute" :style="{ left: px(84), top: px(p.width > p.height ? 78 : 92) }">
      <div class="flex items-center" :style="{ gap: px(14) }"><ProductMark :size="76 * unit" /><p class="film-big" :style="{ fontSize: px(60) }">{{ SITE.name }}</p></div>
      <p class="film-big" :style="{ marginTop: px(44), width: px(720), fontSize: px(100) }">{{ SITE.what }}</p>
      <p class="text-ink-2" :style="{ marginTop: px(40), fontSize: px(32) }">From the first scan to the verified fix</p>
    </div>
  </div>

  <div v-else :class="['film film-end', p.dark && 'dark film-night']">
    <FjordLandscape :class="p.left ? 'film-shore' : 'film-shore film-shore-wide'" :tint="false" />
    <div :class="['absolute inset-y-0 flex flex-col justify-center', p.left ? 'items-start' : 'inset-x-0 items-center']" :style="{ left: `${p.left ?? 0}px`, paddingBottom: p.left || p.middle ? 0 : `${p.height * 0.1}px` }">
      <div class="flex items-center" :style="{ gap: `${p.letters! * 0.2}px` }"><ProductMark :size="p.letters! * 1.24" /><p class="film-big" :style="{ fontSize: `${p.letters}px` }">{{ SITE.name }}</p></div>
      <p class="font-medium tracking-[-0.02em] text-ink-2" :style="{ marginTop: `${p.letters! * 0.2}px`, fontSize: `${p.letters! * 0.37}px` }">{{ SITE.what }}</p>
    </div>
  </div>
</template>
