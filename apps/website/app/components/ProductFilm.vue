<script setup lang="ts">
import { FPS, FRAMES, HEIGHT, SCENES, TURNS, WIDTH } from "#film";
import { FILM_IN_NORWEGIAN } from "#site/texts/film";

// Filmed in the app itself, by apps/video. Nobody speaks in it: the words are on the
// screen, and here for whoever can't see it.
const seconds = Math.floor(FRAMES / FPS);
const say = useSay();
const chapters = SCENES.flatMap((s) => {
  if (!s.title || s.name === "nomore" || s.name === "ending") return [];
  const [title, text] = FILM_IN_NORWEGIAN[s.name];
  return [{ at: s.at, title: say(s.title, title), text: say(s.line, text) }];
});
const film = useFilm();
const player = useTemplateRef("player");
/** As in the film: red when it is found, amber while it's being fixed, green when the fix holds. */
const dot = (s: number) => (s < TURNS.fixing ? "var(--sk-mark-found)" : s < TURNS.fixed ? "var(--sk-mark-fixing)" : "var(--sk-mark-fixed)");
</script>

<template>
  <div>
    <VideoPlayer ref="player" :src="film.src" :poster="film.poster" :width="WIDTH" :height="HEIGHT" :duration="seconds" :label="say('The product film', 'Produktfilmen')" :chapters="chapters" :dot="dot" />
    <div class="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-body">
      <p class="text-ink-2">{{ say(`One finding in ${seconds} seconds, from the agent that found it to the fix that was tested.`, `Ett funn på ${seconds} sekunder, fra agenten som fant det til rettingen som ble testet.`) }}</p>
      <details class="group open:w-full">
        <summary class="site-link w-fit cursor-pointer list-none">{{ say("Read what happens in it", "Les hva som skjer i den") }}</summary>
        <ol class="mt-3 max-w-[60ch] space-y-1.5 text-ink-2">
          <li v-for="c in chapters" :key="c.at" class="grid grid-cols-[3rem_1fr]">
            <button type="button" class="site-link h-fit w-fit cursor-pointer tabular-nums" :aria-label="say(`Play from ${c.title}`, `Spill av fra ${c.title}`)" @click="player?.playFrom(c.at)">0:{{ String(Math.floor(c.at)).padStart(2, "0") }}</button>
            <span><b class="font-semibold text-ink">{{ c.title }}.</b> {{ c.text }}</span>
          </li>
        </ol>
      </details>
    </div>
  </div>
</template>
