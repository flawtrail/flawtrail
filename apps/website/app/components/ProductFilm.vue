<script setup lang="ts">
import { FPS, FRAMES, HEIGHT, SCENES, TURNS, WIDTH } from "#film";

// Filmed in the app itself, by apps/video. Nobody speaks in it: the words are on the
// screen, and here for whoever can't see it.
const seconds = Math.floor(FRAMES / FPS);
const t = useTexts("film");
const chapters = SCENES.flatMap(({ name, at }) => (name === "nomore" || name === "ending" ? [] : [{ at, title: t(`scenes.${name}.title`), text: t(`scenes.${name}.text`) }]));
const words = { play: t("player.play"), pause: t("player.pause"), again: t("player.again"), time: t("player.time"), of: t("player.of"), soundOff: t("player.soundOff"), soundOn: t("player.soundOn"), volume: t("player.volume"), full: t("player.full"), leaveFull: t("player.leaveFull"), broken: t("player.broken"), file: t("player.file") };
const film = useFilm();
const player = useTemplateRef("player");
/** As in the film: red when it is found, amber while it's being fixed, green when the fix holds. */
const dot = (s: number) => (s < TURNS.fixing ? "var(--sk-mark-found)" : s < TURNS.fixed ? "var(--sk-mark-fixing)" : "var(--sk-mark-fixed)");
</script>

<template>
  <div>
    <VideoPlayer ref="player" :src="film.src" :poster="film.poster" :width="WIDTH" :height="HEIGHT" :duration="seconds" :label="t('name')" :chapters="chapters" :dot="dot" :words="words" />
    <div class="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-body">
      <p class="text-ink-2">{{ t("about", { seconds }) }}</p>
      <details class="group open:w-full">
        <summary class="site-link w-fit cursor-pointer list-none">{{ t("read") }}</summary>
        <ol class="mt-3 max-w-[60ch] space-y-1.5 text-ink-2">
          <li v-for="c in chapters" :key="c.at" class="grid grid-cols-[3rem_1fr]">
            <button type="button" class="site-link h-fit w-fit cursor-pointer tabular-nums" @click="player?.playFrom(c.at)">0:{{ String(Math.floor(c.at)).padStart(2, "0") }}<span class="sr-only">, {{ t("playFrom", { chapter: c.title }) }}</span></button>
            <span><b class="font-semibold text-ink">{{ c.title }}.</b> {{ c.text }}</span>
          </li>
        </ol>
      </details>
    </div>
  </div>
</template>
